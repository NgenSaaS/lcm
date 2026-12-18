//! Super-admin impersonation: who may, hand-off, one at a time, ending, limits (real Postgres).

use crate::automation_api_tests::{call, fixture, pool, staff};
use crate::state::AppState;
use axum::http::StatusCode;
use lcm_auth::create_access_token;
use serde_json::{json, Value};
use sqlx::PgPool;

async fn add_user(p: &PgPool, tenant: &str, id: &str, role: &str, is_super: bool) {
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,$1,$4,'x',$5,false,false,NOW())"#,
    )
    .bind(id)
    .bind(tenant)
    .bind(format!("{id}@auto.test"))
    .bind(role)
    .bind(is_super)
    .execute(p)
    .await
    .unwrap();
}

async fn exchange(app: &axum::Router, own_token: Option<&str>, code: &str) -> (StatusCode, Value) {
    let body = json!({ "code": code });
    match own_token {
        Some(t) => {
            call(
                app,
                staff("POST", "/api/auth/impersonation/exchange", t, Some(body)),
            )
            .await
        }
        None => {
            let req = axum::http::Request::builder()
                .method("POST")
                .uri("/api/auth/impersonation/exchange")
                .header("content-type", "application/json")
                .body(axum::body::Body::from(body.to_string()))
                .unwrap();
            call(app, req).await
        }
    }
}

#[tokio::test]
async fn super_admin_impersonates_one_user_of_own_workspace_at_a_time() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let state = AppState::for_tests(p.clone());
    let boss = format!("u_isup_{}", fx.tag);
    let plain = format!("u_iadm_{}", fx.tag);
    let pricing = format!("u_ipri_{}", fx.tag);
    add_user(&p, &fx.tenant, &boss, "admin", true).await;
    add_user(&p, &fx.tenant, &plain, "admin", false).await;
    add_user(&p, &fx.tenant, &pricing, "pricing", false).await;
    let sup_t = create_access_token(&state.auth, &boss, Some(&fx.tenant)).unwrap();
    let plain_t = create_access_token(&state.auth, &plain, Some(&fx.tenant)).unwrap();
    let start = |id: &str| format!("/api/users/{id}/impersonate");

    // Only a super admin.
    let (st, _) = call(&fx.app, staff("POST", &start(&fx.user), &fx.token, None)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (st, _) = call(&fx.app, staff("POST", &start(&fx.user), &plain_t, None)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    // Not themselves; not someone in another workspace.
    let (st, _) = call(&fx.app, staff("POST", &start(&boss), &sup_t, None)).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let other = fixture().await.unwrap();
    let (st, _) = call(&fx.app, staff("POST", &start(&other.user), &sup_t, None)).await;
    assert_eq!(st, StatusCode::NOT_FOUND);

    // Start on the sales user.
    let (st, v) = call(&fx.app, staff("POST", &start(&fx.user), &sup_t, None)).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let code = v["handoffCode"].as_str().unwrap().to_string();
    assert!(!code.contains(&fx.user));

    // The code works only with the super admin's own session, and only once.
    let (st, _) = exchange(&fx.app, None, &code).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
    let (st, _) = exchange(&fx.app, Some(&plain_t), &code).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED, "someone else's browser");
    let (st, v) = exchange(&fx.app, Some(&sup_t), &code).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let imp_t = v["accessToken"].as_str().unwrap().to_string();
    let (st, _) = exchange(&fx.app, Some(&sup_t), &code).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED, "single use");

    // The tab is the sales user, and says who is acting.
    let (st, me) = call(&fx.app, staff("GET", "/api/auth/me", &imp_t, None)).await;
    assert_eq!(st, StatusCode::OK, "{me}");
    assert_eq!(me["id"], fx.user);
    assert_eq!(me["role"], "sales");
    assert_eq!(me["impersonation"]["actorId"], boss);
    let (st, _) = call(&fx.app, staff("GET", "/api/clients", &imp_t, None)).await;
    assert_eq!(st, StatusCode::OK);
    let (_, act) = call(
        &fx.app,
        staff("GET", "/api/users/impersonation", &sup_t, None),
    )
    .await;
    assert_eq!(act["active"]["target"]["id"], fx.user, "{act}");

    // No nesting, no MFA changes from inside.
    let (st, _) = call(&fx.app, staff("POST", &start(&pricing), &imp_t, None)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (st, _) = call(&fx.app, staff("POST", "/api/auth/mfa/enroll", &imp_t, None)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // One at a time: a new impersonation cuts the first tab off.
    let (st, v) = call(&fx.app, staff("POST", &start(&pricing), &sup_t, None)).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["replaced"], 1);
    let (st, v) = call(&fx.app, staff("GET", "/api/auth/me", &imp_t, None)).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED, "{v}");
    assert_eq!(v["code"], "impersonation_ended");
    let code2 = v["handoffCode"].as_str().map(str::to_string);
    assert!(code2.is_none());
    let (_, v) = call(
        &fx.app,
        staff("GET", "/api/users/impersonation", &sup_t, None),
    )
    .await;
    assert_eq!(v["active"]["target"]["id"], pricing);

    // Log out in the impersonated tab = end it; the super admin stays signed in.
    let (st, v) = call(&fx.app, staff("POST", &start(&pricing), &sup_t, None)).await;
    assert_eq!(st, StatusCode::OK);
    let code3 = v["handoffCode"].as_str().unwrap().to_string();
    let (_, v) = exchange(&fx.app, Some(&sup_t), &code3).await;
    let imp3 = v["accessToken"].as_str().unwrap().to_string();
    let (st, v) = call(&fx.app, staff("POST", "/api/auth/logout", &imp3, None)).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["ended"], true);
    let (st, _) = call(&fx.app, staff("GET", "/api/auth/me", &imp3, None)).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
    let (st, _) = call(&fx.app, staff("GET", "/api/auth/me", &sup_t, None)).await;
    assert_eq!(st, StatusCode::OK);

    // Losing super-admin cuts an open impersonation off.
    let (_, v) = call(&fx.app, staff("POST", &start(&fx.user), &sup_t, None)).await;
    let code4 = v["handoffCode"].as_str().unwrap().to_string();
    let (_, v) = exchange(&fx.app, Some(&sup_t), &code4).await;
    let imp4 = v["accessToken"].as_str().unwrap().to_string();
    sqlx::query("UPDATE users SET is_super_user = false WHERE id = $1")
        .bind(&boss)
        .execute(&p)
        .await
        .unwrap();
    let (st, _) = call(&fx.app, staff("GET", "/api/clients", &imp4, None)).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Everything is in the audit log.
    let n: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM audit_events WHERE tenant_id = $1 AND resource_type = 'user_impersonation'",
    )
    .bind(&fx.tenant)
    .fetch_one(&p)
    .await
    .unwrap();
    assert!(n >= 8, "audit rows: {n}");
}
