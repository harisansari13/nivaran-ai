"""Zero-dependency async smoke/failover verifier for a running NivaranAI edge.

Usage: python verify_scalability.py --base-url http://127.0.0.1:8080 --users 200
"""
from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import time
import urllib.error
import urllib.request
from collections import Counter


def fetch(url: str):
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(urllib.request.Request(url), timeout=15) as response:
            body = response.read(4096)
            return response.status, (time.perf_counter() - started) * 1000, response.headers.get("X-Served-By", "direct")
    except urllib.error.HTTPError as exc:
        return exc.code, (time.perf_counter() - started) * 1000, exc.headers.get("X-Served-By", "direct")
    except Exception:
        return 599, (time.perf_counter() - started) * 1000, "unreachable"


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8080")
    parser.add_argument("--users", type=int, default=200)
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    paths = ["/healthz", "/api/categories", "/api/departments", "/api/analytics", "/api/grievances/GRV-FAKE-999/status"]
    started = time.perf_counter()
    results = await asyncio.gather(*[
        asyncio.to_thread(fetch, base + paths[i % len(paths)]) for i in range(max(1, args.users))
    ])
    elapsed = time.perf_counter() - started
    statuses = Counter(r[0] for r in results)
    latencies = sorted(r[1] for r in results)
    served = Counter(r[2] for r in results)
    def pct(p): return latencies[min(len(latencies) - 1, max(0, int(len(latencies) * p) - 1))]
    transient_ok = sum(1 for code, _, _ in results if code < 500 or code in {502, 503, 504})
    print(json.dumps({
        "total_requests": len(results), "rps": round(len(results) / max(elapsed, 0.001), 2),
        "success_rate": round(transient_ok / max(len(results), 1), 4),
        "status_breakdown": dict(statuses), "p50_ms": round(pct(.50), 2),
        "p95_ms": round(pct(.95), 2), "p99_ms": round(pct(.99), 2),
        "rate_limited": statuses.get(429, 0), "x_served_by": dict(served),
    }, indent=2))
    return 1 if statuses.get(500, 0) or statuses.get(599, 0) else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
