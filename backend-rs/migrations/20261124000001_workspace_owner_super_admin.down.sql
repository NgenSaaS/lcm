-- The super-admin backfill is not reversed: it cannot be told apart from later grants.
DROP INDEX IF EXISTS uq_tenants_platform_workspace;
ALTER TABLE tenants DROP COLUMN IF EXISTS is_platform_workspace;
