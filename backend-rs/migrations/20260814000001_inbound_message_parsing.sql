-- Inbound Message Parsing Engine: multi-channel webhooks + tenant routing + idempotency.

ALTER TABLE inbound_messages
    ADD COLUMN IF NOT EXISTS channel VARCHAR(32) NOT NULL DEFAULT 'email',
    ADD COLUMN IF NOT EXISTS provider VARCHAR(32),
    ADD COLUMN IF NOT EXISTS provider_message_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS sender_identifier VARCHAR(255),
    ADD COLUMN IF NOT EXISTS sender_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS routing_key VARCHAR(255),
    ADD COLUMN IF NOT EXISTS raw_payload JSONB,
    ADD COLUMN IF NOT EXISTS parsed_json JSONB,
    ADD COLUMN IF NOT EXISTS error_message TEXT;

-- Backfill sender_identifier from legacy from_email when present.
UPDATE inbound_messages
SET sender_identifier = from_email
WHERE sender_identifier IS NULL AND from_email IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inbound_provider_message
    ON inbound_messages (tenant_id, provider, provider_message_id)
    WHERE provider_message_id IS NOT NULL AND provider IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_inbound_messages_channel
    ON inbound_messages (tenant_id, channel, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_inbound_messages_parse_status
    ON inbound_messages (parse_status, created_at)
    WHERE parse_status IN ('received', 'queued', 'parsing');

-- Map inbound routing numbers / addresses / subdomains → tenant.
CREATE TABLE IF NOT EXISTS tenant_inbound_routes (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    channel VARCHAR(32) NOT NULL DEFAULT 'any',
    routing_key VARCHAR(255) NOT NULL,
    label VARCHAR(255),
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_inbound_route UNIQUE (channel, routing_key)
);

CREATE INDEX IF NOT EXISTS ix_tenant_inbound_routes_tenant
    ON tenant_inbound_routes (tenant_id);

ALTER TABLE tenant_inbound_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_inbound_routes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_inbound_routes_tenant_isolation ON tenant_inbound_routes;
CREATE POLICY tenant_inbound_routes_tenant_isolation ON tenant_inbound_routes
    USING (
        current_setting('app.current_tenant_id', true) IS NULL
        OR current_setting('app.current_tenant_id', true) = ''
        OR tenant_id = current_setting('app.current_tenant_id', true)
    )
    WITH CHECK (
        current_setting('app.current_tenant_id', true) IS NULL
        OR current_setting('app.current_tenant_id', true) = ''
        OR tenant_id = current_setting('app.current_tenant_id', true)
    );

COMMENT ON TABLE tenant_inbound_routes IS
    'Maps Exotel DID / WhatsApp numbers / Brevo inbound addresses / subdomain keys to tenants';
COMMENT ON COLUMN inbound_messages.provider_message_id IS
    'Provider Message-Id used for idempotent webhook ingestion';
COMMENT ON COLUMN inbound_messages.parsed_json IS
    'Structured enquiry fields from regex + LLM extraction pipeline';
