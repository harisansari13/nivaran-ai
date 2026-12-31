"""Small, dependency-free guards for outbound AI calls.

The Gemini SDK call is synchronous.  Running it in a short-lived daemon thread
keeps a stalled provider from pinning the request worker past the configured
deadline; the circuit breaker prevents a provider outage from creating a storm.
"""

from __future__ import annotations

import threading
import time
from typing import Callable, TypeVar
import queue

from app.config import get_settings

T = TypeVar("T")
_lock = threading.Lock()
_semaphore = threading.BoundedSemaphore(max(1, get_settings().max_concurrent_ai_jobs))
_consecutive_failures = 0
_open_until = 0.0


class CircuitOpenError(RuntimeError):
    pass


def run_llm_call(fn: Callable[[], T]) -> T:
    """Execute one provider call with concurrency, timeout and circuit guards."""
    global _consecutive_failures, _open_until
    settings = get_settings()
    now = time.monotonic()
    with _lock:
        if now < _open_until:
            raise CircuitOpenError("LLM circuit breaker is open")

    acquired = _semaphore.acquire(timeout=0.1)
    if not acquired:
        raise CircuitOpenError("LLM concurrency budget is saturated")
    result_queue: queue.Queue = queue.Queue(maxsize=1)

    def invoke() -> None:
        try:
            result_queue.put((True, fn()), block=False)
        except BaseException as exc:  # provider SDK failures are converted below
            result_queue.put((False, exc), block=False)

    threading.Thread(target=invoke, name="nivaran-llm", daemon=True).start()
    try:
        ok, result = result_queue.get(timeout=max(1.0, float(settings.llm_timeout_seconds)))
        if not ok:
            raise result
    except queue.Empty:
        result = TimeoutError("LLM provider timed out")
        with _lock:
            _consecutive_failures += 1
            if _consecutive_failures >= max(1, settings.llm_failure_threshold):
                _open_until = time.monotonic() + max(1.0, settings.llm_circuit_open_seconds)
        raise result
    except Exception:
        with _lock:
            _consecutive_failures += 1
            if _consecutive_failures >= max(1, settings.llm_failure_threshold):
                _open_until = time.monotonic() + max(1.0, settings.llm_circuit_open_seconds)
        raise
    else:
        with _lock:
            _consecutive_failures = 0
            _open_until = 0.0
        return result
    finally:
        _semaphore.release()
        # The provider thread is daemonized and is intentionally not joined.


def circuit_status() -> dict:
    with _lock:
        return {
            "open": time.monotonic() < _open_until,
            "consecutive_failures": _consecutive_failures,
        }
