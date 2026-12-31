# NivaranAI — Agentic Civic Grievance Redressal (Team APEX_PROTOCOL | HackFusion 4.0)

NivaranAI is Nanded District’s multilingual civic-grievance portal for citizens and officers. Citizens can submit and track grievances in **English / मराठी / हिन्दी** through a Cosmic Dark UI and citizen workspace; officers manage policy-aware work orders, SLA signals, escalations, and audit history from the Officer Command Center.

![React + Vite](https://img.shields.io/badge/React%20%2B%20Vite-1f2937?style=flat-square) ![FastAPI + LangGraph](https://img.shields.io/badge/FastAPI%20%2B%20LangGraph-1f2937?style=flat-square) ![Supabase + SQLite Fallback](https://img.shields.io/badge/Supabase%20%2B%20SQLite%20Fallback-1f2937?style=flat-square) ![Nginx Load Balancer](https://img.shields.io/badge/Nginx%20Load%20Balancer-1f2937?style=flat-square) ![Langfuse Tracing](https://img.shields.io/badge/Langfuse%20Tracing-1f2937?style=flat-square) ![37/37 Pytest Passing](https://img.shields.io/badge/pytest-37%2F37%20passing-16a34a?style=flat-square)

## Live agent observability

View the live [NivaranAI Langfuse tracing dashboard](https://cloud.langfuse.com/project/cmx9x7bi900dlad0kpn3gzjnp/traces). Each grievance follows the five-agent LangGraph pipeline:

    intake_node → rag_cluster_node → policy_gate_node → sla_predictor_node → action_node

## Extensions 01–07 implementation matrix

| Extension | What it delivers | Where to inspect or test |
|---|---|---|
| **01 — Policy versioning** | Versioned policy packs, validation, application, and idempotent re-application. | Backend/app/policy_engine.py, Backend/app/routes/policy_routes.py; GET /api/policy/active, GET /api/policy/versions, POST /api/policy/apply, POST /api/policy/reapply. |
| **02 — Governance and safety** | Authentication, injection protection, policy gates, human-review controls, and audit events. | Backend/app/security.py, Backend/app/injection_guard.py, Backend/app/agents/policy_gate.py; exercise login and sensitive-grievance flows. |
| **03 — Task orchestration** | Officer task creation, transfer, updates, and closure DAG checks. | Backend/app/ext3_tasks.py, Backend/app/routes/ext3_ext7_routes.py; GET/POST /api/grievances/{id}/tasks, PATCH /api/tasks/{id}, transfer and closure-check routes. |
| **04 — Field verification** | Evidence upload, media validation, verification reports, and audit persistence. | Backend/app/field_verification.py, Backend/app/routes/ext4_media_routes.py; POST /api/media/upload, evidence, and verify-evidence routes. |
| **05 — Silent-citizen detection** | Silence-state analysis and proactive follow-up recommendations. | Backend/app/ext5_silence.py, Backend/app/routes/ext5_ext6_routes.py; POST /api/citizens/check-silence, GET /api/citizens/silence-state. |
| **06 — Hotspot analytics** | Incident clustering, recurring-hotspot analytics, and preventive inspection approval. | Backend/app/hotspot_analyzer.py; GET /api/analytics/hotspots, POST /api/hotspots/{id}/approve-inspection, and the analytics screen. |
| **07 — Escalation and hash-chain audit** | Clock controls, escalation/reopen actions, idempotency, timelines, and SHA-256 ledger verification. | Backend/app/ext7_escalations.py, Backend/app/agents/action_agent.py; /api/clock/*, escalation/timeline routes, and GET /audit/verify. |

## Scalability, reliability, and audit proof

- **Nginx least_conn** balances traffic across **three FastAPI replicas** with passive upstream failover, keep-alives, and bounded request/AI rate zones.
- A circuit breaker and deterministic fallback preserve grievance persistence during LLM timeouts, rate limits, network errors, or malformed JSON.
- Bounded concurrency and bounded in-memory state protect the service under sustained load.
- Atomic idempotency handling makes duplicate submissions converge safely; serialized SHA-256 audit chaining preserves ledger integrity.
- Verified evidence: **37/37 backend pytest tests passing**; **222 live cross-check requests with 0 unhandled 500s**; **15 simultaneous duplicate POSTs converging to 1 ticket**; and a **10,000-request scalability verifier completed with 0 unhandled 500s**.

## HackFusion 4.0 submission map

- [01_Source_Code/](APEX_PROTOCOL/01_Source_Code/) — working Frontend, Backend, Database assets, Docker/Nginx files, load tests, and policy bundles.
- [02_Documentation/](APEX_PROTOCOL/02_Documentation/) — project overview, architecture diagram, and verified implementation documentation.
- [03_Demo/Screenshots/](APEX_PROTOCOL/03_Demo/Screenshots/) — captured citizen and officer demo screenshots, plus the screenshot checklist.
- [04_Test_Cases/](APEX_PROTOCOL/04_Test_Cases/) — test-case PDF and sample payloads, policy bundles, and stress-audit scripts.
- [05_Presentation/](APEX_PROTOCOL/05_Presentation/) — executive project presentation.
- [06_Setup_Instructions/](APEX_PROTOCOL/06_Setup_Instructions/) — installation guide, requirements, and environment configuration.

### Architecture at a glance

![NivaranAI architecture](APEX_PROTOCOL/02_Documentation/Architecture_Diagram.png)

## Quick start

From the repository root, run the backend and frontend in separate terminals:

    cd APEX_PROTOCOL/01_Source_Code/Backend
    py -3.12 -m venv .venv
    .\.venv\Scripts\Activate.ps1
    pip install -r requirements.txt
    Copy-Item .env.example .env
    python scripts/ingest_csv.py
    uvicorn app.main:app --reload --port 8000

    cd APEX_PROTOCOL/01_Source_Code/Frontend
    npm install
    npm run dev -- --host 127.0.0.1 --port 5173

The API runs at http://127.0.0.1:8000 and Vite at http://127.0.0.1:5173. See the full [Installation Guide](APEX_PROTOCOL/06_Setup_Instructions/Installation_Guide.md) for Docker and Nginx load-balanced execution, verification commands, and shutdown steps.

## External credentials and safe fallback

- **Supabase:** SUPABASE_URL and SUPABASE_SERVICE_KEY, and/or DATABASE_URL, enable the primary PostgreSQL store.
- **LLM:** GEMINI_API_KEY or LLM_API_KEY enables model triage; failures fall back to deterministic rule-based triage with requires_human_review=True.
- **Langfuse Cloud:** LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY enable tracing; missing credentials or connectivity uses a no-op tracer.
- **Redis:** REDIS_URL enables Redis-backed state; missing or unreachable Redis fails open to bounded in-memory cache and rate state.

All listed integrations are optional for local evaluation. On a fresh machine, NivaranAI falls back to local SQLite, bounded in-memory state, a no-op tracer, and rule-based human-review triage instead of aborting startup. See [Environment Configuration](APEX_PROTOCOL/06_Setup_Instructions/Environment_Configuration.md) for safe placeholders and the complete variable table.

