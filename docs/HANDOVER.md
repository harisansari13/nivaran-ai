# Government Engineering Handover Checklist

## 1. Deliverables Matrix

| Deliverable | Path / Artifact | Verification Status |
|---|---|---|
| FastAPI Multi-Agent Backend | [backend/app/main.py](../backend/app/main.py) | `pytest tests/ -v` (`11 passed`) |
| Decoupled Async Worker + DLQ | [backend/app/worker.py](../backend/app/worker.py) | Tested (`DEAD_LETTER` + replay) |
| Redis Cache & Idempotency | [backend/app/cache.py](../backend/app/cache.py) | Tested (fail-open verified) |
| DB Schema & DLQ Migrations | [001_init_schema.sql](../backend/migrations/001_init_schema.sql), [002_async_queue_dlq.sql](../backend/migrations/002_async_queue_dlq.sql) | Ready for Supabase SQL Editor |
| Frontend React PWA + GIS | [frontend/](../frontend/) | `npm run build` (`vite build` passed) |
| Handover Compose Stack | [docker-compose.yml](../docker-compose.yml) | `docker compose config OK` |
| Cloud Blueprints | [render.yaml](../render.yaml), [frontend/vercel.json](../frontend/vercel.json) | Validated YAML / JSON |
| Burst Load Benchmark Kit | [load_tests/burst_10k.js](../load_tests/burst_10k.js), [summarize_k6.py](../load_tests/summarize_k6.py) | Ready for target run |

---

## 2. Complete Environment Variable Inventory

### Backend (`backend/.env` — from [backend/.env.example](../backend/.env.example) & [config.py](../backend/app/config.py))

| Variable | Default / Example | Purpose |
|---|---|---|
| `APP_ENV` | `development` (`production` in prod) | Enables HSTS and strict `JWT_SECRET_KEY` enforcement |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5174,http://127.0.0.1:5174` | Explicit comma-separated allowed browser origins (`CORS_ORIGINS` alias) |
| `JWT_SECRET_KEY` | *(required >= 32 chars in prod)* | HS256 signing secret (`openssl rand -hex 32`) |
| `JWT_ALGORITHM` | `HS256` | JWT signing algorithm |
| `JWT_EXPIRE_MINUTES` | `480` | Token expiration window in minutes |
| `OFFICER_DEMO_EMAIL` | `officer@nivaran.local` | Officer login email |
| `OFFICER_DEMO_PASSWORD_HASH` | *(bcrypt hash)* | Officer account password hash (`$2b$...`) |
| `ADMIN_DEMO_EMAIL` | `admin@nivaran.local` | Admin login email |
| `ADMIN_DEMO_PASSWORD_HASH` | *(bcrypt hash)* | Admin account password hash (`$2b$...`) |
| `REDIS_URL` | *(empty = in-memory/asyncio fallback)* | `redis://` or `rediss://` URL for rate limits, caching, and worker queue |
| `RATE_LIMIT_DEFAULT` | `120/minute` | Default per-IP rate limit (`slowapi`) |
| `RATE_LIMIT_SUBMIT` | `15/minute` | Citizen intake / draft / dispute limit (`RATE_LIMIT_LOGIN=10/minute`, `RATE_LIMIT_UPLOAD=5/minute` in `config.py`) |
| `WORKER_CONCURRENCY` | `10` | Max concurrent LangGraph pipeline runs per worker (`asyncio.Semaphore`) |
| `WORKER_MAX_RETRIES` | `3` | Retry attempts before moving job to `DEAD_LETTER` (`WORKER_RETRY_BASE_SECONDS=0.5`, `QUEUE_MAXSIZE=20000`) |
| `LLM_BENCHMARK_MODE` | `false` (`mock` for k6 only) | Disables paid Gemini/Langfuse calls during burst benchmarks; exposed in `/readyz` |
| `DB_POOL_SIZE` | `20` | SQLAlchemy Postgres connection pool size |
| `DB_MAX_OVERFLOW` | `20` | SQLAlchemy burst overflow connections (`DB_POOL_RECYCLE=300`) |
| `DATABASE_URL` | *(empty = `sqlite:///backend/nivaran_local.db`)* | Optional SQLAlchemy Postgres URL (supports PgBouncer port `6543` with `prepare_threshold=0`) |
| `SUPABASE_URL` | *(blank)* | Supabase project REST URL |
| `SUPABASE_SERVICE_KEY` | *(blank)* | Supabase `service_role` key (`SUPABASE_SERVICE_ROLE_KEY` alias) |
| `GEMINI_API_KEY` | *(blank = deterministic NLP fallback)* | Google Gemini API key |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Generative model for intake extraction |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-001` | Embedding model (`768`-dim) |
| `LANGFUSE_PUBLIC_KEY` | *(blank)* | Langfuse Cloud public key |
| `LANGFUSE_SECRET_KEY` | *(blank)* | Langfuse Cloud secret key |
| `LANGFUSE_HOST` | `https://cloud.langfuse.com` | Langfuse host URL (`LANGFUSE_BASE_URL` alias) |
| `LANGFUSE_PROJECT_ID` | *(blank)* | Langfuse project ID used to build trace links |

### Frontend (`frontend/.env` — from [frontend/.env.example](../frontend/.env.example))

| Variable | Default / Example | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | *(empty = Vite `/api` proxy in dev)* | HTTPS URL of deployed backend API (e.g., `https://nivaran-api.onrender.com`) |
| `VITE_GOOGLE_MAPS_API_KEY` | *(empty = OpenStreetMap Leaflet fallback)* | HTTP-referrer-restricted Google Maps JavaScript API key |

---

## 3. Operations, Scaling Knobs & Recovery

- **Scaling Concurrency (`WORKER_CONCURRENCY`):** Start at `10` per worker container. Scale horizontally by running multiple `worker` replicas sharing `REDIS_URL`, keeping total `workers * WORKER_CONCURRENCY` within your Gemini API RPM quota.
- **Database Connection Budget (`DB_POOL_SIZE` / `DB_MAX_OVERFLOW`):** Total worst-case Postgres connections = `(api_replicas * (DB_POOL_SIZE + DB_MAX_OVERFLOW))`. Use Supabase PgBouncer port `6543` in production.
- **Dead-Letter Queue (DLQ) Replay Workflow:**
  1. Authenticate as `OFFICER` or `ADMIN` via `POST /api/auth/login`.
  2. Inspect failed jobs: `GET /api/dead-letter-jobs`.
  3. After upstream recovery (e.g., Gemini key quota restored), replay via `POST /api/dead-letter-jobs/{dlq_id}/replay` — re-queues ticket to `QUEUED` and logs `ZERO_SILENT_DROP_DLQ_REPLAY` in `audit_logs`.
- **Database Backup & Restore:** Enable Supabase Point-in-Time Recovery (PITR) or scheduled `pg_dump` snapshots covering `department_directory`, `grievance_category_master`, `mock_grievance_history`, `incident_clusters`, `grievances`, `work_orders`, `audit_logs`, `agent_traces`, `idempotency_keys`, and `dead_letter_jobs`.

---

## 4. Recommended Post-Handover Hardening

1. **SSO / NIC Parichay / OIDC Integration:** Replace env-configured demo officer/admin accounts in [security.py](../backend/app/security.py) with database-backed `users` table + government OIDC/SAML SSO.
2. **Citizen OTP / Verification:** Gate `POST /api/grievances/{id}/dispute` and public status tracking with SMS/e-Pramaan OTP tokens for production citizen portals.
3. **Live Department Webhook Signing:** Implement HMAC-SHA256 signed webhook delivery with retries inside `dispatch_work_order()` ([action_agent.py](../backend/app/agents/action_agent.py)) replacing simulated `mock_webhook_id` payloads.
4. **Database Row-Level Security (RLS) Audit:** Configure strict Postgres RLS policies on all Supabase tables alongside service-role-only backend access.
5. **External Secret Manager & WAF:** Store `JWT_SECRET_KEY`, `SUPABASE_SERVICE_KEY`, and `GEMINI_API_KEY` in AWS Secrets Manager / GCP Secret Manager / Vault, and place Cloudflare / Cloud Armor WAF in front of `/api/grievances`.
