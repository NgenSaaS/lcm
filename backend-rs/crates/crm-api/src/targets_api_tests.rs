//! Monthly targets (UX-14): who can set them, validation, progress per person, dashboard tiles.

use crate::automation_api_tests::{call, fixture, pool, staff};
use crate::state::AppState;
use axum::http::StatusCode;
use lcm_auth::create_access_token;
use serde_json::json;

fn this_month() -> String {
    chrono::Utc::now().format("%Y-%m").to_string()
}

#[tokio::test]
async fn managers_set_targets_and_everyone_sees_progress() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let (t, tag) = (&fx.tenant, &fx.tag);
    let state = AppState::for_tests(p.clone());
    let mut tok = std::collections::HashMap::new();
    for (id, role) in [("boss", "boss"), ("col", "sales")] {
        let uid = format!("u_tg_{id}_{tag}");
        sqlx::query(
            r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
                   is_platform_admin, must_change_password, created_at)
               VALUES ($1,$2,$3,$4,$5,'x',false,false,false,NOW())"#,
        )
        .bind(&uid)
        .bind(t)
        .bind(format!("{uid}@auto.test"))
        .bind(if id == "col" {
            "Zara Sales"
        } else {
            "Bea Boss"
        })
        .bind(role)
        .execute(&p)
        .await
        .unwrap();
        tok.insert(
            id,
            (
                uid.clone(),
                create_access_token(&state.auth, &uid, Some(t)).unwrap(),
            ),
        );
    }
    let (boss_id, boss) = tok["boss"].clone();
    let (col_id, col) = tok["col"].clone();
    let _ = boss_id;

    // This month: 2 enquiries owned by the fixture salesperson, 1 by the colleague.
    // One quotation on an owned enquiry, invoiced and paid 1500 (linked by quote number).
    for (i, owner) in [&fx.user, &fx.user, &col_id].iter().enumerate() {
        sqlx::query("INSERT INTO enquiries (id, enquiry_id, tenant_id, assigned_sales_user_id, created_at) VALUES ($1,$1,$2,$3,NOW())")
            .bind(format!("e_tg_{tag}_{i}")).bind(t).bind(owner).execute(&p).await.unwrap();
    }
    sqlx::query("INSERT INTO quotations (id, quote_id, tenant_id, client_id, enquiry_id, status_code, discount, created_at, updated_at) VALUES ($1,'Q-TG-1',$2,$3,$4,'Accepted',0,NOW(),NOW())")
        .bind(format!("q_tg_{tag}")).bind(t).bind(&fx.client).bind(format!("e_tg_{tag}_0")).execute(&p).await.unwrap();
    sqlx::query("INSERT INTO invoices (id, tenant_id, client_id, quote_id_text, payment_status_code, paid_amount, total_amount, created_at) VALUES ($1,$2,$3,'Q-TG-1','Paid',1500,1500,NOW())")
        .bind(format!("i_tg_{tag}")).bind(t).bind(&fx.client).execute(&p).await.unwrap();

    let month = this_month();
    let body = json!({
        "month": month,
        "team": {"enquiries": 10, "quotations": 4, "revenuePaid": "5000"},
        "people": [
            {"userId": fx.user, "targets": {"enquiries": 6, "revenuePaid": 3000}},
            {"userId": col_id, "targets": {"enquiries": 4}}
        ]
    });

    // Salespeople cannot set targets.
    let (st, _) = call(
        &fx.app,
        staff("PUT", "/api/targets", &fx.token, Some(body.clone())),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    // Bad values are refused before anything is written.
    let mut bad = body.clone();
    bad["team"]["enquiries"] = json!(-3);
    let (st, _) = call(&fx.app, staff("PUT", "/api/targets", &boss, Some(bad))).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);

    let (st, v) = call(&fx.app, staff("PUT", "/api/targets", &boss, Some(body))).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["canEdit"], true);
    assert_eq!(v["team"]["targets"]["enquiries"].as_f64(), Some(10.0));
    assert_eq!(v["team"]["targets"]["revenuePaid"].as_f64(), Some(5000.0));
    assert_eq!(v["team"]["actual"]["enquiries"], 3);
    assert_eq!(v["team"]["actual"]["revenuePaid"].as_f64(), Some(1500.0));
    let me = v["people"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["userId"] == fx.user.as_str())
        .unwrap()
        .clone();
    assert_eq!(me["targets"]["enquiries"].as_f64(), Some(6.0));
    assert!(me["targets"]["quotations"].is_null());
    assert_eq!(me["actual"]["enquiries"], 2);
    assert_eq!(me["actual"]["quotations"], 1);
    assert_eq!(me["actual"]["revenuePaid"].as_f64(), Some(1500.0), "{me}");
    let other = v["people"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["userId"] == col_id.as_str())
        .unwrap()
        .clone();
    assert_eq!(other["actual"]["enquiries"], 1);
    assert_eq!(other["actual"]["revenuePaid"].as_f64(), Some(0.0));

    // Saving again updates in place; a blank clears.
    let (st, v) = call(
        &fx.app,
        staff(
            "PUT",
            "/api/targets",
            &boss,
            Some(json!({"month": month, "team": {"enquiries": 12, "quotations": ""}})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["team"]["targets"]["enquiries"].as_f64(), Some(12.0));
    assert!(v["team"]["targets"]["quotations"].is_null());
    assert_eq!(
        v["team"]["targets"]["revenuePaid"].as_f64(),
        Some(5000.0),
        "untouched"
    );
    let n: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sales_targets WHERE tenant_id=$1 AND user_id IS NULL",
    )
    .bind(t)
    .fetch_one(&p)
    .await
    .unwrap();
    assert_eq!(n, 2);

    // A salesperson sees the team and only their own row; cannot edit.
    let (st, v) = call(
        &fx.app,
        staff("GET", &format!("/api/targets?month={month}"), &col, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["canEdit"], false);
    assert_eq!(v["people"].as_array().unwrap().len(), 1);
    assert_eq!(v["people"][0]["userId"], col_id.as_str());

    // Dashboard tiles get the team targets.
    let (_, d) = call(
        &fx.app,
        staff("GET", "/api/analytics/dashboard", &fx.token, None),
    )
    .await;
    assert_eq!(
        d["periods"]["thisMonth"]["targets"]["enquiries"].as_f64(),
        Some(12.0),
        "{d}"
    );
    assert_eq!(
        d["periods"]["thisMonth"]["targets"]["revenuePaid"].as_f64(),
        Some(5000.0)
    );

    // Another month is empty; a malformed month is refused.
    let (_, v) = call(
        &fx.app,
        staff("GET", "/api/targets?month=2020-01", &boss, None),
    )
    .await;
    assert!(v["team"]["targets"]["enquiries"].is_null());
    let (st, _) = call(
        &fx.app,
        staff("GET", "/api/targets?month=soon", &boss, None),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn targets_stay_inside_the_workspace() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let tag = &fx.tag;
    let other = format!("t_tg_other_{tag}");
    sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$1,$1,NOW())")
        .bind(&other)
        .execute(&p)
        .await
        .unwrap();
    let ou = format!("u_tg_other_{tag}");
    sqlx::query(r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user, is_platform_admin, must_change_password, created_at)
                   VALUES ($1,$2,$3,'Other Boss','boss','x',false,false,false,NOW())"#)
        .bind(&ou).bind(&other).bind(format!("{ou}@auto.test")).execute(&p).await.unwrap();
    let state = AppState::for_tests(p.clone());
    let otok = create_access_token(&state.auth, &ou, Some(&other)).unwrap();
    let month = this_month();

    // Cannot target a person from another workspace.
    let (st, _) = call(
        &fx.app,
        staff("PUT", "/api/targets", &otok, Some(json!({"month": month, "people": [{"userId": fx.user, "targets": {"enquiries": 1}}]}))),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);

    let (st, _) = call(
        &fx.app,
        staff(
            "PUT",
            "/api/targets",
            &otok,
            Some(json!({"month": month, "team": {"enquiries": 99}})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    // The fixture workspace does not see the other workspace's target or people.
    let (_, v) = call(&fx.app, staff("GET", "/api/targets", &fx.token, None)).await;
    assert!(v["team"]["targets"]["enquiries"].is_null(), "{v}");
    assert!(v["people"]
        .as_array()
        .unwrap()
        .iter()
        .all(|r| r["userId"] != ou.as_str()));
}
