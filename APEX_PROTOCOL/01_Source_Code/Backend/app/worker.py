"""Decoupled async grievance queue & worker with concurrency limits, exponential backoff retries, and DLQ.

Queue Architecture Decision:
Uses Redis Lists (`RPUSH` / `BLPOP` via `redis.asyncio`) with a bounded in-process `asyncio.Queue`
fallback when `REDIS_URL` is empty. This single-dependency design supports Python 3.12+ async I/O,
Upstash TLS (`rediss://`), and shares the same `redis` package used by rate limiting and read caching.
"""

from __future__ import annotations

import asyncio
import json
import logging
import signal
import sys
import threading
import time

_WIN_SOCKET_LOCK = threading.Lock()


def _effective_concurrency(configured: int) -> int:
    val = max(1, int(configured or 1))
    return min(val, 2) if sys.platform == "win32" else val
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set

from app.agents.action_agent import record_audit_entry
from app.agents.graph import run_grievance_pipeline
from app.cache import get_async_redis, get_redis_url, invalidate_grievance_caches
from app.config import enforce_production_benchmark_guard, get_settings
from app.database import SessionLocal, get_store, init_db
from app import database as database_module
from app.utils import mask_pii
from scripts.ingest_csv import ensure_seeded

logger = logging.getLogger("nivaran.worker")

QUEUE_REDIS_KEY = "nivaran:queue:grievances"
DLQ_REDIS_KEY = "nivaran:dlq:grievances"


def map_lifecycle_state(status: Optional[str]) -> str:
    """Normalize internal ticket status into clear public lifecycle states."""
    s = (status or "").strip().upper()
    if s in {"RECEIVED", "QUEUED"}:
        return "QUEUED"
    if s == "PROCESSING":
        return "PROCESSING"
    if s == "HUMAN_REVIEW":
        return "REVIEW_REQUIRED"
    if s == "IN_PROGRESS":
        return "ASSIGNED"
    if s == "PROPOSED_RESOLUTION":
        return "PROPOSED_RESOLUTION"
    if s == "AUTO_RESOLVED":
        return "AUTO_RESOLVED"
    if s == "RESOLVED":
        return "RESOLVED"
    if s == "VERIFIED_RESOLVED":
        return "VERIFIED_RESOLVED"
    if s == "DISPUTED_REOPENED":
        return "REVIEW_REQUIRED"
    if s == "FAILED_RETRYING":
        return "FAILED_RETRYING"
    if s == "DEAD_LETTER":
        return "DEAD_LETTER"
    return s or "QUEUED"


TERMINAL_STATUSES = {
    "HUMAN_REVIEW",
    "PROPOSED_RESOLUTION",
    "AUTO_RESOLVED",
    "IN_PROGRESS",
    "RESOLVED",
    "VERIFIED_RESOLVED",
    "DISPUTED_REOPENED",
    "DEAD_LETTER",
}


class AsyncWorkerRuntime:
    """Manages bounded in-process asyncio queue, Redis consumer, semaphore, retries, and DLQ."""

    def __init__(self) -> None:
        self.local_queue: Optional[asyncio.Queue] = None
        self.semaphore: Optional[asyncio.Semaphore] = None
        self.consumer_task: Optional[asyncio.Task] = None
        self.in_flight: Set[asyncio.Task] = set()
        self.retry_tasks: Set[asyncio.Task] = set()
        self.running: bool = False
        self.loop: Optional[asyncio.AbstractEventLoop] = None
        self._redis_backoff_sec: float = 0.0
        self._redis_failure_count: int = 0
        self._redis_next_retry_at: float = 0.0
        self._redis_last_log_at: float = 0.0

    def ensure_local_queue(self) -> asyncio.Queue:
        settings = get_settings()
        loop = asyncio.get_running_loop()
        if self.local_queue is None or self.loop is not loop:
            self.local_queue = asyncio.Queue(maxsize=max(100, settings.queue_maxsize))
            self.semaphore = asyncio.Semaphore(max(1, settings.worker_concurrency))
            self.loop = loop
        return self.local_queue

    async def start(self) -> None:
        """Start background queue consumer in the current event loop."""
        enforce_production_benchmark_guard()
        settings = get_settings()
        self.ensure_local_queue()
        if self.running and self.consumer_task and not self.consumer_task.done():
            return
        self.running = True
        self.semaphore = asyncio.Semaphore(max(1, settings.worker_concurrency))
        self.consumer_task = asyncio.create_task(self._consume_loop(), name="nivaran-queue-consumer")
        logger.info(
            "Async grievance worker started (concurrency=%s, redis=%s, benchmark_mock=%s)",
            settings.worker_concurrency,
            "enabled" if get_redis_url() else "in_process_asyncio",
            settings.is_benchmark_mock,
        )

    async def stop(self) -> None:
        """Gracefully stop background consumer and cancel pending retry timers."""
        self.running = False
        if self.consumer_task and not self.consumer_task.done():
            self.consumer_task.cancel()
            try:
                await self.consumer_task
            except asyncio.CancelledError:
                pass
        self.consumer_task = None

        for task in list(self.retry_tasks):
            if not task.done():
                task.cancel()
        if self.retry_tasks:
            await asyncio.gather(*self.retry_tasks, return_exceptions=True)
        self.retry_tasks.clear()

        if self.in_flight:
            await asyncio.gather(*self.in_flight, return_exceptions=True)
        self.in_flight.clear()
        self.local_queue = None
        self.loop = None
        self._reset_redis_backoff()

    def _reset_redis_backoff(self) -> None:
        if self._redis_failure_count > 0:
            logger.info(
                "Redis queue connectivity restored after %s failure(s).",
                self._redis_failure_count,
            )
        self._redis_backoff_sec = 0.0
        self._redis_failure_count = 0
        self._redis_next_retry_at = 0.0
        self._redis_last_log_at = 0.0

    def _record_redis_pop_failure(self, exc: Exception, now: Optional[float] = None) -> float:
        """Advance capped exponential backoff (3s -> 6s -> 12s -> 30s max) with throttled logs."""
        ts = time.monotonic() if now is None else now
        self._redis_failure_count += 1
        self._redis_backoff_sec = (
            3.0 if self._redis_backoff_sec <= 0.0 else min(30.0, self._redis_backoff_sec * 2.0)
        )
        self._redis_next_retry_at = ts + self._redis_backoff_sec

        if self._redis_failure_count == 1:
            logger.warning(
                "Redis BLPOP failed, failing over to local asyncio.Queue (retry in %.0fs): %s",
                self._redis_backoff_sec,
                exc,
            )
            self._redis_last_log_at = ts
        elif ts - self._redis_last_log_at >= 60.0:
            logger.warning(
                "Redis still unreachable (%s consecutive BLPOP failures; next probe in %.0fs): %s",
                self._redis_failure_count,
                self._redis_backoff_sec,
                exc,
            )
            self._redis_last_log_at = ts
        return self._redis_backoff_sec

    async def enqueue(self, job: Dict[str, Any]) -> str:
        """Push job onto Redis queue when configured (fail-open to local queue in dev) or asyncio.Queue."""
        client = await get_async_redis()
        if client is not None:
            try:
                await client.rpush(QUEUE_REDIS_KEY, json.dumps(job, default=str))
                return "redis"
            except Exception as exc:
                logger.warning("Redis RPUSH failed, falling back to local asyncio.Queue: %s", exc)

        q = self.ensure_local_queue()
        q.put_nowait(job)
        if not self.running:
            await self.start()
        return "asyncio"

    async def _pop_next_job(self) -> Optional[Dict[str, Any]]:
        """Pop next job from Redis BLPOP (with capped backoff on error) or local asyncio.Queue."""
        now = time.monotonic()
        client = await get_async_redis()
        if client is not None and now >= self._redis_next_retry_at:
            try:
                res = await client.blpop(QUEUE_REDIS_KEY, timeout=1)
                self._reset_redis_backoff()
                if res:
                    _, raw = res
                    return json.loads(raw)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self._record_redis_pop_failure(exc, now=now)

        q = self.ensure_local_queue()
        try:
            return await asyncio.wait_for(q.get(), timeout=0.25)
        except asyncio.TimeoutError:
            return None

    async def _consume_loop(self) -> None:
        while self.running:
            try:
                job = await self._pop_next_job()
                if job is None:
                    continue
                if self.semaphore is None:
                    self.semaphore = asyncio.Semaphore(_effective_concurrency(get_settings().worker_concurrency))
                await self.semaphore.acquire()
                task = asyncio.create_task(self._run_guarded(job))
                self.in_flight.add(task)
                task.add_done_callback(self.in_flight.discard)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.exception("Queue consumer loop error: %s", exc)
                await asyncio.sleep(0.2)

    async def _run_guarded(self, job: Dict[str, Any]) -> None:
        try:
            await self.process_job(job)
        finally:
            if self.semaphore is not None:
                self.semaphore.release()

    async def _schedule_retry(self, job: Dict[str, Any], delay_sec: float) -> None:
        try:
            await asyncio.sleep(delay_sec)
            if self.running:
                await self.enqueue(job)
        except asyncio.CancelledError:
            pass

    async def process_job(self, job: Dict[str, Any]) -> None:
        """Execute 5-agent LangGraph pipeline for one queued grievance with retries + DLQ."""
        settings = get_settings()
        gid = job["grievance_id"]
        attempt = int(job.get("attempt", 0))
        max_retries = max(1, int(settings.worker_max_retries))
        payload = dict(job.get("payload") or {})
        payload["grievance_id"] = gid

        if isinstance(payload.get("submission_date"), str):
            try:
                payload["submission_date"] = datetime.fromisoformat(
                    payload["submission_date"].replace("Z", "+00:00")
                )
            except ValueError:
                payload["submission_date"] = datetime.now(timezone.utc)

        def _mark_processing() -> None:
            db = SessionLocal()
            try:
                store = get_store(db)
                store.update_grievance(gid, {"status": "PROCESSING"})
            finally:
                db.close()

        def _execute_pipeline() -> Dict[str, Any]:
            def _run() -> Dict[str, Any]:
                db = SessionLocal()
                try:
                    store = get_store(db)
                    return run_grievance_pipeline(payload=payload, store=store)
                finally:
                    db.close()

            if sys.platform == "win32" and settings.supabase_enabled:
                with _WIN_SOCKET_LOCK:
                    return _run()
            return _run()

        try:
            await asyncio.to_thread(_mark_processing)
            await asyncio.to_thread(_execute_pipeline)
            await invalidate_grievance_caches(include_metadata=False)
        except Exception as exc:
            next_attempt = attempt + 1
            err_msg = mask_pii(str(exc))[:500] or exc.__class__.__name__
            logger.warning(
                "Worker job failed for %s (attempt %s/%s): %s",
                gid,
                next_attempt,
                max_retries,
                err_msg,
            )

            if next_attempt < max_retries:
                def _mark_retrying() -> None:
                    db = SessionLocal()
                    try:
                        store = get_store(db)
                        store.update_grievance(
                            gid,
                            {
                                "status": "FAILED_RETRYING",
                                "policy_gate_reason": (
                                    f"Worker transient error on attempt {next_attempt}/{max_retries}: "
                                    f"{err_msg}. Retrying with exponential backoff."
                                ),
                            },
                        )
                    finally:
                        db.close()

                await asyncio.to_thread(_mark_retrying)
                delay = max(0.01, float(settings.worker_retry_base_seconds)) * (2 ** (next_attempt - 1))
                retry_job = {**job, "attempt": next_attempt}
                rt = asyncio.create_task(self._schedule_retry(retry_job, delay))
                self.retry_tasks.add(rt)
                rt.add_done_callback(self.retry_tasks.discard)
            else:
                await self._send_to_dead_letter(job, next_attempt, err_msg)
                await invalidate_grievance_caches(include_metadata=False)

    async def _send_to_dead_letter(
        self, job: Dict[str, Any], attempts: int, err_msg: str
    ) -> None:
        gid = job["grievance_id"]
        dlq_id = f"DLQ-{uuid.uuid4().hex[:8].upper()}"
        safe_payload = dict(job.get("payload") or {})
        if "complaint_text" in safe_payload:
            safe_payload["complaint_text"] = mask_pii(str(safe_payload["complaint_text"]))
        if isinstance(safe_payload.get("submission_date"), datetime):
            safe_payload["submission_date"] = safe_payload["submission_date"].isoformat()

        dlq_record = {
            "dlq_id": dlq_id,
            "grievance_id": gid,
            "payload": safe_payload,
            "error_message": err_msg,
            "attempts": attempts,
            "status": "DEAD_LETTER",
        }

        def _persist_dlq() -> None:
            db = SessionLocal()
            try:
                store = get_store(db)
                store.update_grievance(
                    gid,
                    {
                        "status": "DEAD_LETTER",
                        "policy_gate_reason": (
                            f"Moved to DEAD_LETTER ({dlq_id}) after {attempts} failed attempts: {err_msg}"
                        ),
                    },
                )
                store.insert_dead_letter_job(dlq_record)
                record_audit_entry(
                    store=store,
                    grievance_id=gid,
                    actor="AI_SYSTEM",
                    model_or_agent="async_worker_dlq",
                    confidence=None,
                    tool_or_action="move_to_dead_letter_queue",
                    policy_rule_applied="ZERO_SILENT_DROP_DLQ",
                    reasoning=(
                        f"Job for {gid} exhausted {attempts} attempts and was persisted to "
                        f"dead_letter_jobs ({dlq_id}): {err_msg}"
                    ),
                )
            finally:
                db.close()

        await asyncio.to_thread(_persist_dlq)

        client = await get_async_redis()
        if client is not None:
            try:
                await client.rpush(DLQ_REDIS_KEY, json.dumps(dlq_record, default=str))
            except Exception as exc:
                logger.warning("Redis DLQ RPUSH failed for %s: %s", gid, exc)

    def queue_depth_sync(self) -> int:
        if self.local_queue is None:
            return 0
        return self.local_queue.qsize()


worker_runtime = AsyncWorkerRuntime()


async def run_standalone_worker() -> None:
    """Entrypoint for `python -m app.worker`: runs decoupled worker consuming Redis queue."""
    enforce_production_benchmark_guard()
    settings = get_settings()
    if not settings.supabase_enabled:
        init_db()
        db = SessionLocal()
        try:
            ensure_seeded(db)
        finally:
            db.close()

    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    await worker_runtime.start()
    logger.info("Standalone NivaranAI worker listening on queue...")
    try:
        await stop_event.wait()
    except (KeyboardInterrupt, asyncio.CancelledError):
        pass
    finally:
        await worker_runtime.stop()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    asyncio.run(run_standalone_worker())
