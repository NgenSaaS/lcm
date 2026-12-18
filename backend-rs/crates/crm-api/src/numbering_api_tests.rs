//! Server-side document numbers: continuation from existing records, skipping numbers already
//! used, typed numbers kept, no duplicates under concurrent saves, settings and permissions,
//! workspace isolation.

use crate::automation_api_tests::{call, fixture, pool, staff};
use crate::state::AppState;
use axum::http::StatusCode;
use lcm_auth::create_access_token;
use serde_json::json;

/// "MM/YYYY" today in the default numbering time zone.
async fn month_segment(p: &sqlx::PgPool) -> String {
    sqlx::query_scalar("SELECT to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'MM/YYYY')")
        .fetch_one(p)
        .await
        .unwrap()
}

async fn number_of(p: &sqlx::PgPool, table: &str, col: &str, id: &str) -> String {
    sqlx::query_scalar(&format!("SELECT {col} FROM {table} WHERE id = $1"))
        .bind(id)
        .fetch_one(p)
        .await
        .unwrap()
}

#[tokio::test]
async fn enquiries_get_unique_numbers_from_the_server() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let mm = month_segment(&p).await;

    // Older records numbered by browsers: the highest is 41, and 43 for this month already exists.
    for (i, code) in [
        "ENQ-000041-10/2026".to_string(),
        "ENQ-000007-09/2026".to_string(),
        format!("ENQ-000043-{mm}"),
    ]
    .iter()
    .enumerate()
    {
        sqlx::query(
            "INSERT INTO enquiries (id, enquiry_id, tenant_id, created_at) VALUES ($1,$2,$3,NOW())",
        )
        .bind(format!("e_num_old_{}_{i}", fx.tag))
        .bind(code)
        .bind(&fx.tenant)
        .execute(&p)
        .await
        .unwrap();
    }

    let create = |body: serde_json::Value| staff("POST", "/api/enquiries", &fx.token, Some(body));
    let (st, a) = call(&fx.app, create(json!({"clientId": fx.client}))).await;
    assert_eq!(st, StatusCode::CREATED, "{a}");
    let a_no = number_of(&p, "enquiries", "enquiry_id", a["id"].as_str().unwrap()).await;
    // Continues after 43 (the highest existing number), never re-using one.
    assert_eq!(a_no, format!("ENQ-000044-{mm}"));

    // A typed number is kept as it is and does not move the counter.
    let (st, b) = call(
        &fx.app,
        create(json!({"clientId": fx.client, "enquiryId": "MANUAL-9"})),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{b}");
    assert_eq!(
        number_of(&p, "enquiries", "enquiry_id", b["id"].as_str().unwrap()).await,
        "MANUAL-9"
    );

    // Ten saves at the same time: ten different numbers, 45..54.
    let mut handles = Vec::new();
    for _ in 0..10 {
        let app = fx.app.clone();
        let req = create(json!({"clientId": fx.client}));
        handles.push(tokio::spawn(async move { call(&app, req).await }));
    }
    let mut numbers = Vec::new();
    for h in handles {
        let (st, v) = h.await.unwrap();
        assert_eq!(st, StatusCode::CREATED, "{v}");
        numbers.push(number_of(&p, "enquiries", "enquiry_id", v["id"].as_str().unwrap()).await);
    }
    numbers.sort();
    numbers.dedup();
    assert_eq!(numbers.len(), 10, "{numbers:?}");
    let expected: Vec<String> = (45..55).map(|n| format!("ENQ-{n:06}-{mm}")).collect();
    assert_eq!(numbers, expected);

    // Another workspace numbers on its own.
    let Some(other) = fixture().await else { return };
    let (st, c) = call(
        &other.app,
        staff(
            "POST",
            "/api/enquiries",
            &other.token,
            Some(json!({"clientId": other.client})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{c}");
    assert_eq!(
        number_of(&p, "enquiries", "enquiry_id", c["id"].as_str().unwrap()).await,
        format!("ENQ-000001-{mm}")
    );
}

#[tokio::test]
async fn managers_set_the_format_for_everyone() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let state = AppState::for_tests(p.clone());
    let boss_id = format!("u_num_boss_{}", fx.tag);
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,'Bea Boss','boss','x',false,false,false,NOW())"#,
    )
    .bind(&boss_id)
    .bind(&fx.tenant)
    .bind(format!("{boss_id}@auto.test"))
    .execute(&p)
    .await
    .unwrap();
    let boss = create_access_token(&state.auth, &boss_id, Some(&fx.tenant)).unwrap();
    let path = "/api/settings/document-numbering";

    // Everyone can read; only managers may edit.
    let (st, v) = call(&fx.app, staff("GET", path, &fx.token, None)).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["canEdit"], false);
    assert_eq!(v["modules"]["invoice"]["prefix"], "INV");
    assert_eq!(v["modules"]["invoice"]["configured"], false);
    assert_eq!(v["modules"]["invoice"]["nextNumber"], 1);
    let change = json!({"modules": {"invoice": {"prefix": "TAX", "digits": 4, "appendDate": false, "nextNumber": 501}}});
    let (st, _) = call(&fx.app, staff("PUT", path, &fx.token, Some(change.clone()))).await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Invalid input is refused before anything is written.
    for bad in [
        json!({"modules": {"invoice": {"digits": 0}}}),
        json!({"modules": {"invoice": {"timeZone": "Mars/Olympus"}}}),
        json!({"modules": {"shipment": {"prefix": "S"}}}),
        json!({"modules": {"invoice": {"prefix": "OK"}, "quotation": {"datePattern": "YY"}}}),
    ] {
        let (st, v) = call(&fx.app, staff("PUT", path, &boss, Some(bad.clone()))).await;
        assert_eq!(st, StatusCode::BAD_REQUEST, "{bad} → {v}");
    }
    let (_, v) = call(&fx.app, staff("GET", path, &boss, None)).await;
    assert_eq!(v["modules"]["invoice"]["prefix"], "INV", "nothing written");

    let (st, v) = call(&fx.app, staff("PUT", path, &boss, Some(change))).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["modules"]["invoice"]["nextPreview"], "TAX-0501");
    assert_eq!(v["modules"]["invoice"]["configured"], true);

    // New invoices and quotations are numbered by the server.
    let (st, inv) = call(
        &fx.app,
        staff(
            "POST",
            "/api/invoices",
            &fx.token,
            Some(json!({"clientId": fx.client, "totalAmount": 100})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{inv}");
    assert_eq!(
        number_of(&p, "invoices", "invoice_id", inv["id"].as_str().unwrap()).await,
        "TAX-0501"
    );
    let mm = month_segment(&p).await;
    let (st, q) = call(
        &fx.app,
        staff(
            "POST",
            "/api/quotations",
            &fx.token,
            Some(json!({"clientId": fx.client})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{q}");
    assert_eq!(
        number_of(&p, "quotations", "quote_id", q["id"].as_str().unwrap()).await,
        format!("Q-000001-{mm}")
    );

    let (_, v) = call(&fx.app, staff("GET", path, &fx.token, None)).await;
    assert_eq!(v["modules"]["invoice"]["lastNumber"], 501);
    assert_eq!(v["modules"]["invoice"]["nextPreview"], "TAX-0502");
}
