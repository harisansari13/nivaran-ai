-- ============================================================================
-- NivaranAI (HackFusion 4.0) - Day 2 Async Queue, Idempotency & DLQ Migration
-- Idempotent migration: safe to run in Supabase SQL Editor.
-- ============================================================================

-- 1. Idempotency Keys (prevents accidental double-click duplicate noise)
CREATE TABLE IF NOT EXISTS public.idempotency_keys (
    idempotency_key TEXT PRIMARY KEY,
    grievance_id TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_grievance
    ON public.idempotency_keys (grievance_id);

-- 2. Dead-Letter Queue (zero silent drops for failed async worker jobs)
CREATE TABLE IF NOT EXISTS public.dead_letter_jobs (
    dlq_id TEXT PRIMARY KEY,
    grievance_id TEXT NOT NULL,
    payload JSONB NOT NULL,
    error_message TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 3,
    status TEXT NOT NULL DEFAULT 'DEAD_LETTER',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    replayed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_dead_letter_jobs_status
    ON public.dead_letter_jobs (status);
CREATE INDEX IF NOT EXISTS idx_dead_letter_jobs_grievance
    ON public.dead_letter_jobs (grievance_id);

-- 3. Explicit Grants for PostgREST service_role
GRANT ALL PRIVILEGES ON TABLE public.idempotency_keys TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.dead_letter_jobs TO service_role;
