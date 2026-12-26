"""Day 2 scalability tests: async HTTP 202 queue, idempotency, worker retries + DLQ, caching failover, benchmark mode."""

import sys
import time
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import cache as cache_mod  # noqa: E402
from app import worker as worker_mod  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.security import create_access_token, limiter  # noqa: E402


def _wait_for_status(client: TestClient, ticket_id: str, timeout_s: float = 35.0) -> dict:
    deadline = time.monotonic() + timeout_s
    last_body = {}
    while time.monotonic() < deadline:
        resp = client.get(f"/api/grievances/{ticket_id}/status")
        assert resp.status_code == 200
        last_body = resp.json()
        if last_body.get("is_terminal"):
            return last_body
        time.sleep(0.05)
    raise AssertionError(f"Ticket {ticket_id} did not settle in time; last={last_body}")


def test_async_202_returns_immediately_without_blocking_on_llm(monkeypatch):
    import threading

    limiter.reset()
    cache_mod.clear_local_cache()

    monkeypatch.setenv("LLM_BENCHMARK_MODE", "mock")
    get_settings.cache_clear()

    worker_gate = threading.Event()
    pipeline_state = {"done": False}

    def gated_pipeline(payload, store):
        worker_gate.wait(timeout=5.0)
        from app.agents.graph import run_grievance_pipeline as real_run

        res = real_run(payload, store)
        pipeline_state["done"] = True
        return res

    monkeypatch.setattr(worker_mod, "run_grievance_pipeline", gated_pipeline)

    try:
        with TestClient(app) as client:
            rz = client.get("/readyz")
            assert rz.status_code == 200
            assert rz.json()["mode"] == "benchmark_mock"

            resp = client.post(
                "/api/grievances",
                json={
                    "complaint_text": "Broken water pipe flooding lane near Shivaji Nagar, Nanded.",
                    "original_language": "en",
                    "confirmed_category_id": "C003",
                    "confirmed_taluka": "Nanded",
                    "confirmed_locality": "Shivaji Nagar",
                },
            )
            assert resp.status_code == 202
            assert pipeline_state["done"] is False, "202 returned only after pipeline finished (blocked!)"

            body = resp.json()
            assert body["ticket_id"].startswith("GRV-2026-")
            assert body["status"] == "QUEUED"
            assert body["poll_url"] == f"/api/grievances/{body['ticket_id']}/status"

            # Release worker and confirm background execution completes cleanly
            worker_gate.set()
            settled = _wait_for_status(client, body["ticket_id"])
            assert settled["is_terminal"] is True
            assert pipeline_state["done"] is True
            assert settled["grievance"]["grievance_id"] == body["ticket_id"]
            assert settled["status"] in {"HUMAN_REVIEW", "PROPOSED_RESOLUTION", "AUTO_RESOLVED"}
    finally:
        worker_gate.set()
        get_settings.cache_clear()


def test_idempotency_prevents_double_click_duplicates_but_keeps_distinct_tickets(monkeypatch):
    limiter.reset()
    cache_mod.clear_local_cache()
    monkeypatch.setenv("LLM_BENCHMARK_MODE", "mock")
    get_settings.cache_clear()

    try:
        with TestClient(app) as client:
            payload = {
                "complaint_text": "Streetlight dark near Taroda Naka, Nanded for 3 nights.",
                "original_language": "en",
                "confirmed_category_id": "C009",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Taroda Naka",
            }
            idem_headers = {"Idempotency-Key": "double-click-key-001"}
            r1 = client.post("/api/grievances", json=payload, headers=idem_headers)
            r2 = client.post("/api/grievances", json=payload, headers=idem_headers)
            assert r1.status_code == 202
            assert r2.status_code == 202
            assert r1.json()["ticket_id"] == r2.json()["ticket_id"]
            assert r2.json()["idempotent_replay"] is True

            # Distinct submissions (different or omitted Idempotency-Key) NEVER silently drop
            r3 = client.post(
                "/api/grievances",
                json=payload,
                headers={"Idempotency-Key": "distinct-citizen-key-002"},
            )
            r4 = client.post("/api/grievances", json=payload)
            assert r3.status_code == 202
            assert r4.status_code == 202
            assert r3.json()["ticket_id"] != r1.json()["ticket_id"]
            assert r4.json()["ticket_id"] != r3.json()["ticket_id"]

            _wait_for_status(client, r1.json()["ticket_id"])
            _wait_for_status(client, r3.json()["ticket_id"])
            _wait_for_status(client, r4.json()["ticket_id"])
    finally:
        get_settings.cache_clear()


def test_worker_retries_and_moves_to_dead_letter_with_replay(monkeypatch):
    limiter.reset()
    cache_mod.clear_local_cache()
    monkeypatch.setenv("LLM_BENCHMARK_MODE", "mock")
    monkeypatch.setenv("WORKER_MAX_RETRIES", "3")
    monkeypatch.setenv("WORKER_RETRY_BASE_SECONDS", "0.02")
    get_settings.cache_clear()

    attempts = {"count": 0}
    fail_mode = {"active": True}

    def flaky_pipeline(payload, store):
        attempts["count"] += 1
        if fail_mode["active"]:
            raise RuntimeError("Simulated upstream LLM outage")
        from app.agents.graph import run_grievance_pipeline as real_run

        return real_run(payload, store)

    monkeypatch.setattr(worker_mod, "run_grievance_pipeline", flaky_pipeline)

    officer_headers = {
        "Authorization": f"Bearer {create_access_token(email='officer@nivaran.local', role='OFFICER', name='DLQ Officer')}"
    }

    try:
        with TestClient(app) as client:
            resp = client.post(
                "/api/grievances",
                json={
                    "complaint_text": "Pipeline burst causing water shortage in Mukhed.",
                    "original_language": "en",
                    "confirmed_category_id": "C003",
                    "confirmed_taluka": "Mukhed",
                    "confirmed_locality": "Mukhed Main Bazaar",
                },
            )
            assert resp.status_code == 202
            ticket_id = resp.json()["ticket_id"]

            dlq_settled = _wait_for_status(client, ticket_id, timeout_s=10.0)
            assert dlq_settled["status"] == "DEAD_LETTER"
            assert dlq_settled["lifecycle_state"] == "DEAD_LETTER"
            assert attempts["count"] == 3

            dlq_list = client.get("/api/dead-letter-jobs", headers=officer_headers)
            assert dlq_list.status_code == 200
            matching = [j for j in dlq_list.json()["dead_letter_jobs"] if j["grievance_id"] == ticket_id]
            assert len(matching) == 1
            dlq_id = matching[0]["dlq_id"]

            # Replay once upstream recovers
            fail_mode["active"] = False
            replay_resp = client.post(f"/api/dead-letter-jobs/{dlq_id}/replay", headers=officer_headers)
            assert replay_resp.status_code == 200
            assert replay_resp.json()["status"] == "QUEUED"

            recovered = _wait_for_status(client, ticket_id, timeout_s=10.0)
            assert recovered["status"] in {"HUMAN_REVIEW", "PROPOSED_RESOLUTION", "AUTO_RESOLVED"}
    finally:
        get_settings.cache_clear()


def test_read_cache_serves_cached_responses_and_fails_open_when_redis_unavailable(monkeypatch):
    limiter.reset()
    cache_mod.clear_local_cache()
    monkeypatch.setenv("LLM_BENCHMARK_MODE", "mock")
    get_settings.cache_clear()

    class BrokenRedisClient:
        async def get(self, _key):
            raise ConnectionError("Redis unreachable")

        async def set(self, _key, _val, ex=None):
            raise ConnectionError("Redis unreachable")

        async def delete(self, *_keys):
            raise ConnectionError("Redis unreachable")

        async def aclose(self):
            return None

    async def fake_broken_redis():
        return BrokenRedisClient()

    monkeypatch.setattr(cache_mod, "get_async_redis", fake_broken_redis)

    try:
        with TestClient(app) as client:
            # First call populates local fallback cache even though Redis raises ConnectionError
            c1 = client.get("/api/categories")
            assert c1.status_code == 200
            assert c1.json()["count"] == 30

            # Second call reads from local TTL cache seamlessly
            c2 = client.get("/api/categories")
            assert c2.status_code == 200
            assert c2.json() == c1.json()

            g1 = client.get("/api/gis/centroids")
            assert g1.status_code == 200
            assert "centroids" in g1.json()

            a1 = client.get("/api/analytics")
            assert a1.status_code == 200
            assert "kpis" in a1.json()
    finally:
        get_settings.cache_clear()
