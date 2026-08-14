DROP POLICY IF EXISTS tenant_inbound_routes_tenant_isolation ON tenant_inbound_routes;
DROP TABLE IF EXISTS tenant_inbound_routes;

DROP INDEX IF EXISTS ix_inbound_messages_parse_status;
DROP INDEX IF EXISTS ix_inbound_messages_channel;
DROP INDEX IF EXISTS uq_inbound_provider_message;

ALTER TABLE inbound_messages
    DROP COLUMN IF EXISTS error_message,
    DROP COLUMN IF EXISTS parsed_json,
    DROP COLUMN IF EXISTS raw_payload,
    DROP COLUMN IF EXISTS routing_key,
    DROP COLUMN IF EXISTS sender_name,
    DROP COLUMN IF EXISTS sender_identifier,
    DROP COLUMN IF EXISTS provider_message_id,
    DROP COLUMN IF EXISTS provider,
    DROP COLUMN IF EXISTS channel;
