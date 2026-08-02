-- Demo request RFP/proposal attachment path (extends audit_requests).
ALTER TABLE audit_requests ADD COLUMN IF NOT EXISTS proposal_file_path TEXT;
ALTER TABLE audit_requests ADD COLUMN IF NOT EXISTS proposal_file_name TEXT;
