-- ============================================================================
-- NivaranAI (HackFusion 4.0) - Initial Supabase / PostgreSQL + pgvector Schema
-- Idempotent migration: safe to copy-paste and re-run in Supabase SQL Editor.
-- ============================================================================

-- 1. Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Official / Sample Department Directory
CREATE TABLE IF NOT EXISTS department_directory (
    department_id TEXT PRIMARY KEY,
    department_name TEXT NOT NULL,
    service_scope TEXT,
    jurisdiction_type TEXT,
    jurisdiction_mapping TEXT,
    contact_email_demo TEXT,
    contact_channel TEXT,
    mock_webhook_id TEXT
);

-- 3. Deterministic Category Policy Master (Source of Truth)
CREATE TABLE IF NOT EXISTS grievance_category_master (
    category_id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    subcategory TEXT,
    responsible_department_id TEXT REFERENCES department_directory(department_id),
    default_assignee TEXT,
    sla_days INTEGER NOT NULL,
    sensitive BOOLEAN NOT NULL DEFAULT FALSE,
    identity_hiding BOOLEAN NOT NULL DEFAULT FALSE,
    default_priority TEXT DEFAULT 'Medium',
    auto_resolution_allowed BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_category_master_dept
    ON grievance_category_master (responsible_department_id);

-- 4. Synthetic Historical Grievances (RAG & SLA Baseline)
CREATE TABLE IF NOT EXISTS mock_grievance_history (
    grievance_id TEXT PRIMARY KEY,
    complaint_text TEXT NOT NULL,
    category_id TEXT REFERENCES grievance_category_master(category_id),
    category TEXT,
    subcategory TEXT,
    department_id TEXT REFERENCES department_directory(department_id),
    broad_location_taluka TEXT,
    broad_location_locality TEXT,
    submission_date TIMESTAMPTZ,
    resolution_date TIMESTAMPTZ,
    status TEXT,
    resolution_text TEXT,
    citizen_feedback TEXT,
    priority TEXT,
    sla_days INTEGER,
    sensitive BOOLEAN DEFAULT FALSE,
    identity_hiding BOOLEAN DEFAULT FALSE,
    resolution_actor TEXT,
    ai_auto_closed BOOLEAN DEFAULT FALSE,
    embedding vector(768)
);

CREATE INDEX IF NOT EXISTS idx_mock_history_category
    ON mock_grievance_history (category_id);
CREATE INDEX IF NOT EXISTS idx_mock_history_taluka
    ON mock_grievance_history (broad_location_taluka);
CREATE INDEX IF NOT EXISTS idx_mock_history_embedding_hnsw
    ON mock_grievance_history USING hnsw (embedding vector_cosine_ops);

-- 5. Geo-Temporal Incident Clusters (Human-Confirmed Grouping, No Silent Merge)
CREATE TABLE IF NOT EXISTS incident_clusters (
    incident_id TEXT PRIMARY KEY,
    root_summary TEXT NOT NULL,
    category_id TEXT REFERENCES grievance_category_master(category_id),
    broad_location_taluka TEXT,
    status TEXT DEFAULT 'SUGGESTED',
    ticket_count INTEGER DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_incident_clusters_cat_taluka
    ON incident_clusters (category_id, broad_location_taluka);

-- 6. Live Citizen Grievances
CREATE TABLE IF NOT EXISTS grievances (
    grievance_id TEXT PRIMARY KEY,
    complaint_text TEXT NOT NULL,
    original_language TEXT DEFAULT 'en',
    ai_summary TEXT,
    sentiment TEXT,
    category_id TEXT REFERENCES grievance_category_master(category_id),
    department_id TEXT REFERENCES department_directory(department_id),
    assigned_officer TEXT,
    broad_location_taluka TEXT,
    broad_location_locality TEXT,
    urgency TEXT DEFAULT 'Medium',
    priority_score NUMERIC(4,2),
    status TEXT DEFAULT 'OPEN',
    sensitive BOOLEAN DEFAULT FALSE,
    identity_hiding BOOLEAN DEFAULT FALSE,
    ai_confidence NUMERIC(4,3),
    policy_gate_reason TEXT,
    retrieved_case_ids JSONB DEFAULT '[]'::jsonb,
    incident_id TEXT REFERENCES incident_clusters(incident_id),
    sla_days INTEGER,
    due_date TIMESTAMPTZ,
    sla_breach_risk BOOLEAN DEFAULT FALSE,
    sla_alert_reason TEXT,
    langfuse_trace_url TEXT,
    resolution_text TEXT,
    embedding vector(768),
    submission_date TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_grievances_category
    ON grievances (category_id);
CREATE INDEX IF NOT EXISTS idx_grievances_department
    ON grievances (department_id);
CREATE INDEX IF NOT EXISTS idx_grievances_status
    ON grievances (status);
CREATE INDEX IF NOT EXISTS idx_grievances_taluka
    ON grievances (broad_location_taluka);
CREATE INDEX IF NOT EXISTS idx_grievances_incident
    ON grievances (incident_id);
CREATE INDEX IF NOT EXISTS idx_grievances_embedding_hnsw
    ON grievances USING hnsw (embedding vector_cosine_ops);

-- 7. Mock Department Work-Orders & Simulated Webhooks
CREATE TABLE IF NOT EXISTS work_orders (
    work_order_id TEXT PRIMARY KEY,
    grievance_id TEXT REFERENCES grievances(grievance_id),
    department_id TEXT REFERENCES department_directory(department_id),
    mock_webhook_id TEXT,
    action_type TEXT,
    payload JSONB,
    status TEXT DEFAULT 'DISPATCHED',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_work_orders_grievance
    ON work_orders (grievance_id);
CREATE INDEX IF NOT EXISTS idx_work_orders_department
    ON work_orders (department_id);

-- 8. Immutable AI & Human Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
    log_id SERIAL PRIMARY KEY,
    grievance_id TEXT,
    actor TEXT NOT NULL,
    model_or_agent TEXT,
    confidence NUMERIC(4,3),
    tool_or_action TEXT NOT NULL,
    policy_rule_applied TEXT,
    reasoning TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_grievance
    ON audit_logs (grievance_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor
    ON audit_logs (actor);

-- 9. Structured 5-Agent Trace Cache (mirrors Langfuse trace spans)
CREATE TABLE IF NOT EXISTS public.agent_traces (
    id SERIAL PRIMARY KEY,
    trace_id TEXT UNIQUE NOT NULL,
    grievance_id TEXT NOT NULL,
    langfuse_trace_url TEXT,
    spans JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_traces_grievance
    ON public.agent_traces (grievance_id);

-- 10. Automatic updated_at Trigger for Live Grievances
CREATE OR REPLACE FUNCTION set_grievances_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_grievances_updated_at ON grievances;
CREATE TRIGGER trg_grievances_updated_at
    BEFORE UPDATE ON grievances
    FOR EACH ROW
    EXECUTE FUNCTION set_grievances_updated_at();

-- 11. Semantic RAG RPC Function for Supabase / PostgREST
CREATE OR REPLACE FUNCTION match_historical_grievances(
    query_embedding vector(768),
    match_count int DEFAULT 5
)
RETURNS TABLE (
    grievance_id TEXT,
    complaint_text TEXT,
    category TEXT,
    subcategory TEXT,
    broad_location_taluka TEXT,
    status TEXT,
    resolution_text TEXT,
    resolution_actor TEXT,
    similarity DOUBLE PRECISION
)
LANGUAGE sql
STABLE
AS $$
    SELECT
        m.grievance_id,
        m.complaint_text,
        m.category,
        m.subcategory,
        m.broad_location_taluka,
        m.status,
        m.resolution_text,
        m.resolution_actor,
        (1 - (m.embedding <=> query_embedding))::DOUBLE PRECISION AS similarity
    FROM mock_grievance_history AS m
    WHERE m.embedding IS NOT NULL
    ORDER BY m.embedding <=> query_embedding
    LIMIT match_count;
$$;

-- 12. Explicit Supabase Role Grants (ensures PostgREST service_role access)
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.agent_traces TO service_role;
GRANT ALL PRIVILEGES ON SEQUENCE public.agent_traces_id_seq TO service_role;
GRANT EXECUTE ON FUNCTION match_historical_grievances(vector(768), int) TO anon, authenticated, service_role;

