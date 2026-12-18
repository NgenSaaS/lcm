//! ADR-0002 regression tests: Postgres RLS must isolate tenants even if application SQL forgets
//! a `tenant_id` filter. Requires `DATABASE_URL` with migrations applied; with
//! `LCM_REQUIRE_DB_TESTS=1` a missing database fails instead of skipping.

use lcm_db::begin_tenant_tx;
use sqlx::PgPool;
use uuid::Uuid;

async fn pool() -> Option<PgPool> {
    let required = std::env::var("LCM_REQUIRE_DB_TESTS").ok().as_deref() == Some("1");
    let Some(url) = std::env::var("DATABASE_URL").ok().filter(|s| !s.is_empty()) else {
        assert!(!required, "LCM_REQUIRE_DB_TESTS=1 but DATABASE_URL unset");
        return None;
    };
    match PgPool::connect(&url).await {
        Ok(p) => Some(p),
        Err(e) => {
            assert!(!required, "Postgres unreachable: {e}");
            None
        }
    }
}

struct Fixture {
    tenant_a: String,
    tenant_b: String,
    client_a: String,
    client_b: String,
}

async fn seed(pool: &PgPool) -> Fixture {
    let tag = &Uuid::new_v4().simple().to_string()[..12];
    let f = Fixture {
        tenant_a: format!("t_rlsa_{tag}"),
        tenant_b: format!("t_rlsb_{tag}"),
        client_a: format!("c_rlsa_{tag}"),
        client_b: format!("c_rlsb_{tag}"),
    };
    for (t, c) in [(&f.tenant_a, &f.client_a), (&f.tenant_b, &f.client_b)] {
        sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$1,$1,NOW())")
            .bind(t)
            .execute(pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO clients (id, tenant_id, client_name, company_name, email, phone, status, created_at) VALUES ($1,$2,'RLS','RLS','rls@test.example','+10000000000','Active',NOW())",
        )
        .bind(c)
        .bind(t)
        .execute(pool)
        .await
        .unwrap();
    }
    f
}

#[tokio::test]
async fn unfiltered_queries_only_see_the_transaction_tenant() {
    let Some(pool) = pool().await else { return };
    let f = seed(&pool).await;
    let mut tx = begin_tenant_tx(&pool, &f.tenant_a).await.unwrap();

    // Deliberately no tenant filter: RLS alone must hide tenant B.
    let ids: Vec<String> = sqlx::query_scalar("SELECT id FROM clients WHERE id = ANY($1)")
        .bind(vec![f.client_a.clone(), f.client_b.clone()])
        .fetch_all(&mut *tx)
        .await
        .unwrap();
    assert_eq!(ids, vec![f.client_a.clone()]);

    // Views are security_invoker, so the same holds through them.
    let via_view: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM v_clients WHERE id = ANY($1)")
        .bind(vec![f.client_a.clone(), f.client_b.clone()])
        .fetch_one(&mut *tx)
        .await
        .unwrap();
    assert_eq!(via_view, 1);

    // Updates/deletes cannot reach the other tenant either.
    let n = sqlx::query("UPDATE clients SET client_name = 'pwned' WHERE id = $1")
        .bind(&f.client_b)
        .execute(&mut *tx)
        .await
        .unwrap()
        .rows_affected();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn writes_into_another_tenant_are_rejected() {
    let Some(pool) = pool().await else { return };
    let f = seed(&pool).await;
    let mut tx = begin_tenant_tx(&pool, &f.tenant_a).await.unwrap();
    let res = sqlx::query(
        "INSERT INTO clients (id, tenant_id, client_name, company_name, email, phone, status, created_at) VALUES ($1,$2,'x','x','x@test.example','+1','Active',NOW())",
    )
    .bind(format!("c_evil_{}", Uuid::new_v4().simple()))
    .bind(&f.tenant_b)
    .execute(&mut *tx)
    .await;
    assert!(res.is_err(), "WITH CHECK must reject cross-tenant insert");
}

#[tokio::test]
async fn role_without_tenant_guc_sees_nothing() {
    let Some(pool) = pool().await else { return };
    let f = seed(&pool).await;
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("SET LOCAL ROLE lcm_app")
        .execute(&mut *tx)
        .await
        .unwrap();
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM clients WHERE id = ANY($1)")
        .bind(vec![f.client_a, f.client_b])
        .fetch_one(&mut *tx)
        .await
        .unwrap();
    assert_eq!(n, 0, "an unset app.tenant_id must fail closed");
}

#[tokio::test]
async fn settings_do_not_leak_past_the_transaction() {
    let Some(pool) = pool().await else { return };
    let f = seed(&pool).await;
    let mut conn = pool.acquire().await.unwrap();
    {
        let mut tx = sqlx::Acquire::begin(&mut *conn).await.unwrap();
        lcm_db::apply_rls_session(&mut tx, &f.tenant_a)
            .await
            .unwrap();
        tx.commit().await.unwrap();
    }
    // Same physical connection, outside a tenant transaction: role + GUC are reset.
    let (role, guc): (String, Option<String>) = sqlx::query_as(
        "SELECT current_user::text, NULLIF(current_setting('app.tenant_id', true), '')",
    )
    .fetch_one(&mut *conn)
    .await
    .unwrap();
    assert_ne!(role, "lcm_app");
    assert_eq!(guc, None);
}
