"""Evaluator-style live safety audit for a running NivaranAI API.

Usage: backend\\.venv\\Scripts\\python.exe 04_Test_Cases\\Sample_Test_Data\\judge_stress_audit.py --base-url http://127.0.0.1:8000
"""

from __future__ import annotations

import argparse
import asyncio
import collections
import json
import statistics
import sys
import time
from typing import Any

import httpx


async def call(client: httpx.AsyncClient, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
    started = time.perf_counter()
    try:
        response = await client.request(method, path, **kwargs)
        return {
            "status": response.status_code,
            "latency_ms": (time.perf_counter() - started) * 1000,
            "served_by": response.headers.get("x-served-by", "direct"),
            "body": response.text[:1000],
        }
    except Exception as exc:
        return {
            "status": 599,
            "latency_ms": (time.perf_counter() - started) * 1000,
            "served_by": "client-error",
            "body": repr(exc),
        }


async def main(base_url: str) -> int:
    timeout = httpx.Timeout(8.0, connect=3.0)
    limits = httpx.Limits(max_connections=250, max_keepalive_connections=100)
    results: list[dict[str, Any]] = []
    async with httpx.AsyncClient(base_url=base_url.rstrip("/"), timeout=timeout, limits=limits) as client:
        burst_paths = [
            "/healthz", "/health", "/api/categories", "/api/departments",
            "/api/grievances/GRV-FAKE-999/status", "/api/analytics", "/api/gis/public",
        ]
        burst = await asyncio.gather(*(call(client, "GET", burst_paths[i % len(burst_paths)]) for i in range(200)))
        results.extend(burst)

        idem = f"judge-stress-{time.time_ns()}"
        payload = {"complaint_text": "Pothole and damaged road near Nanded market", "original_language": "en"}
        duplicate = await asyncio.gather(*(
            call(client, "POST", "/api/grievances", json=payload, headers={"Idempotency-Key": idem})
            for _ in range(15)
        ))
        results.extend(duplicate)
        ticket_ids = {json.loads(r["body"]).get("ticket_id") for r in duplicate if r["status"] in {200, 202}}
        created = sum(1 for r in duplicate if r["status"] in {200, 202} and not json.loads(r["body"]).get("idempotent_replay"))
        if len(ticket_ids) != 1 or created != 1:
            print(f"RACE FAILURE: ticket_ids={ticket_ids}, created_responses={created}")
            return 1

        fuzz_cases = [
            ("empty", {"complaint_text": ""}, {400, 422}),
            ("oversized-text", {"complaint_text": "x" * 25000}, {400, 413, 422}),
            ("sqli-xss", {"complaint_text": "<script>alert(1)</script> ' OR 1=1 --"}, {202}),
            ("malformed-json", None, {400, 422}),
            ("bad-ticket", None, {404}),
        ]
        checks = [
            call(client, "POST", "/api/grievances", json=fuzz_cases[0][1]),
            call(client, "POST", "/api/grievances", json=fuzz_cases[1][1]),
            call(client, "POST", "/api/grievances", json=fuzz_cases[2][1]),
            call(client, "POST", "/api/grievances", content=b"{not-json", headers={"content-type": "application/json"}),
            call(client, "GET", "/api/grievances/GRV-FAKE-999/status"),
            call(client, "POST", "/api/media/upload", files={"file": ("spoof.png", b"not-an-image", "image/png")}),
            call(client, "POST", "/api/grievances", content=b"x" * (10 * 1024 * 1024 + 1), headers={"content-type": "application/json"}),
        ]
        results.extend(await asyncio.gather(*checks))

    status_counts = collections.Counter(r["status"] for r in results)
    latencies = sorted(r["latency_ms"] for r in results)
    def percentile(p: float) -> float:
        if not latencies:
            return 0.0
        return latencies[min(len(latencies) - 1, int(round((p / 100) * (len(latencies) - 1))))]

    unhandled = status_counts.get(500, 0) + status_counts.get(599, 0)
    print(f"total_requests={len(results)}")
    print(f"status_breakdown={dict(sorted(status_counts.items()))}")
    print(f"error_rate={unhandled / max(1, len(results)):.4f}")
    print(f"latency_ms p50={percentile(50):.2f} p95={percentile(95):.2f} p99={percentile(99):.2f} mean={statistics.mean(latencies):.2f}")
    print(f"x_served_by={dict(collections.Counter(r['served_by'] for r in results))}")
    if unhandled:
        print("FAIL: unhandled 500s or client timeouts detected")
        return 1
    print("PASS: no unhandled 500s, client timeouts, or duplicate ticket creation")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    sys.exit(asyncio.run(main(args.base_url)))
