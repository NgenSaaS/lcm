DROP POLICY IF EXISTS doc_extract_files_tenant_isolation ON doc_extract_files;
DROP TABLE IF EXISTS doc_extract_files;

ALTER TABLE doc_extract_jobs
    DROP COLUMN IF EXISTS reviewed_by_user_id,
    DROP COLUMN IF EXISTS enquiry_id,
    DROP COLUMN IF EXISTS progress_percent,
    DROP COLUMN IF EXISTS file_count,
    DROP COLUMN IF EXISTS storage_dir;
