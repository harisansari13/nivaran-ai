# Environment Configuration

NivaranAI uses two local `.env` files (both intentionally ignored by Git so live credentials are never exposed in a public repository):

* **Backend:** `APEX_PROTOCOL/01_Source_Code/Backend/.env` (copy from `.env.example`)
* **Frontend:** `APEX_PROTOCOL/01_Source_Code/Frontend/.env`

---

## 1. Backend Environment (`APEX_PROTOCOL/01_Source_Code/Backend/.env`)

```env
# Application & CORS
APP_NAME=NivaranAI
APP_ENV=development
CORS_ORIGINS=http://localhost:5174,[http://127.0.0.1:5174](http://127.0.0.1:5174),http://localhost:5173,[http://127.0.0.1:5173](http://127.0.0.1:5173)
CORS_ALLOWED_ORIGINS=http://localhost:5174,[http://127.0.0.1:5174](http://127.0.0.1:5174),http://localhost:5173,[http://127.0.0.1:5173](http://127.0.0.1:5173)

# Database & Supabase (leave blank to auto-fallback to local SQLite)
DATABASE_URL=postgresql://postgres.<project-ref>:<db-password>@[aws-0-ap-south-1.pooler.supabase.com:5432/postgres](https://aws-0-ap-south-1.pooler.supabase.com:5432/postgres)
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<your-supabase-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<your-supabase-service-role-key>

# Google Gemini API (leave blank for deterministic rule-based human-review fallback)
GEMINI_API_KEY=<your-gemini-api-key>
GEMINI_MODEL=gemini-2.5-flash
GEMINI_EMBEDDING_MODEL=text-embedding-004

# Langfuse Observability (leave blank to record local traces only)
LANGFUSE_SECRET_KEY=<your-langfuse-secret-key>
LANGFUSE_PUBLIC_KEY=<your-langfuse-public-key>
LANGFUSE_BASE_URL=[https://cloud.langfuse.com](https://cloud.langfuse.com)
LANGFUSE_PUBLIC_PROJECT_URL=[https://cloud.langfuse.com/project/cmx9x7bi900dlad0kpn3gzjnp](https://cloud.langfuse.com/project/cmx9x7bi900dlad0kpn3gzjnp)

# Policy & Clustering Guardrails
CONFIDENCE_REVIEW_THRESHOLD=0.75
DUPLICATE_SIMILARITY_THRESHOLD=0.72
DUPLICATE_WINDOW_DAYS=14
EMBEDDING_DIM=768

# Security, Scaling & Rate Limiting
JWT_SECRET_KEY=<replace-with-64-char-hex-secret>
JWT_ALGORITHM=HS256
JWT_EXPIRE_MINUTES=480
REDIS_URL=
INSTANCE_ID=local
DB_POOL_SIZE=5
DB_MAX_OVERFLOW=10
RATE_LIMIT_DEFAULT=120/minute
RATE_LIMIT_SUBMIT=15/minute

# Evaluator Demo RBAC Accounts (empty department ID = district-wide officer; e.g. D002 = Water Supply Dept)
OFFICER_DEMO_EMAIL=officer@nivaran.local
OFFICER_DEMO_PASSWORD=Officer@007
OFFICER_DEMO_DEPARTMENT_ID=
ADMIN_DEMO_EMAIL=admin@nivaran.local
ADMIN_DEMO_PASSWORD=Admin@007
```

### Backend Variable Reference

| Variable | Required | Default / Behavior |
| --- | :---: | --- |
| `APP_NAME` | No | `NivaranAI` |
| `APP_ENV` | No | `development` (`production` for deployed containers) |
| `CORS_ORIGINS` / `CORS_ALLOWED_ORIGINS` | No | Localhost Vite origins (`5173`, `5174`); add Nginx/public origin in deployment |
| `DATABASE_URL` | No | Supabase PostgreSQL URL; auto-fallbacks to local SQLite if empty or unreachable |
| `SUPABASE_URL` | No | Supabase project URL; optional (SQLite fallback active when omitted) |
| `SUPABASE_ANON_KEY` | No | Supabase publishable/anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | No | Supabase service-role key (`SUPABASE_SERVICE_KEY` / `SUPABASE_KEY` accepted as aliases) |
| `GEMINI_API_KEY` | No | Google Gemini API key (`LLM_API_KEY` alias); falls back to deterministic human-review triage if empty |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` |
| `GEMINI_EMBEDDING_MODEL` | No | `text-embedding-004` |
| `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | No | Langfuse Cloud API keys; no-op local tracing if empty |
| `LANGFUSE_BASE_URL` | No | `https://cloud.langfuse.com` (`LANGFUSE_HOST` accepted as alias) |
| `LANGFUSE_PUBLIC_PROJECT_URL` | No | `https://cloud.langfuse.com/project/cmx9x7bi900dlad0kpn3gzjnp` |
| `CONFIDENCE_REVIEW_THRESHOLD` | No | `0.75` — routes low-confidence cases to mandatory human review |
| `DUPLICATE_SIMILARITY_THRESHOLD` | No | `0.72` — semantic similarity cutoff for duplicate clustering |
| `DUPLICATE_WINDOW_DAYS` | No | `14` — rolling day window for duplicate detection |
| `EMBEDDING_DIM` | No | `768` — vector embedding dimension |
| `JWT_SECRET_KEY` | Dev only | 64-character hex signing secret for Officer/Admin sessions |
| `JWT_ALGORITHM` / `JWT_EXPIRE_MINUTES` | No | `HS256` / `480` |
| `REDIS_URL` | No | Empty by default; uses bounded in-memory cache and clock fallback |
| `INSTANCE_ID` | No | `local` — replica identifier returned in `X-Served-By` headers |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | No | `5` / `10` — per-replica SQLAlchemy pool limits |
| `RATE_LIMIT_DEFAULT` / `RATE_LIMIT_SUBMIT` | No | `120/minute` / `15/minute` |
| `OFFICER_DEMO_EMAIL` / `OFFICER_DEMO_PASSWORD` | No | `officer@nivaran.local` / `Officer@007` |
| `OFFICER_DEMO_DEPARTMENT_ID` | No | Empty for district-wide access, or department ID (e.g. `D002`) for scoped RBAC |
| `ADMIN_DEMO_EMAIL` / `ADMIN_DEMO_PASSWORD` | No | `admin@nivaran.local` / `Admin@007` |

---

## 2. Frontend Environment (`APEX_PROTOCOL/01_Source_Code/Frontend/.env`)

```env
# Google Maps JavaScript API Key for Nanded District GIS Map (optional)
VITE_GOOGLE_MAPS_API_KEY=<your-google-maps-js-api-key>

# NivaranAI Frontend Config
VITE_API_BASE_URL=[http://127.0.0.1:8000](http://127.0.0.1:8000)
VITE_DEMO_MODE=true
```

### Frontend Variable Reference

| Variable | Required | Default / Behavior |
| --- | :---: | --- |
| `VITE_GOOGLE_MAPS_API_KEY` | No | Google Maps JavaScript API key for the Nanded District GIS Map |
| `VITE_API_BASE_URL` | Yes | `http://127.0.0.1:8000` (use Nginx gateway URL in Docker mode) |
| `VITE_DEMO_MODE` | No | `true` — enables evaluator demo controls (e.g. Simulated Clock) |

---

## 3. Live Agent Tracing & Zero-Crash Fallback

* **Langfuse Traces Dashboard:** <https://cloud.langfuse.com/project/cmx9x7bi900dlad0kpn3gzjnp/traces>
* **Fresh-Machine Fallback:** Evaluators can run the full stack locally without external keys — missing or unreachable Supabase, Redis, Gemini, or Langfuse credentials automatically degrade to local SQLite, bounded in-memory caching, deterministic rule-based triage, and local no-op tracing.