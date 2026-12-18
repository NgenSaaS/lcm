DROP TABLE IF EXISTS user_notifications;
DROP TABLE IF EXISTS auto_approval_runs;
DROP TABLE IF EXISTS auto_approval_policies;
DROP TABLE IF EXISTS enquiry_activities;
DROP TABLE IF EXISTS enquiry_draft_events;
DROP INDEX IF EXISTS ix_enquiry_drafts_inbox;
DROP INDEX IF EXISTS uq_enquiry_drafts_source_ref;
ALTER TABLE enquiry_drafts DROP CONSTRAINT IF EXISTS ck_enquiry_draft_status;
UPDATE enquiry_drafts SET status = CASE status
        WHEN 'PENDING_REVIEW' THEN 'pending'
        WHEN 'NEEDS_CLARIFICATION' THEN 'pending'
        WHEN 'APPROVED' THEN 'accepted'
        WHEN 'AUTO_APPROVED' THEN 'accepted'
        ELSE 'rejected' END;
ALTER TABLE enquiry_drafts ALTER COLUMN status SET DEFAULT 'pending';
ALTER TABLE enquiry_drafts
    DROP COLUMN IF EXISTS sales_user_id, DROP COLUMN IF EXISTS branch_id, DROP COLUMN IF EXISTS client_id,
    DROP COLUMN IF EXISTS contact_identifier_id, DROP COLUMN IF EXISTS channel, DROP COLUMN IF EXISTS source_ref,
    DROP COLUMN IF EXISTS conversation_key, DROP COLUMN IF EXISTS classification, DROP COLUMN IF EXISTS confidence,
    DROP COLUMN IF EXISTS field_confidence, DROP COLUMN IF EXISTS missing_fields, DROP COLUMN IF EXISTS extracted_json,
    DROP COLUMN IF EXISTS duplicate_of_draft_id, DROP COLUMN IF EXISTS linked_enquiry_id, DROP COLUMN IF EXISTS reviewed_at,
    DROP COLUMN IF EXISTS approved_at, DROP COLUMN IF EXISTS approval_mode, DROP COLUMN IF EXISTS manual_touch,
    DROP COLUMN IF EXISTS version, DROP COLUMN IF EXISTS updated_at;
DROP TABLE IF EXISTS client_contact_identifiers;
DROP TABLE IF EXISTS sales_channel_events;
DROP TABLE IF EXISTS sales_channels;
ALTER TABLE users DROP COLUMN IF EXISTS branch_id;
DROP TABLE IF EXISTS branches;
