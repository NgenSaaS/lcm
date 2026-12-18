-- Every workspace's first admin is its super admin, and the platform owner can have a
-- workspace of their own (the "platform workspace", every module always on).
--
-- 1. Platform workspace marker: at most one tenant carries it.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS is_platform_workspace BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS uq_tenants_platform_workspace
    ON tenants ((true)) WHERE is_platform_workspace;

-- 2. Backfill: a workspace with admins but no super admin gets its earliest admin promoted.
--    New workspaces already create their first admin as super admin (provision.rs).
UPDATE users u
   SET is_super_user = true
  FROM (
        SELECT DISTINCT ON (tenant_id) id
          FROM users
         WHERE tenant_id IS NOT NULL AND role = 'admin'
           AND tenant_id NOT IN (
                 SELECT tenant_id FROM users
                  WHERE tenant_id IS NOT NULL AND role = 'admin' AND COALESCE(is_super_user, false)
               )
         ORDER BY tenant_id, created_at ASC NULLS LAST, id ASC
       ) first_admin
 WHERE u.id = first_admin.id;
