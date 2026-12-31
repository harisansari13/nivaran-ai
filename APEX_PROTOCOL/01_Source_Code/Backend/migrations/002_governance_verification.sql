-- ============================================================================
-- NivaranAI (HackFusion 4.0) - Phase 1 Governance, Hash-Chained Audit &
-- Two-Key Substantive Outcome Verification Migration
-- Idempotent migration: safe to run in Supabase SQL Editor.
-- ============================================================================

-- 1. SHA-256 Hash-Chained Tamper-Evident Audit Columns
ALTER TABLE IF EXISTS audit_logs
    ADD COLUMN IF NOT EXISTS prev_hash TEXT,
    ADD COLUMN IF NOT EXISTS payload_hash TEXT,
    ADD COLUMN IF NOT EXISTS entry_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_audit_logs_entry_hash
    ON audit_logs (entry_hash);

-- 2. Language-Wise AI-vs-Human Override Telemetry & Two-Key Resolution Columns
ALTER TABLE IF EXISTS grievances
    ADD COLUMN IF NOT EXISTS ai_predicted_category TEXT,
    ADD COLUMN IF NOT EXISTS ai_predicted_department TEXT,
    ADD COLUMN IF NOT EXISTS ai_predicted_priority TEXT,
    ADD COLUMN IF NOT EXISTS detected_language TEXT,
    ADD COLUMN IF NOT EXISTS human_overridden BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS override_fields JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS override_source TEXT,
    ADD COLUMN IF NOT EXISTS corrective_action_note TEXT,
    ADD COLUMN IF NOT EXISTS work_order_ref TEXT,
    ADD COLUMN IF NOT EXISTS resolved_by TEXT,
    ADD COLUMN IF NOT EXISTS citizen_verified BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS citizen_feedback TEXT,
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_grievances_citizen_verified
    ON grievances (citizen_verified);
CREATE INDEX IF NOT EXISTS idx_grievances_detected_language
    ON grievances (detected_language);
