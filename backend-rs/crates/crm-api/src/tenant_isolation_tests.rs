//! Multi-tenant isolation + session security regression tests (security findings C2, H4).
//!
//! These run against a real Postgres (`DATABASE_URL`, schema from `lcm-migrate upgrade`).
//! Without a database they skip — unless `LCM_REQUIRE_DB_TESTS=1` (set in CI), in which case a
//! missing database is a hard failure so isolation coverage can never silently disappear.

use crate::middleware_layer::CsrfLayer;
use crate::state::AppState;
use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use axum::Router;
use http_body_util::BodyExt;
use lcm_auth::{create_access_token, create_refresh_token, REFRESH_COOKIE};
use serde_json::Value;
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;

async fn pool_or_skip() -> Option<PgPool> {
    let required = std::env::var("LCM_REQUIRE_DB_TESTS").ok().as_deref() == Some("1");
    let url = match std::env::var("DATABASE_URL").ok().filter(|s| !s.is_empty()) {
        Some(u) => u,
        None if required => panic!("LCM_REQUIRE_DB_TESTS=1 but DATABASE_URL is unset"),
        None => return None,
    };
    let pool = match PgPool::connect(&url).await {
        Ok(p) => p,
        Err(e) if required => panic!("LCM_REQUIRE_DB_TESTS=1 but Postgres unreachable: {e}"),
        Err(_) => return None,
    };
    let ready: bool = sqlx::query_scalar("SELECT to_regclass('public.clients') IS NOT NULL")
        .fetch_one(&pool)
        .await
        .unwrap_or(false);
    if !ready {
        assert!(!required, "schema missing — run lcm-migrate upgrade first");
        return None;
    }
    Some(pool)
}

struct Tenants {
    slug_a: String,
    slug_b: String,
    tenant_a: String,
    staff_a: String,
    client_a: String,
    client_b: String,
    enquiry_b: String,
    token_a: String,
}

async fn seed(pool: &PgPool, state: &AppState) -> Tenants {
    let tag = &Uuid::new_v4().simple().to_string()[..12];
    let tenant_a = format!("t_isoa_{tag}");
    let tenant_b = format!("t_isob_{tag}");
    let slug_a = format!("isoa-{tag}");
    let slug_b = format!("isob-{tag}");
    for (id, slug) in [(&tenant_a, &slug_a), (&tenant_b, &slug_b)] {
        sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$2,$3,NOW())")
            .bind(id)
            .bind(slug)
            .bind(format!("Iso {slug}"))
            .execute(pool)
            .await
            .expect("tenant");
    }
    let staff_a = format!("u_isoa_{tag}");
    let staff_b = format!("u_isob_{tag}");
    for (id, tid) in [(&staff_a, &tenant_a), (&staff_b, &tenant_b)] {
        sqlx::query(
            r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password,
                   is_super_user, is_platform_admin, must_change_password, created_at)
               VALUES ($1,$2,$3,'Iso Sales','sales','x',false,false,false,NOW())"#,
        )
        .bind(id)
        .bind(tid)
        .bind(format!("{id}@iso.test"))
        .execute(pool)
        .await
        .expect("user");
    }
    let client_a = format!("c_isoa_{tag}");
    let client_b = format!("c_isob_{tag}");
    for (id, tid, name) in [
        (&client_a, &tenant_a, "Alpha Secret Client"),
        (&client_b, &tenant_b, "Bravo Secret Client"),
    ] {
        sqlx::query(
            r#"INSERT INTO clients (id, tenant_id, client_name, company_name, email, phone, status, created_at)
               VALUES ($1,$2,$3,$3,'iso@test.example','+10000000000','Active',NOW())"#,
        )
        .bind(id)
        .bind(tid)
        .bind(name)
        .execute(pool)
        .await
        .expect("client");
    }
    let enquiry_b = format!("e_isob_{tag}");
    sqlx::query(
        r#"INSERT INTO enquiries (id, tenant_id, client_id, enquiry_remarks, created_at)
           VALUES ($1,$2,$3,'bravo only',NOW())"#,
    )
    .bind(&enquiry_b)
    .bind(&tenant_b)
    .bind(&client_b)
    .execute(pool)
    .await
    .expect("enquiry");

    Tenants {
        token_a: create_access_token(&state.auth, &staff_a, Some(&tenant_a)).unwrap(),
        slug_a,
        slug_b,
        tenant_a,
        staff_a,
        client_a,
        client_b,
        enquiry_b,
    }
}

fn app(state: AppState) -> Router {
    crate::routes::router().layer(CsrfLayer).with_state(state)
}

async fn harness() -> Option<(Router, Tenants, AppState)> {
    let pool = pool_or_skip().await?;
    let mut state = AppState::for_tests(pool.clone());
    if let Ok(url) = std::env::var("REDIS_URL") {
        if let Ok(client) = redis::Client::open(url) {
            state.redis = redis::aio::ConnectionManager::new(client).await.ok();
        }
    }
    let t = seed(&pool, &state).await;
    Some((app(state.clone()), t, state))
}

fn get(path: &str, token: &str, tenant_slug: Option<&str>) -> Request<Body> {
    let mut b = Request::builder()
        .method("GET")
        .uri(path)
        .header(header::AUTHORIZATION, format!("Bearer {token}"));
    if let Some(s) = tenant_slug {
        b = b.header("x-tenant-slug", s);
    }
    b.body(Body::empty()).unwrap()
}

async fn send(app: &Router, req: Request<Body>) -> (StatusCode, Value, Vec<String>) {
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let cookies = res
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok().map(str::to_string))
        .collect();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    let v = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, v, cookies)
}

fn ids(v: &Value) -> Vec<String> {
    v["items"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|i| i["id"].as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

#[tokio::test]
async fn list_clients_is_scoped_to_the_users_tenant() {
    let Some((app, t, _)) = harness().await else {
        return;
    };
    let (st, v, _) = send(&app, get("/api/clients?limit=200", &t.token_a, None)).await;
    assert_eq!(st, StatusCode::OK);
    let got = ids(&v);
    assert!(got.contains(&t.client_a), "own client missing: {got:?}");
    assert!(!got.contains(&t.client_b), "LEAK: tenant B client listed");

    // Matching workspace header is fine.
    let (st, _, _) = send(&app, get("/api/clients", &t.token_a, Some(&t.slug_a))).await;
    assert_eq!(st, StatusCode::OK);
}

#[tokio::test]
async fn foreign_workspace_header_is_rejected_not_honoured() {
    let Some((app, t, _)) = harness().await else {
        return;
    };
    // Before the fix this returned tenant B's clients (finding C2).
    let (st, v, _) = send(&app, get("/api/clients", &t.token_a, Some(&t.slug_b))).await;
    assert_eq!(st, StatusCode::FORBIDDEN, "body: {v}");
    assert!(!v.to_string().contains("Bravo Secret Client"));
}

#[tokio::test]
async fn get_foreign_client_by_id_is_not_found() {
    let Some((app, t, _)) = harness().await else {
        return;
    };
    let (st, v, _) = send(
        &app,
        get(&format!("/api/clients/{}", t.client_b), &t.token_a, None),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND, "LEAK: {v}");
    let (st, _, _) = send(
        &app,
        get(&format!("/api/clients/{}", t.client_a), &t.token_a, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
}

#[tokio::test]
async fn get_foreign_enquiry_by_id_is_not_found() {
    let Some((app, t, _)) = harness().await else {
        return;
    };
    let (st, v, _) = send(
        &app,
        get(&format!("/api/enquiries/{}", t.enquiry_b), &t.token_a, None),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND, "LEAK: {v}");
}

#[tokio::test]
async fn refresh_tokens_cannot_call_the_api() {
    let Some((app, t, state)) = harness().await else {
        return;
    };
    let refresh = create_refresh_token(&state.auth, &t.staff_a).unwrap();
    let (st, _, _) = send(&app, get("/api/clients", &refresh, None)).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn refresh_rotates_and_binds_tenant() {
    let Some((app, t, state)) = harness().await else {
        return;
    };
    let refresh = create_refresh_token(&state.auth, &t.staff_a).unwrap();
    let req = |tok: &str| {
        Request::builder()
            .method("POST")
            .uri("/api/auth/refresh")
            .header(header::COOKIE, format!("{REFRESH_COOKIE}={tok}"))
            .body(Body::empty())
            .unwrap()
    };
    let (st, v, cookies) = send(&app, req(&refresh)).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let access = v["access_token"].as_str().unwrap();
    let rotated = v["refresh_token"].as_str().unwrap();
    assert_ne!(rotated, refresh, "refresh token must rotate");
    assert!(cookies
        .iter()
        .any(|c| c.starts_with(&format!("{REFRESH_COOKIE}="))));
    let claims = lcm_auth::decode_token(&state.auth, access).unwrap();
    assert_eq!(claims.tenant_id.as_deref(), Some(t.tenant_a.as_str()));

    if state.redis.is_some() {
        // Replaying the old refresh token after rotation must fail.
        let (st, _, _) = send(&app, req(&refresh)).await;
        assert_eq!(
            st,
            StatusCode::UNAUTHORIZED,
            "rotated refresh token was replayable"
        );
        let (st, _, _) = send(&app, req(rotated)).await;
        assert_eq!(st, StatusCode::OK);
    }
}

/// Every handler moved onto `staff::tenant_tx` must still work under the restricted `lcm_app`
/// role (grants, security-invoker views, fail-closed policies). A permission or RLS mistake shows
/// up here as a 500 instead of in production.
#[tokio::test]
async fn rls_wrapped_endpoints_still_serve_the_tenant() {
    let Some((app, t, state)) = harness().await else {
        return;
    };
    let admin = format!("u_isoadm_{}", &Uuid::new_v4().simple().to_string()[..10]);
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password,
               is_super_user, is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,'Iso Admin','admin','x',false,false,false,NOW())"#,
    )
    .bind(&admin)
    .bind(&t.tenant_a)
    .bind(format!("{admin}@iso.test"))
    .execute(&state.db)
    .await
    .unwrap();
    let token = create_access_token(&state.auth, &admin, Some(&t.tenant_a)).unwrap();
    for path in [
        "/api/clients",
        "/api/enquiries",
        "/api/quotations",
        "/api/invoices",
        "/api/shipments",
        "/api/users",
        "/api/settings/audit-events",
        "/api/analytics/reports",
        "/api/integrations/accounting/settings",
        "/api/integrations/accounting/outbox",
        "/api/import-jobs",
        "/api/doc-extract/jobs",
        "/api/app/enquiry-drafts",
        "/api/locations/overrides",
    ] {
        let (st, v, _) = send(&app, get(path, &token, None)).await;
        assert_eq!(st, StatusCode::OK, "{path} → {st}: {v}");
    }
    // Own client visible through the RLS-scoped list.
    let (_, v, _) = send(&app, get("/api/clients?limit=200", &token, None)).await;
    assert!(ids(&v).contains(&t.client_a));
}
