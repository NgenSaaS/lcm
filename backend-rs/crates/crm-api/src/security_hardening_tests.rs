//! Phase 1 hardening: per-account sign-in lockout and error-detail scrubbing, over HTTP on real
//! Postgres.

use crate::automation_api_tests::{call, fixture, pool};
use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use serde_json::json;
use uuid::Uuid;

fn login(slug: &str, email: &str, password: &str) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri("/api/auth/login")
        .header(header::CONTENT_TYPE, "application/json")
        .header("x-tenant-slug", slug)
        .body(Body::from(
            json!({"email": email, "password": password}).to_string(),
        ))
        .unwrap()
}

#[tokio::test]
async fn account_locks_after_repeated_failures_without_revealing_accounts() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let email = format!("lock_{}@x.test", Uuid::new_v4().simple());
    let good = "Correct-Horse-9!";
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,'Lock Test','sales',$4,false,false,false,NOW())"#,
    )
    .bind(format!("u_lock_{}", Uuid::new_v4().simple()))
    .bind(&fx.tenant)
    .bind(&email)
    .bind(lcm_auth::hash_password(good).unwrap())
    .execute(&p)
    .await
    .unwrap();
    let slug = fx.tenant.clone(); // fixture slug == id

    // A success resets the counter.
    for _ in 0..9 {
        assert_eq!(
            call(&fx.app, login(&slug, &email, "wrong")).await.0,
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(
        call(&fx.app, login(&slug, &email, good)).await.0,
        StatusCode::OK
    );
    for _ in 0..10 {
        assert_eq!(
            call(&fx.app, login(&slug, &email, "wrong")).await.0,
            StatusCode::UNAUTHORIZED
        );
    }
    let (st, v) = call(&fx.app, login(&slug, &email, good)).await;
    assert_eq!(
        st,
        StatusCode::TOO_MANY_REQUESTS,
        "locked even with the right password: {v}"
    );
    assert_eq!(v["code"], "account_locked");

    // Unknown e-mails lock the same way (no account enumeration) and other accounts are unaffected.
    let ghost = format!("ghost_{}@x.test", Uuid::new_v4().simple());
    for _ in 0..10 {
        assert_eq!(
            call(&fx.app, login(&slug, &ghost, "wrong")).await.0,
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(
        call(&fx.app, login(&slug, &ghost, "wrong")).await.0,
        StatusCode::TOO_MANY_REQUESTS
    );
    assert_eq!(
        call(&fx.app, login(&slug, &format!("other_{email}"), "wrong"))
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn database_errors_do_not_reach_clients() {
    let Some(fx) = fixture().await else { return };
    // The fixture router has no scrubber (it is added in main), so wrap it the same way main does.
    let app = fx.app.clone().layer(axum::middleware::from_fn(
        lcm_auth::error_scrub::scrub_errors,
    ));
    // Malformed id in a path that reaches SQL with a bad cast in some handlers; assert generally:
    // no response for a garbage request leaks driver text.
    for path in [
        "/api/clients/%27%3B--",
        "/api/invoices/export/gl.csv?dateFrom=2026-13-45",
        "/api/integrations/customs/jobs/does-not-exist",
    ] {
        let req = Request::builder()
            .uri(path)
            .header(header::AUTHORIZATION, format!("Bearer {}", fx.token))
            .body(Body::empty())
            .unwrap();
        let (st, v) = call(&app, req).await;
        let text = v.to_string().to_lowercase();
        assert!(
            !text.contains("sqlx")
                && !text.contains("error returned from database")
                && !text.contains("relation \""),
            "{path} -> {st} {v}"
        );
    }
}

#[tokio::test]
async fn reports_count_only_own_workspace_under_rls() {
    let Some(a) = fixture().await else { return };
    let b = fixture().await.unwrap();
    for fx in [&a, &b] {
        let (st, v) = call(
            &fx.app,
            crate::automation_api_tests::staff("GET", "/api/analytics/reports", &fx.token, None),
        )
        .await;
        assert_eq!(st, StatusCode::OK, "{v}");
        assert_eq!(
            v["kpis"]["newClients"], 1,
            "each fixture workspace has exactly one client: {v}"
        );
    }
}

#[tokio::test]
async fn only_access_tokens_open_platform_and_billing() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let id = format!("u_plat_{}", Uuid::new_v4().simple());
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,NULL,$2,'Plat','admin','x',true,true,false,NOW())"#,
    )
    .bind(&id)
    .bind(format!("{id}@x.test"))
    .execute(&p)
    .await
    .unwrap();
    let auth = crate::state::AppState::for_tests(p).auth;
    let access = lcm_auth::create_access_token(&auth, &id, None).unwrap();
    let pending = lcm_auth::create_mfa_pending_token(&auth, &id, None).unwrap();
    let refresh = lcm_auth::create_refresh_token(&auth, &id).unwrap();
    for path in ["/api/platform/tenants", "/api/billing/subscription"] {
        let get = |t: &str| crate::automation_api_tests::staff("GET", path, t, None);
        let (st, _) = call(&fx.app, get(&access)).await;
        assert_eq!(st, StatusCode::OK, "{path} with an access token");
        for (kind, t) in [("mfa-pending", &pending), ("refresh", &refresh)] {
            let (st, _) = call(&fx.app, get(t)).await;
            assert_eq!(
                st,
                StatusCode::UNAUTHORIZED,
                "{path} must refuse a {kind} token"
            );
        }
    }
}
