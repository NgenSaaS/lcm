ALTER TABLE accounting_sync_outbox DROP COLUMN IF EXISTS leased_by;
ALTER TABLE accounting_sync_outbox DROP COLUMN IF EXISTS leased_until;
DROP TABLE IF EXISTS accounting_tally_companies;
DROP TABLE IF EXISTS accounting_agent_pairing_codes;
DROP TABLE IF EXISTS accounting_agents;
