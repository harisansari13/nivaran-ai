# NivaranAI System Architecture

## 1. End-to-End Request & Async Ingestion Flow

```mermaid
flowchart TD
    Stage1["Stage 1: POST /api/grievances/draft"] -->|"Sync Preview (text/audio <= 10MB)"| Gate["Citizen Confirmation Gate UI"]
    Gate -->|"Stage 2: POST /api/grievances + Idempotency-Key"| Validate["Pydantic Sanitization + Cached Category Check"]
    Validate -->|"Reserve key (Redis SET NX / idempotency_keys)"| Persist["Insert grievances row (status=QUEUED)"]
    Persist -->|"RPUSH nivaran:queue:grievances / asyncio.Queue"| Return202["Return HTTP 202 Accepted (ticket_id, poll_url)"]
    Return202 -->|"Frontend polls every 2s"| StatusEP["GET /api/grievances/{id}/status"]
    Worker["Worker (python -m app.worker, Semaphore=WORKER_CONCURRENCY)"] -->|"BLPOP"| Graph["5-Agent LangGraph State Machine"]
    Graph -->|"Upsert, Work-Orders, Audit, Trace"| FinalDB["Postgres / Supabase + Langfuse"]
```

## 2. 5-Agent LangGraph Pipeline (`backend/app/agents/graph.py`)

Every queued ticket executes these five deterministic-plus-LLM nodes sequentially inside `run_grievance_pipeline`:

1. **`intake_node` (`backend/app/agents/intake.py`):**
   - Calls `gemini-2.5-flash` (or `multilingual-deterministic-fallback` when `GEMINI_API_KEY` is absent or `LLM_BENCHMARK_MODE=mock`).
   - Detects `mr` / `hi` / `en`, extracts `ai_summary` (PII-masked via `mask_pii`), `sentiment`, `suggested_category_id`, `broad_location_taluka`, `broad_location_locality`, `urgency`, `missing_details`, and `confidence`, respecting citizen-confirmed overrides from Stage 1.
2. **`rag_cluster_node` (`backend/app/agents/rag_cluster.py`):**
   - Embeds complaint text into a 768-dim normalized vector (`embed_text` -> Gemini embeddings or deterministic trigram+word hash).
   - Queries Supabase RPC `match_historical_grievances` (or SQLAlchemy cosine scan fallback) for top-5 supporting historical precedents (`retrieved_case_ids`).
   - Checks active tickets in the same `category_id` and `broad_location_taluka` within `CLUSTER_WINDOW_DAYS=7` with cosine similarity `>= 0.82`: links to existing `incident_clusters` (`SUGGESTED`) and increments `ticket_count`, or creates a new cluster—**never silently merging or dropping any `grievance_id`**.
3. **`policy_gate_node` (`backend/app/agents/policy_gate.py`):**
   - Loads authoritative policy rules from `grievance_category_master` (`sla_days`, `sensitive`, `identity_hiding`, `default_priority`, `auto_resolution_allowed`, `responsible_department_id`, `default_assignee`).
   - Computes holistic `priority_score` (`1.0–10.0`).
   - Enforces hard-coded Python guardrail: if `sensitive == True`, `auto_resolution_allowed == False`, or `ai_confidence < 0.85`, forces `status = "HUMAN_REVIEW"` (sensitive cases are never auto-closed).
4. **`sla_predictor_node` (`backend/app/agents/sla_predictor.py`):**
   - Evaluates historical resolution duration in `mock_grievance_history` and active recurrence in the same category/taluka.
   - If predicted days > `sla_days`, deadline already exceeded, or chronic recurrence detected: sets `sla_breach_risk = True`, builds `sla_alert_reason`, and escalates `AUTO_RESOLVED` -> `HUMAN_REVIEW`.
5. **`action_node` (`backend/app/agents/action_agent.py`):**
   - Ensures parent ticket exists (`PROCESSING`), creates primary mock work-order (`AUTO_DISPATCH` / `HUMAN_REVIEW_DISPATCH`) plus `ESCALATION` work-order when `sla_breach_risk == True`, writes `AI_SYSTEM` row in `audit_logs`, flushes `TraceRecorder` spans to Langfuse + `agent_traces`, and **lastly** flips `grievances.status` to its terminal status (`upsert_grievance`) so `/status` polling sees complete data atomically.

## 3. Ticket Lifecycle States

| Stored DB `status` | Public `lifecycle_state` | Terminal? | Meaning |
|---|---|---|---|
| `RECEIVED` / `QUEUED` | `QUEUED` | No | Persisted on `202 Accepted`; awaiting worker pickup |
| `PROCESSING` | `PROCESSING` | No | Worker acquired semaphore and is running LangGraph |
| `FAILED_RETRYING` | `FAILED_RETRYING` | No | Transient failure; scheduled for exponential backoff retry |
| `HUMAN_REVIEW` | `REVIEW_REQUIRED` | Yes | Assigned to department queue for human officer review |
| `IN_PROGRESS` | `ASSIGNED` | Yes | Officer assigned or dispatched manual work-order |
| `AUTO_RESOLVED` | `AUTO_RESOLVED` | Yes | Non-sensitive eligible case auto-resolved with SOP |
| `RESOLVED` | `RESOLVED` | Yes | Closed by verified human officer |
| `DISPUTED_REOPENED` | `REVIEW_REQUIRED` | Yes | Reopened by citizen dispute with `ESCALATION` work-order |
| `DEAD_LETTER` | `DEAD_LETTER` | Yes | Exhausted `WORKER_MAX_RETRIES`; stored in `dead_letter_jobs` for replay |

## 4. Idempotency, Retries & Dead-Letter Queue (`backend/app/worker.py`)

- **Queue Backend:** Uses `redis.asyncio` Lists (`RPUSH` / `BLPOP` on `nivaran:queue:grievances`), failing open or falling back to a bounded in-process `asyncio.Queue(maxsize=QUEUE_MAXSIZE)` when `REDIS_URL` is empty.
- **Idempotency:** Optional `Idempotency-Key` header (or `idempotency_key` field) reserves keys via Redis `SET NX EX 86400` and `idempotency_keys` DB table. Retries with the same key replay the original `ticket_id` (`idempotent_replay: true`); distinct submissions without a reused key always receive unique `GRV-2026-...` IDs.
- **Concurrency & Retries:** `asyncio.Semaphore(WORKER_CONCURRENCY)` caps parallel LangGraph runs (`default=10`). Transient failures retry up to `WORKER_MAX_RETRIES=3` using `WORKER_RETRY_BASE_SECONDS * 2^(attempt-1)`.
- **Zero Silent Drops (DLQ):** Exhausted jobs update `grievances.status = "DEAD_LETTER"`, insert into `dead_letter_jobs` + Redis `nivaran:dlq:grievances`, and write an `AI_SYSTEM` audit log (`ZERO_SILENT_DROP_DLQ`). Officers replay failed tickets via `POST /api/dead-letter-jobs/{dlq_id}/replay`.

## 5. Cache TTL & Invalidation Map (`backend/app/cache.py`)

| Cache Key | Endpoint(s) | TTL | Invalidated By |
|---|---|---|---|
| `nivaran:meta:categories` | `GET /api/categories` | `REDIS_CACHE_TTL_METADATA` (`300s`) | `POST /api/datasets/upload` |
| `nivaran:meta:departments` | `GET /api/departments` | `REDIS_CACHE_TTL_METADATA` (`300s`) | `POST /api/datasets/upload` |
| `nivaran:meta:categories_map` | `POST /api/grievances` category validation | `REDIS_CACHE_TTL_METADATA` (`300s`) | `POST /api/datasets/upload` |
| `nivaran:gis:public` | `GET /api/gis/centroids` | `REDIS_CACHE_TTL_GIS` (`30s`) | Any grievance create, worker finish, assign, status, dispute, cluster confirm, work-order, DLQ replay, CSV upload |
| `nivaran:analytics:public` / `nivaran:analytics:officer` | `GET /api/analytics` | `REDIS_CACHE_TTL_KPIS` (`15s`) | Same write invalidations (public & officer keys separated to prevent SLA detail leakage) |

Reads fail open if Redis is unreachable so temporary cache outages never break citizen or officer portals.

## 6. Modular Extension Guide

- **Add Categories, SLAs, or Sensitivity Rules:** Update `grievance_category_master.csv` and upload via `ADMIN` `POST /api/datasets/upload` (or `python scripts/ingest_csv.py`). `policy_gate_node` enforces new rows dynamically without code changes.
- **Swap Simulated Webhooks for Real Department Integrations:** Replace or extend `dispatch_work_order()` in [action_agent.py](./backend/app/agents/action_agent.py) using signed outbound `httpx` requests keyed by `department_directory.mock_webhook_id`.
- **Add New Intake Channels (WhatsApp / IVR):** Post extracted text/audio from the channel adapter directly to `POST /api/grievances/draft` or `POST /api/grievances` with a channel-scoped `Idempotency-Key`.
- **Adjust Guardrail Thresholds:** Tune `CONFIDENCE_REVIEW_THRESHOLD`, `CLUSTER_SIMILARITY_THRESHOLD`, or `CLUSTER_WINDOW_DAYS` in [config.py](./backend/app/config.py) via environment variables.
