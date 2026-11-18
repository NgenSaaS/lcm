//! Workspace appearance: Harbour default, save permissions and stored values (real Postgres).

use crate::automation_api_tests::{call, fixture, pool, staff};
use crate::state::AppState;
use axum::http::StatusCode;
use lcm_auth::create_access_token;
use serde_json::json;

#[tokio::test]
async fn appearance_defaults_to_harbour_and_only_super_admins_save_it() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();

    // New workspace: navy Harbour.
    let (st, v) = call(
        &fx.app,
        staff("GET", "/api/settings/appearance", &fx.token, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(v["themeId"], "harbour");
    assert_eq!(v["colorMode"], "dark");
    let (_, shell) = call(&fx.app, staff("GET", "/api/app/shell", &fx.token, None)).await;
    assert_eq!(shell["appearance"]["themeId"], "harbour", "{shell}");

    // A sales user cannot change the workspace look.
    let body = json!({"themeId": "harbour", "colorMode": "light"});
    let (st, _) = call(
        &fx.app,
        staff(
            "PUT",
            "/api/settings/appearance",
            &fx.token,
            Some(body.clone()),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // A super admin can, and the values are stored.
    let admin = format!("u_appadm_{}", fx.tag);
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,'Ada Admin','admin','x',true,false,false,NOW())"#,
    )
    .bind(&admin)
    .bind(&fx.tenant)
    .bind(format!("{admin}@auto.test"))
    .execute(&p)
    .await
    .unwrap();
    let state = AppState::for_tests(p.clone());
    let admin_token = create_access_token(&state.auth, &admin, Some(&fx.tenant)).unwrap();
    let (st, v) = call(
        &fx.app,
        staff(
            "PUT",
            "/api/settings/appearance",
            &admin_token,
            Some(json!({
                "themeId": "harbour",
                "colorMode": "light",
                "fontPairId": "openSans",
                "density": "compact",
                "primaryOverride": "#D4AF37"
            })),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (_, v) = call(
        &fx.app,
        staff("GET", "/api/settings/appearance", &fx.token, None),
    )
    .await;
    assert_eq!(v["colorMode"], "light");
    assert_eq!(v["fontPairId"], "openSans");
    assert_eq!(v["density"], "compact");
    assert_eq!(v["primaryOverride"], "#d4af37");

    // Malformed values are ignored; explicit nulls clear optional fields.
    let (st, _) = call(
        &fx.app,
        staff(
            "PUT",
            "/api/settings/appearance",
            &admin_token,
            Some(json!({
                "themeId": "x'; drop table users; --",
                "colorMode": "purple",
                "fontPairId": null,
                "primaryOverride": null
            })),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let (_, v) = call(
        &fx.app,
        staff("GET", "/api/settings/appearance", &fx.token, None),
    )
    .await;
    assert_eq!(v["themeId"], "harbour");
    assert_eq!(v["colorMode"], "light");
    assert!(v["fontPairId"].is_null());
    assert!(v["primaryOverride"].is_null());
}
