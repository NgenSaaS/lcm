//! Workspace owners: super admins are protected, and the platform workspace has every module on
//! (real Postgres).

use crate::automation_api_tests::{call, fixture, pool, staff};
use crate::state::AppState;
use axum::http::StatusCode;
use lcm_auth::create_access_token;
use serde_json::json;
use sqlx::PgPool;

async fn add_admin(p: &PgPool, tenant: &str, id: &str, is_super: bool) {
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,$1,'admin','x',$4,false,false,NOW())"#,
    )
    .bind(id)
    .bind(tenant)
    .bind(format!("{id}@auto.test"))
    .bind(is_super)
    .execute(p)
    .await
    .unwrap();
}

#[tokio::test]
async fn super_admin_cannot_be_demoted_or_removed_by_others_and_one_always_remains() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let state = AppState::for_tests(p.clone());
    let owner = format!("u_own_{}", fx.tag);
    let plain = format!("u_pla_{}", fx.tag);
    add_admin(&p, &fx.tenant, &owner, true).await;
    add_admin(&p, &fx.tenant, &plain, false).await;
    let owner_t = create_access_token(&state.auth, &owner, Some(&fx.tenant)).unwrap();
    let plain_t = create_access_token(&state.auth, &plain, Some(&fx.tenant)).unwrap();
    let path = format!("/api/users/{owner}");

    // A plain admin can neither demote nor delete the super admin.
    let (st, v) = call(
        &fx.app,
        staff("PUT", &path, &plain_t, Some(json!({"role": "sales"}))),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN, "{v}");
    let (st, _) = call(&fx.app, staff("DELETE", &path, &plain_t, None)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // The super admin can still manage the plain admin.
    let (st, v) = call(
        &fx.app,
        staff(
            "PUT",
            &format!("/api/users/{plain}"),
            &owner_t,
            Some(json!({"name": "Renamed"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");

    // A second super admin cannot remove the last other one... until there are two.
    let second = format!("u_sec_{}", fx.tag);
    add_admin(&p, &fx.tenant, &second, true).await;
    let second_t = create_access_token(&state.auth, &second, Some(&fx.tenant)).unwrap();
    let (st, v) = call(
        &fx.app,
        staff("PUT", &path, &second_t, Some(json!({"isSuperUser": false}))),
    )
    .await;
    assert_eq!(
        st,
        StatusCode::OK,
        "two super admins: one may step the other down: {v}"
    );
    let (st, v) = call(
        &fx.app,
        staff("DELETE", &format!("/api/users/{second}"), &owner_t, None),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN, "owner is no longer super: {v}");
    // `second` is now the only super admin: nobody can strip or delete it.
    sqlx::query("UPDATE users SET is_super_user = true WHERE id = $1")
        .bind(&owner)
        .execute(&p)
        .await
        .unwrap();
    let (st, _) = call(
        &fx.app,
        staff("DELETE", &format!("/api/users/{second}"), &owner_t, None),
    )
    .await;
    assert_eq!(
        st,
        StatusCode::NO_CONTENT,
        "two super admins again: deletion allowed"
    );
    let (st, v) = call(
        &fx.app,
        staff("PUT", &path, &plain_t, Some(json!({"isSuperUser": false}))),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN, "{v}");
}

#[tokio::test]
async fn platform_workspace_is_created_once_with_the_owner_as_super_admin_and_all_modules() {
    let Some(fx) = fixture().await else { return };
    if std::env::var("PLATFORM_MANAGEMENT_TENANT_ID").is_ok() {
        return;
    }
    let p = pool().await.unwrap();
    let state = AppState::for_tests(p.clone());
    sqlx::query("UPDATE tenants SET is_platform_workspace = false WHERE is_platform_workspace")
        .execute(&p)
        .await
        .unwrap();
    let pa = format!("u_pa_{}", fx.tag);
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,NULL,$2,'Pat Platform','admin','x',false,true,false,NOW())"#,
    )
    .bind(&pa)
    .bind(format!("{pa}@auto.test"))
    .execute(&p)
    .await
    .unwrap();
    let pa_t = create_access_token(&state.auth, &pa, None).unwrap();

    // Tenant staff cannot create it.
    let slug = format!("pw-{}", fx.tag);
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            "/api/platform/workspace",
            &fx.token,
            Some(json!({"slug": slug})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    let (st, v) = call(
        &fx.app,
        staff("GET", "/api/platform/workspace", &pa_t, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert!(v["workspace"].is_null(), "{v}");
    // Reserved addresses are refused.
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            "/api/platform/workspace",
            &pa_t,
            Some(json!({"slug": "admin"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);

    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            "/api/platform/workspace",
            &pa_t,
            Some(json!({"slug": slug, "name": "Platform HQ"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let tid = v["workspace"]["id"].as_str().unwrap().to_string();
    assert_eq!(v["adminEmail"], format!("{pa}@auto.test"));
    // The platform admin's own account moved in: no second account, no one-time password.
    assert_eq!(v["attached"], true, "{v}");
    assert!(v["adminPassword"].is_null(), "{v}");

    // Only one.
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            "/api/platform/workspace",
            &pa_t,
            Some(json!({"slug": format!("{slug}-2")})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);

    // The owner's workspace account is its super admin, and every module is on — even a paid
    // add-on switched off afterwards.
    let (owner_id, is_super, is_pa): (String, bool, bool) = sqlx::query_as(
        "SELECT id, is_super_user, is_platform_admin FROM users WHERE tenant_id = $1 AND role = 'admin'",
    )
    .bind(&tid)
    .fetch_one(&p)
    .await
    .unwrap();
    assert!(is_super);
    assert!(is_pa, "keeps platform rights");
    assert_eq!(owner_id, pa, "same account, same id");
    // The existing session (no workspace in its token) now resolves to the workspace.
    let (st, me) = call(&fx.app, staff("GET", "/api/auth/me", &pa_t, None)).await;
    assert_eq!(st, StatusCode::OK, "{me}");
    assert_eq!(me["tenantId"], tid, "{me}");
    let (st, _) = call(&fx.app, staff("GET", "/api/clients", &pa_t, None)).await;
    assert_eq!(st, StatusCode::OK, "CRM pages work for the platform admin");
    let (_, v) = call(
        &fx.app,
        staff("GET", "/api/platform/workspace", &pa_t, None),
    )
    .await;
    assert_eq!(v["youAreMember"], true, "{v}");

    // A second workspace-less platform admin can join; one already in it is a no-op.
    let pa2 = format!("u_pb_{}", fx.tag);
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,NULL,$2,'Pia Platform','admin','x',false,true,false,NOW())"#,
    )
    .bind(&pa2)
    .bind(format!("{pa2}@auto.test"))
    .execute(&p)
    .await
    .unwrap();
    let pa2_t = create_access_token(&state.auth, &pa2, None).unwrap();
    let (_, v) = call(
        &fx.app,
        staff("GET", "/api/platform/workspace", &pa2_t, None),
    )
    .await;
    assert_eq!(v["youAreMember"], false, "{v}");
    let (st, v) = call(
        &fx.app,
        staff("POST", "/api/platform/workspace/join", &pa2_t, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["joined"], true);
    let (st, v) = call(
        &fx.app,
        staff("POST", "/api/platform/workspace/join", &pa2_t, None),
    )
    .await;
    assert_eq!((st, v["joined"].clone()), (StatusCode::OK, json!(false)));
    // Tenant staff cannot join.
    let (st, _) = call(
        &fx.app,
        staff("POST", "/api/platform/workspace/join", &fx.token, None),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    sqlx::query("UPDATE tenant_modules SET enabled = false WHERE tenant_id = $1 AND module_code = 'tally_agent'")
        .bind(&tid)
        .execute(&p)
        .await
        .unwrap();
    let mods = crate::routes::json_util::enabled_modules_for_tenant(&p, &tid).await;
    for code in crate::routes::json_util::TOGGLEABLE_MODULES {
        assert!(mods.iter().any(|m| m == code), "{code} missing: {mods:?}");
    }
    let owner_t = create_access_token(&state.auth, &owner_id, Some(&tid)).unwrap();
    let (st, v) = call(
        &fx.app,
        staff("GET", "/api/integrations/tally-agent", &owner_t, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");

    // The console lists it as the management workspace.
    let (_, v) = call(
        &fx.app,
        staff("GET", "/api/platform/workspace", &pa_t, None),
    )
    .await;
    assert_eq!(v["workspace"]["slug"], slug);

    sqlx::query("UPDATE tenants SET is_platform_workspace = false WHERE id = $1")
        .bind(&tid)
        .execute(&p)
        .await
        .unwrap();
}
