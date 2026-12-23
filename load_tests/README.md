# NivaranAI Load Testing (`load_tests/burst_10k.js`)

Burst traffic benchmark script for **Grafana k6** testing concurrent citizen reads (cached via Redis) and non-blocking `HTTP 202 Accepted` async grievance ingestion.

## Important Safety Reminder: Enable Benchmark Mock Mode

Before running a burst load test, **ALWAYS set `LLM_BENCHMARK_MODE=mock`** on the backend and worker so k6 measures real FastAPI + PostgreSQL/Supabase + Redis Queue throughput without exhausting paid Gemini API quota or triggering upstream `429` limits.

Verify readiness shows benchmark mode explicitly before starting:
```bash
curl http://127.0.0.1:8000/readyz
# Expected: {"status":"ready","database_backend":"...","mode":"benchmark_mock","queue_backend":"redis"}
```

## 1. Local Benchmark Setup (Redis + Multi-Worker Uvicorn)

1. Start Redis locally (or configure Upstash `rediss://...` in `backend/.env`):
   ```bash
   docker run --rm -p 6379:6379 redis:7-alpine
   ```
2. Start the decoupled background worker (`backend/`):
   ```bash
   LLM_BENCHMARK_MODE=mock REDIS_URL=redis://127.0.0.1:6379/0 WORKER_CONCURRENCY=20 python -m app.worker
   ```
3. Start FastAPI with multiple workers and lifted benchmark rate limits (`backend/`):
   ```bash
   LLM_BENCHMARK_MODE=mock REDIS_URL=redis://127.0.0.1:6379/0 RATE_LIMIT_DEFAULT=100000/minute RATE_LIMIT_SUBMIT=100000/minute uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 4
   ```
4. Run k6 locally and export the summary JSON for Markdown reporting:
   ```bash
   k6 run --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" --summary-export load_tests/last_summary.json load_tests/burst_10k.js
   python load_tests/summarize_k6.py
   ```
   Paste the formatted output into [BENCHMARK_REPORT.md](./BENCHMARK_REPORT.md).

## 2. Staging Benchmark

Point `BASE_URL` at your staging deployment (with `LLM_BENCHMARK_MODE=mock` enabled on staging only during the test window):
```bash
BASE_URL=https://staging-api.example.com k6 run --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" --summary-export load_tests/last_summary.json load_tests/burst_10k.js
python load_tests/summarize_k6.py
```

## Metrics Reported
- `http_req_duration` (p95 < 500ms, p99 < 1200ms)
- `http_req_failed` (< 2%)
- `submit_202_accepted` & `submit_202_duration_ms`
- `read_200_ok`
- Total requests/sec (RPS) across burst reads and async `202` ingestion
