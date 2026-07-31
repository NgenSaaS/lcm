# Terraform (AWS) — Logistics CRM Rust stack

Modules under `modules/`:

- `vpc` — public/private subnets
- `rds` — Postgres 16 (same logical DB; restore from existing)
- `redis` — ElastiCache for JWT denylist / cache / rate limits
- `msk` — Kafka for workers
- `alb` — path rule `/api/portal/*` → portal target group
- `ecs` — Fargate `crm-api` (+ extend for portal/workers)

## Dev apply

```bash
cd infra/terraform/envs/dev
terraform init
terraform plan
# terraform apply  # requires AWS credentials
```

PgBouncer: deploy as ECS service in front of RDS; set app `DATABASE_URL` to bouncer and `DATABASE_DIRECT_URL` to RDS for migrations.
