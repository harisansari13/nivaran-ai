-- High-traffic lookup indexes. Safe to run repeatedly on PostgreSQL.
CREATE INDEX IF NOT EXISTS idx_grievances_grievance_id ON grievances(grievance_id);
CREATE INDEX IF NOT EXISTS idx_grievances_status_created_at ON grievances(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_grievances_taluka ON grievances(broad_location_taluka);
CREATE INDEX IF NOT EXISTS idx_grievances_category ON grievances(category_id);
CREATE INDEX IF NOT EXISTS idx_work_orders_grievance_id ON work_orders(grievance_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_grievance_created_at ON audit_logs(grievance_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_key ON idempotency_keys(idempotency_key);
