# NivaranAI Load-Test Benchmark Report

> **Integrity Policy:** This report template contains **no fabricated numbers**. Run `load_tests/burst_10k.js` against your target environment and paste the exact output from `python load_tests/summarize_k6.py`.

---

## 1. Benchmark Mode vs. Live-LLM Latency

| Mode | Configuration | What It Measures |
|---|---|---|
| **Burst Capacity Benchmark (`benchmark_mock`)** | `LLM_BENCHMARK_MODE=mock` (exposed explicitly at `GET /readyz`) | Real HTTP ingestion (`POST /api/grievances` -> `202 Accepted`), Pydantic validation, idempotency deduplication, Redis read caching, database writes, and Redis/worker queue absorption **without burning paid Gemini API quota or hitting upstream `429` limits**. |
| **Live End-to-End Pipeline (`live`)** | `LLM_BENCHMARK_MODE=false` with valid `GEMINI_API_KEY` | Full end-to-end citizen wait time including live `gemini-2.5-flash` extraction, `gemini-embedding-001` embeddings, Supabase `pgvector` RPC retrieval, and Langfuse trace upload inside the background worker (`WORKER_CONCURRENCY=10`). |

---

## 2. Test Scenarios (`load_tests/burst_10k.js`)

1. **`burst_reads` (`ramping-vus` up to 300 VUs):**
   - Hits `GET /healthz`, `GET /api/categories` (300s cache TTL), `GET /api/gis/centroids` (30s cache TTL), and `GET /api/analytics` (15s cache TTL).
   - Threshold: `read_200_ok > 99%`.
2. **`burst_async_submissions` (`ramping-vus` up to 250 VUs):**
   - Sends `POST /api/grievances` with unique `Idempotency-Key` headers and immediately polls `GET /api/grievances/{ticket_id}/status`.
   - Thresholds: `submit_202_accepted > 98%`, `http_req_duration` `p(95) < 500ms`, `p(99) < 1200ms`, `http_req_failed < 2%`.
3. **Queue Drain Recovery Verification:**
   - After the burst ends, verify Redis queue `nivaran:queue:grievances` drains to `0` and check `GET /api/dead-letter-jobs` (authenticated as Officer/Admin) to confirm zero silent ticket drops.

---

## 3. Recorded Run Summary

- **Environment:** `[PENDING — e.g., Docker Compose local / Render + Supabase Port 6543 + Upstash Redis]`
- **Date / Commit SHA:** `[PENDING]`
- **Readiness Mode (`GET /readyz`):** `[PENDING — confirm "mode": "benchmark_mock" or "live"]`
- **Uvicorn / Worker Topology:** `[PENDING — e.g., 4 Uvicorn workers + WORKER_CONCURRENCY=20]`

### Metrics Table

`[PENDING — run k6 and paste summarize_k6.py output]`

```text
# Generate and format results:
k6 run --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" --summary-export load_tests/last_summary.json load_tests/burst_10k.js
python load_tests/summarize_k6.py
```

| Metric | Observed Value |
|---|---|
| Total Requests | `[PENDING — run k6 and paste summarize_k6.py output]` |
| Throughput (RPS) | `[PENDING — run k6 and paste summarize_k6.py output]` |
| p50 Latency (`med`) | `[PENDING — run k6 and paste summarize_k6.py output]` |
| p95 Latency (`p(95)`) | `[PENDING — run k6 and paste summarize_k6.py output]` |
| p99 Latency (`p(99)`) | `[PENDING — run k6 and paste summarize_k6.py output]` |
| HTTP Error Rate | `[PENDING — run k6 and paste summarize_k6.py output]` |
| `202 Accepted` Count | `[PENDING — run k6 and paste summarize_k6.py output]` |
| `202` Submit p95 Latency | `[PENDING — run k6 and paste summarize_k6.py output]` |

---

## 4. Queue Drain & DLQ Verification

- **Queued Tickets Remaining (`LLEN nivaran:queue:grievances`):** `[PENDING]`
- **Dead-Letter Count (`GET /api/dead-letter-jobs`):** `[PENDING]`
- **Observations / Bottlenecks:** `[PENDING]`
