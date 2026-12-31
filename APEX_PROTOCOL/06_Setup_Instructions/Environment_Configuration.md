# Environment configuration

Copy `01_Source_Code/Backend/.env.example` to `01_Source_Code/Backend/.env`. The local `.env` is intentionally ignored by Git.

| Variable | Required | Safe placeholder / behavior |
|---|---:|---|
| `APP_ENV` | No | `development` |
| `SUPABASE_URL` | No | empty; enables SQLite fallback |
| `SUPABASE_SERVICE_KEY` | No | empty; remote catalog disabled |
| `SUPABASE_KEY` | No | Alias accepted for `SUPABASE_SERVICE_KEY`; safe to leave empty |
| `DATABASE_URL` | No | empty; local SQLite fallback |
| `REDIS_URL` | No | empty; bounded in-memory fallback |
| `GEMINI_API_KEY` / `LLM_API_KEY` | No | empty; deterministic human-review triage |
| `LANGFUSE_PUBLIC_KEY` | No | empty; no-op tracing |
| `LANGFUSE_SECRET_KEY` | No | empty; no-op tracing |
| `LANGFUSE_HOST` | No | `https://cloud.langfuse.com` |
| `JWT_SECRET_KEY` | Dev only | `replace-with-local-development-secret` |
| `CORS_ALLOWED_ORIGINS` | No | localhost ports `5173,5174,8080,3000`; add the Nginx public origin in deployment |
| `CORS_ORIGINS` | No | Compatibility alias for the allowed-origin list |
| `INSTANCE_ID` | No | `local`; identifies a replica in logs and `X-Served-By` diagnostics |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | No | `5` / `10` |
| `RATE_LIMIT_PER_MINUTE` | No | `120` |

Never place production credentials in tracked files. Configure them through the deployment environment or a local ignored `.env`.

Langfuse dashboard: <https://cloud.langfuse.com/project/cmx9x7bi900dlad0kpn3gzjnp/traces>
