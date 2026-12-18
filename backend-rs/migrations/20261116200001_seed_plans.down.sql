-- Remove the seeded plans only when no subscription uses them.
DELETE FROM plans p
WHERE p.code IN ('starter', 'growth', 'business')
  AND NOT EXISTS (SELECT 1 FROM tenant_subscriptions s WHERE s.plan_code = p.code);
