# NivaranAI Security, RBAC & Privacy Guide

## 1. Authentication & Role-Based Access Control (RBAC)

Implemented in [backend/app/security.py](./backend/app/security.py) and [backend/app/routes/auth.py](./backend/app/routes/auth.py):

- **JWT Signing:** HS256 Bearer tokens (`PyJWT`) carrying `sub`, `email`, `role`, `name`, `iat`, and `exp` claims (default TTL `JWT_EXPIRE_MINUTES=480`).
- **Startup Secret Enforcement:** `get_jwt_secret()` raises a fatal `RuntimeError` on startup if `APP_ENV=production` and `JWT_SECRET_KEY` is missing or shorter than 32 characters.
- **Password Storage:** Bcrypt hashes verified via `bcrypt.checkpw` against `OFFICER_DEMO_PASSWORD_HASH` and `ADMIN_DEMO_PASSWORD_HASH` using `secrets.compare_digest` on email matching.

### Access Matrix

| Capability / Endpoint Group | `PUBLIC` (Citizen) | `OFFICER` | `ADMIN` |
|---|---|---|---|
| `GET /healthz`, `/readyz`, `/health`, `/api/categories`, `/api/departments`, `/api/gis/centroids` | Allowed | Allowed | Allowed |
| `POST /api/grievances/draft`, `POST /api/grievances`, `GET /api/grievances/{id}/status`, `GET /api/grievances/{id}`, `POST /api/grievances/{id}/dispute` | Allowed (PII-masked) | Allowed | Allowed |
| `GET /api/analytics` | Public KPIs + masked markers | Full officer SLA alerts | Full officer SLA alerts |
| `GET /api/grievances`, `GET /api/grievances/history`, `PATCH /assign`, `PATCH /status`, `GET /incidents`, `PATCH /incidents/{id}/confirm`, `GET/POST /work-orders`, `GET /audit-logs`, `GET /traces/{id}`, `GET/POST /dead-letter-jobs*` | `401 Unauthorized` | Allowed | Allowed |
| `POST /api/datasets/upload` | `401 Unauthorized` | `403 Forbidden` | Allowed (`.csv` <= 5 MB) |
| `DELETE` / `PUT` / `PATCH` on `/api/audit-logs*` | `401 Unauthorized` | `403 Forbidden` | `403 Forbidden` |

---

## 2. Deterministic Safety & Policy Guardrails

1. **Zero AI Auto-Closure on Sensitive Cases:**
   - In `policy_gate_node` ([policy_gate.py](./backend/app/agents/policy_gate.py)), any category with `sensitive=true` (or `auto_resolution_allowed=false` or `ai_confidence < 0.85`) is deterministically routed to `HUMAN_REVIEW`.
   - In `PATCH /api/grievances/{grievance_id}/status` ([grievances.py](./backend/app/routes/grievances.py)), attempting to set `ai_auto_closed=true` or `status="AUTO_RESOLVED"` on a `sensitive` ticket raises **`HTTP 403 Forbidden`** and records `HARD_GUARDRAIL_NEVER_AUTO_CLOSE_SENSITIVE` in `audit_logs`.
2. **Never Auto-Reject or Assign Legal Liability:** Guardrails disallow automated rejection or blame attribution; uncertain/disputed tickets require officer adjudication.

---

## 3. DPDP Act 2023 Alignment & PII Protection

- **Regex PII Redaction (`mask_pii` in [utils.py](./backend/app/utils.py)):** Redacts emails (`[EMAIL_REDACTED]`), Indian mobile numbers (`[PHONE_REDACTED]`), and 12-digit ID numbers (`[ID_REDACTED]`) across `ai_summary`, `resolution_text`, `audit_logs.reasoning`, `dead_letter_jobs.payload`, and public/sensitive ticket views.
- **Identity Hiding:** Categories with `identity_hiding=true` replace `broad_location_locality` with `"Protected Locality (Identity Hidden)"` and mask `complaint_text`.
- **Broad-Centroid GIS Policy:** `get_broad_taluka_coords` snaps markers strictly to broad Nanded Taluka centroids (`NANDED_TALUKA_COORDS`), passing `seed_text=""` (zero jitter) for public/sensitive/hidden markers so street-level coordinates are never exposed.
- **Sanitized Telemetry (`sanitize_for_trace`):** Strips `embedding`, `audio_bytes`, `raw_cot`, and `private_reasoning` and masks PII before sending spans to Langfuse Cloud or saving `agent_traces`.

---

## 4. Transport, Rate Limits, Input Sanitization & Audit

- **CORS Lockdown ([main.py](./backend/app/main.py)):** Rejects wildcard `*`; allows only explicit `CORS_ALLOWED_ORIGINS` (`http://localhost:5174,http://127.0.0.1:5174` in dev), `GET`/`POST`/`PATCH`/`OPTIONS`, and `Authorization`, `Content-Type`, `Idempotency-Key`.
- **Security Headers Middleware:** Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(), camera=(), microphone=(self)`, and `Strict-Transport-Security` when `APP_ENV=production`.
- **Rate Limiting (`slowapi`):** Backed by `REDIS_URL` when set (else in-memory): `RATE_LIMIT_DEFAULT=120/minute`, `RATE_LIMIT_SUBMIT=15/minute`, `RATE_LIMIT_LOGIN=10/minute`, `RATE_LIMIT_UPLOAD=5/minute`. Returns `429` JSON on overflow.
- **Prompt Injection & Input Sanitization:** `sanitize_untrusted_text()` strips null/control bytes and enforces length bounds; `wrap_untrusted_for_llm()` encloses citizen input inside `<citizen_complaint_untrusted>` delimiters in [intake.py](./backend/app/agents/intake.py).
- **Append-Only Audit Logging:** Every AI triage, login success/failure, assignment, status transition, guardrail block, dispute, CSV upload, and DLQ move/replay writes a timestamped `audit_logs` entry. API mutations (`DELETE`/`PUT`/`PATCH`) on `/api/audit-logs*` are blocked with `403`.

---

## 5. Secret Management & Key Rotation Procedure

- Never commit `.env`, `.env.*`, `*.pem`, or `*.key` files (enforced via `.gitignore`, `backend/.dockerignore`, `frontend/.dockerignore`).
- **Rotating `JWT_SECRET_KEY`:** Generate a 32+ byte hex secret (`openssl rand -hex 32`), update `JWT_SECRET_KEY` on both `nivaran-api` and `nivaran-worker` (or host secret manager), and restart services. Active officer sessions expire immediately and re-authenticate cleanly.
- **Rotating Officer/Admin Passwords:** Generate a new bcrypt hash (`python -c "import bcrypt; print(bcrypt.hashpw(b'NEW_PASS', bcrypt.gensalt()).decode())"`), update `OFFICER_DEMO_PASSWORD_HASH` / `ADMIN_DEMO_PASSWORD_HASH`, and redeploy.
- **Rotating `SUPABASE_SERVICE_KEY`, `GEMINI_API_KEY`, `REDIS_URL`, `LANGFUSE_SECRET_KEY`:** Update secrets in host environment settings, roll services (`api` + `worker`), and verify `/readyz` returns `200 OK` (`"status": "ready"`).
