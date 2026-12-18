-- Seed the subscription plans referenced by provisioning and billing (codes from
-- crm-api billing.rs env_price and the public pricing page: src/config/marketingPricing.js).
-- No earlier migration created these rows, so sign-up / platform tenant creation failed with a
-- tenant_subscriptions_plan_code_fkey violation on fresh databases. Existing rows are left as-is.
INSERT INTO plans (code, name, seat_limit, features, sort_order) VALUES
    ('starter',  'Starter',    5,   '{}'::jsonb, 10),
    ('growth',   'Growth',     20,  '{}'::jsonb, 20),
    ('business', 'Enterprise', 100, '{}'::jsonb, 30)
ON CONFLICT (code) DO NOTHING;
