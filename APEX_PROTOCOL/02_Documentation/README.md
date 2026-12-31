# NivaranAI — Nanded District Civic Grievance Redressal

NivaranAI is a citizen-first grievance intake and officer-workspace platform for Nanded District. Citizens can submit and track cases in English, Marathi, or Hindi; officers receive policy-aware work orders, SLA signals, escalation controls, and an immutable audit trail.

## Technology and runtime

React + Vite + Tailwind power the frontend. FastAPI hosts a five-node LangGraph workflow: `intake_node → rag_cluster_node → policy_gate_node → sla_predictor_node → action_node`. Supabase PostgreSQL is the primary store, with SQLAlchemy SQLite fallback for a fresh machine. Redis is used when available and falls back to bounded in-memory state. Nginx uses `least_conn` across three FastAPI replicas. Langfuse tracing is optional and becomes a no-op when credentials or connectivity are absent.

## Agent observability and Langfuse

Each grievance trace follows `intake_node -> rag_cluster_node -> policy_gate_node -> sla_predictor_node -> action_node`. The live dashboard is [NivaranAI Langfuse traces](https://cloud.langfuse.com/project/cmx9x7bi900dlad0kpn3gzjnp/traces). If Langfuse keys or network access are missing, tracing is swallowed safely and replaced by a no-op tracer; the citizen request still persists.

## Extension implementation matrix

| Extension | Implementation | Main endpoints | Persisted tables/state | Evaluator demo |
|---|---|---|---|---|
| 01 Policy versioning | `Backend/app/policy_engine.py`, `Backend/app/routes/policy_routes.py` | `GET /api/policy/active`, `GET /api/policy/versions`, `POST /api/policy/apply`, `POST /api/policy/reapply` | `department_directory`, `grievance_category_master`, policy CSV bundles in `Other_Files/HackFusion_Policy_Updates/`, `work_orders` | Open officer policy screen, list V2–V4, apply a validated pack, show idempotent reapply |
| 02 Governance and safety | `Backend/app/security.py`, `Backend/app/injection_guard.py`, `Backend/app/agents/policy_gate.py` | `POST /auth/login`, `GET /auth/me`, grievance status/closure controls | `audit_logs`, `agent_traces`, `grievances` | Log in as officer, submit a sensitive grievance, demonstrate human-review guardrail |
| 03 Task orchestration | `Backend/app/ext3_tasks.py`, `Backend/app/routes/ext3_ext7_routes.py` | `GET/POST /api/grievances/{id}/tasks`, `PATCH /api/tasks/{id}`, `/transfer`, `/closure-check-dag` | `ext3_tasks_store.json`, `work_orders`, `grievances` | Create, transfer, and close a task through the officer panel |
| 04 Field verification | `Backend/app/field_verification.py`, `Backend/app/routes/ext4_media_routes.py` | `POST /api/media/upload`, `GET /api/grievances/{id}/evidence`, `POST /api/grievances/{id}/verify-evidence` | `ext4_media_store.json`, `audit_logs` | Upload valid evidence, reject corrupt/non-image input, inspect verification report |
| 05 Silent-citizen detection | `Backend/app/ext5_silence.py`, `Backend/app/routes/ext5_ext6_routes.py` | `POST /api/citizens/check-silence`, `GET /api/citizens/silence-state` | bounded local event state plus `audit_logs` | Run silence check and show a proactive follow-up recommendation |
| 06 Hotspot analytics | `Backend/app/hotspot_analyzer.py`, analytics routes | `GET /api/analytics/hotspots`, `POST /api/hotspots/{id}/approve-inspection`, `GET /analytics` | `incident_clusters`, `mock_grievance_history`, hotspot state, `audit_logs` | Open analytics, inspect recurring hotspot, approve preventive inspection |
| 07 Escalation and hash-chain audit | `Backend/app/ext7_escalations.py`, `Backend/app/agents/action_agent.py`, operations routes | `/api/clock/*`, `/api/escalations/check`, `/api/grievances/{id}/timeline`, `/reopen-escalate`, `GET /audit/verify` | `grievances`, `audit_logs`, `idempotency_keys`, escalation state | Advance clock, escalate one level, reopen the same ID, verify the SHA-256 ledger |

## Reliability and scale evidence

- Backend regression: **37/37 pytest tests passed**.
- Live judge cross-check: **222 requests**, zero unhandled 500/599 responses; the expected mix included successful reads/creates, validation errors, not-found responses, capacity backpressure, and one oversized-payload rejection.
- Idempotency race: **15 simultaneous identical POSTs converged on one ticket** with no 500 response.
- The 10,000-request verifier also completed with zero 500/599 responses; bounded 429 responses demonstrate intentional rate limiting rather than worker failure.
- Nginx configuration uses `least_conn`, passive upstream failover, keep-alives, and bounded request/AI rate zones.

## External credentials and fallback behavior

Supabase (`SUPABASE_URL`, `SUPABASE_SERVICE_KEY`) and/or `DATABASE_URL` are optional for local evaluation. When unavailable, the service creates/uses a local SQLite database under the Backend runtime directory and seeds the catalog safely. `REDIS_URL` is optional; Redis failures fail open to bounded in-memory cache/rate state. `GEMINI_API_KEY` or `LLM_API_KEY` is optional; timeout, 429, network, and malformed-JSON cases fall back to deterministic rule-based triage with `requires_human_review=True`. `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` are optional; tracing becomes a no-op and the citizen request continues. Startup emits one clear warning per unavailable optional integration, rather than aborting boot.

## Source and setup

- Source: [`../01_Source_Code/`](../01_Source_Code/)
- Setup: [`../06_Setup_Instructions/Installation_Guide.md`](../06_Setup_Instructions/Installation_Guide.md)
- Test data and audit script: [`../04_Test_Cases/Sample_Test_Data/`](../04_Test_Cases/Sample_Test_Data/)
- Screenshot capture list: [`../03_Demo/Screenshots/SCREENSHOT_CHECKLIST.md`](../03_Demo/Screenshots/SCREENSHOT_CHECKLIST.md)
- Architecture and security details: [`ARCHITECTURE.md`](ARCHITECTURE.md), [`SECURITY.md`](SECURITY.md), [`SCALABILITY.md`](SCALABILITY.md)
