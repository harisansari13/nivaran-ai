-- ============================================================================
-- NivaranAI (HackFusion 4.0) - Phase 2 Premature-Closure Checker, Copilot Draft,
-- Proof Photo, Multi-Level SLA Escalation & Dept RBAC Migration
-- Idempotent migration: safe to run in Supabase SQL Editor.
-- ============================================================================

ALTER TABLE IF EXISTS grievances
    ADD COLUMN IF NOT EXISTS proof_photo_url TEXT,
    ADD COLUMN IF NOT EXISTS closure_warning TEXT,
    ADD COLUMN IF NOT EXISTS ai_draft_used BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS escalation_level INTEGER DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_grievances_escalation_level
    ON grievances (escalation_level);
