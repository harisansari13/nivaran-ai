# NivaranAI Deployment Guide

## 1. Database Setup: Supabase PostgreSQL + PgBouncer (`6543`)

1. Open the **Supabase SQL Editor** and execute in order:
   - [backend/migrations/001_init_schema.sql](../backend/migrations/001_init_schema.sql) (creates `vector` extension, core tables, `agent_traces`, HNSW indexes, `match_historical_grievances` RPC, and `service_role` grants)
   - [backend/migrations/002_async_queue_dlq.sql](../backend/migrations/002_async_queue_dlq.sql) (creates `idempotency_keys` and `dead_letter_jobs` + grants)
2. Seed baseline datasets (if starting fresh):
   ```bash
   cd backend
   python scripts/ingest_csv.py
   ```
3. **Transaction Pooler (`DATABASE_URL`):** When configuring direct SQLAlchemy Postgres pooling (`DB_POOL_SIZE=20`, `DB_MAX_OVERFLOW=20`, `DB_POOL_RECYCLE=300`) against Supabase's PgBouncer Transaction Pooler on port **`6543`**, disable prepared statements (`prepare_threshold=0` / `prepare_threshold=None` handled automatically by [database.py](../backend/app/database.py) for `+psycopg` on `:6543`):
   ```text
   DATABASE_URL=postgresql+psycopg://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require&prepare_threshold=0
   ```

---

## 2. Redis Setup (Upstash `rediss://` or Managed Redis)

1. Provision a Redis instance (e.g., Upstash Serverless Redis).
2. Copy the TLS connection string (`rediss://default:<token>@<endpoint>:<port>`) into `REDIS_URL` on **both** the API service and the Worker service.
3. Verify [cache.py](../backend/app/cache.py) and [worker.py](../backend/app/worker.py) can reach Redis; `GET /readyz` reports `"queue_backend": "redis"`.

---

## 3. Backend Web + Worker Deployment

### Option A: Render Blueprint ([render.yaml](../render.yaml))
1. Connect the repository in Render using `render.yaml` — provisions two Docker services from `backend/Dockerfile`:
   - **`nivaran-api`** (`web`, health check `/healthz`, `uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers`)
   - **`nivaran-worker`** (`worker`, command `python -m app.worker`)
2. Populate all `sync: false` environment variables in the Render dashboard (`APP_ENV=production`, `JWT_SECRET_KEY` >= 32 chars, `CORS_ALLOWED_ORIGINS` set to your exact HTTPS Vercel URL, bcrypt password hashes, `REDIS_URL`, `SUPABASE_*`, `GEMINI_API_KEY`, `LANGFUSE_*`).
3. Ensure `LLM_BENCHMARK_MODE=false` in production.

### Option B: Railway / Google Cloud Run / Self-Hosted Docker
- Build image from [backend/Dockerfile](../backend/Dockerfile) (`python:3.12-slim`, non-root `appuser`).
- Run `api` with default CMD and `worker` with override `python -m app.worker` sharing identical env vars (`REDIS_URL`, `SUPABASE_*`, `GEMINI_API_KEY`, `JWT_SECRET_KEY`).
- In multi-hop reverse proxies, scope `--forwarded-allow-ips` to trusted ingress CIDRs.

---

## 4. Frontend PWA Deployment (Vercel / Nginx)

### Vercel ([frontend/vercel.json](../frontend/vercel.json))
1. Set Vercel Root Directory to `frontend` (Framework Preset: `Vite`, Build Command: `npm run build`, Output Directory: `dist`).
2. Configure environment variables in Vercel Project Settings:
   - `VITE_API_BASE_URL=https://<your-deployed-backend-domain>` (no trailing slash)
   - `VITE_GOOGLE_MAPS_API_KEY=<your-restricted-browser-key>` (optional; falls back to OpenStreetMap Leaflet if empty)
3. `frontend/vercel.json` automatically configures SPA fallback rewrites (excluding `/api/*`, `/assets/*`, `sw.js`, `manifest.webmanifest`, and PWA icons) and `Cache-Control: no-cache, no-store, must-revalidate` on `/sw.js` and `/manifest.webmanifest`.

### Docker / Nginx ([frontend/Dockerfile](../frontend/Dockerfile) + [frontend/nginx.conf](../frontend/nginx.conf))
```bash
docker build -t nivaran-frontend \
  --build-arg VITE_API_BASE_URL=https://api.example.com \
  --build-arg VITE_GOOGLE_MAPS_API_KEY= \
  ./frontend
docker run -p 5174:80 nivaran-frontend
```

---

## 5. Google Maps Key & CORS Lockdown

1. **Google Cloud Console:** Restrict `VITE_GOOGLE_MAPS_API_KEY` by **HTTP referrers** (`https://<your-vercel-domain>/*`, `http://localhost:5174/*`) and restrict API scope to **Maps JavaScript API** only.
2. **Backend CORS:** Set `CORS_ALLOWED_ORIGINS=https://<your-vercel-domain>` in `nivaran-api` environment variables (never `*`).

---

## 6. Health Checks & Rollback Procedure

- **Liveness (`/healthz`):** Must return `200 {"status": "ok", "service": "nivaran-ai"}`.
- **Readiness (`/readyz`):** Verifies active database query and returns `200 {"status": "ready", "database_backend": "...", "mode": "live", "queue_backend": "..."}` (returns `503` if DB is unreachable).
- **Rollback Steps:**
  1. Re-promote the previous known-good container/Vercel deployment or `git revert <sha>` on `main`.
  2. Never reset or drop `grievances`, `audit_logs`, or `dead_letter_jobs` tables during rollback—schema migrations (`001`, `002`) are additive and idempotent.
  3. Drain or inspect any failed queue items via `GET /api/dead-letter-jobs` after rollback stabilizes.
