-- Schema-only private recovery archive. The approved production-only reconciliation is not replayed in development.
CREATE TABLE IF NOT EXISTS pms10_private.project_reconciliation_archive (
    project_id uuid PRIMARY KEY,
    project_code text NOT NULL,
    archived_at timestamptz NOT NULL DEFAULT now(),
    reason text NOT NULL,
    source_file text NOT NULL,
    source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
    original_row jsonb NOT NULL
);
ALTER TABLE pms10_private.project_reconciliation_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE pms10_private.project_reconciliation_archive FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE pms10_private.project_reconciliation_archive IS 'Restricted recovery copies of explicitly approved, obsolete official registry records; not exposed to dashboard users.';
