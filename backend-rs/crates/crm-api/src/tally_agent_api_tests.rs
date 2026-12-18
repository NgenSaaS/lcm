//! Tally agent: add-on gate, admin-only download and pairing, single-use codes, device
//! credential scope, job leasing, one sender per company, no duplicate vouchers, Tally rejections,
//! and uninstall revoking the credential.

use crate::automation_api_tests::{call, fixture, pool, staff, Fx};
use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};

fn agent_req(
    method: &str,
    path: &str,
    token: Option<&str>,
    slug: &str,
    body: Option<Value>,
) -> Request<Body> {
    let mut b = Request::builder()
        .method(method)
        .uri(path)
        .header("x-tenant-slug", slug)
        .header(header::CONTENT_TYPE, "application/json");
    if let Some(t) = token {
        b = b.header(header::AUTHORIZATION, format!("Bearer {t}"));
    }
    b.body(body.map(|v| Body::from(v.to_string())).unwrap_or_default())
        .unwrap()
}

async fn setup(fx: &Fx, p: &sqlx::PgPool) {
    sqlx::query("UPDATE users SET role = 'admin' WHERE id = $1")
        .bind(&fx.user)
        .execute(p)
        .await
        .unwrap();
}

async fn enable_addon(fx: &Fx, p: &sqlx::PgPool) {
    sqlx::query(
        "INSERT INTO tenant_modules (tenant_id, module_code, enabled) VALUES ($1, 'tally_agent', true)",
    )
    .bind(&fx.tenant)
    .execute(p)
    .await
    .unwrap();
    sqlx::query(
        r#"INSERT INTO accounting_sync_settings (tenant_id, provider, enabled, sync_mode)
           VALUES ($1, 'tally_agent', true, 'manual')"#,
    )
    .bind(&fx.tenant)
    .execute(p)
    .await
    .unwrap();
}

async fn invoice(fx: &Fx, p: &sqlx::PgPool, n: u32, client: &str) -> String {
    let id = format!("inv_tally_{}_{n}", fx.tag);
    sqlx::query(
        "INSERT INTO invoices (id, tenant_id, invoice_id, client_id, created_at) VALUES ($1,$2,$3,$4,NOW())",
    )
    .bind(&id)
    .bind(&fx.tenant)
    .bind(format!("INV-T{n}"))
    .bind(client)
    .execute(p)
    .await
    .unwrap();
    sqlx::query(
        r#"INSERT INTO invoice_items (id, invoice_id, position, name, quantity, price, tax_percent, tenant_id)
           VALUES ($1, $2, 0, 'Ocean freight', 1, 1000, 18, $3)"#,
    )
    .bind(format!("{id}_l1"))
    .bind(&id)
    .bind(&fx.tenant)
    .execute(p)
    .await
    .unwrap();
    id
}

async fn pair_new(fx: &Fx) -> String {
    let (st, code) = call(
        &fx.app,
        staff(
            "POST",
            "/api/integrations/tally-agent/pairing-codes",
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{code}");
    let (st, paired) = call(
        &fx.app,
        agent_req(
            "POST",
            "/api/agent/v1/pair",
            None,
            &fx.tenant,
            Some(json!({"code": code["code"], "machineName": "TALLY-PC", "agentVersion": "0.1.0"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{paired}");
    paired["token"].as_str().unwrap().to_string()
}

#[tokio::test]
async fn addon_is_off_until_enabled_and_admin_only() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();

    // Sales user: overview says not manageable, actions refused.
    let (st, v) = call(
        &fx.app,
        staff("GET", "/api/integrations/tally-agent", &fx.token, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(v["available"], false);
    let (st, _) = call(
        &fx.app,
        staff(
            "GET",
            "/api/integrations/tally-agent/download",
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Admin, add-on still off: refused.
    setup(&fx, &p).await;
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            "/api/integrations/tally-agent/pairing-codes",
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Download without a session is refused: the installer is never public.
    let anon = Request::builder()
        .uri("/api/integrations/tally-agent/download")
        .body(Body::empty())
        .unwrap();
    let (st, _) = call(&fx.app, anon).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn pairing_codes_are_single_use_and_credentials_stay_in_their_workspace() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    setup(&fx, &p).await;
    enable_addon(&fx, &p).await;

    let (_, code) = call(
        &fx.app,
        staff(
            "POST",
            "/api/integrations/tally-agent/pairing-codes",
            &fx.token,
            None,
        ),
    )
    .await;
    let code = code["code"].as_str().unwrap().to_string();
    // Lower case and spaces are accepted.
    let typed = code.to_lowercase().replace('-', " ");
    let (st, first) = call(
        &fx.app,
        agent_req(
            "POST",
            "/api/agent/v1/pair",
            None,
            &fx.tenant,
            Some(json!({"code": typed})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{first}");
    let token = first["token"].as_str().unwrap().to_string();

    // The same code twice: refused.
    let (st, _) = call(
        &fx.app,
        agent_req(
            "POST",
            "/api/agent/v1/pair",
            None,
            &fx.tenant,
            Some(json!({"code": code})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // The credential on another workspace's address: refused.
    let (st, _) = call(
        &fx.app,
        agent_req(
            "POST",
            "/api/agent/v1/heartbeat",
            Some(&token),
            "some-other-workspace",
            Some(json!({})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // The credential is not a user session: staff routes refuse it.
    let (st, _) = call(&fx.app, staff("GET", "/api/invoices", &token, None)).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // A tampered secret: refused.
    let bad = format!(
        "{}{}",
        &token[..token.len() - 1],
        if token.ends_with('0') { "1" } else { "0" }
    );
    let (st, _) = call(
        &fx.app,
        agent_req(
            "POST",
            "/api/agent/v1/heartbeat",
            Some(&bad),
            &fx.tenant,
            Some(json!({})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Only hashes are stored.
    let stored: String =
        sqlx::query_scalar("SELECT secret_sha256 FROM accounting_agents WHERE tenant_id = $1")
            .bind(&fx.tenant)
            .fetch_one(&p)
            .await
            .unwrap();
    assert!(!token.contains(&stored));
}

#[tokio::test]
async fn invoices_flow_to_tally_once_and_uninstall_revokes_the_pc() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    setup(&fx, &p).await;
    enable_addon(&fx, &p).await;
    sqlx::query("UPDATE clients SET gst_tax_id = '27ABCDE1234F1Z5' WHERE id = $1")
        .bind(&fx.client)
        .execute(&p)
        .await
        .unwrap();
    let token = pair_new(&fx).await;
    let hb = |t: &str| {
        agent_req(
            "POST",
            "/api/agent/v1/heartbeat",
            Some(t),
            &fx.tenant,
            Some(
                json!({"agentVersion": "0.1.0", "tallyReachable": true, "companies": ["Acme Logistics"]}),
            ),
        )
    };
    let (st, v) = call(&fx.app, hb(&token)).await;
    assert_eq!(st, StatusCode::OK, "{v}");

    // The agent uploads Tally's ledgers; the admin maps them.
    let (st, _) = call(
        &fx.app,
        agent_req(
            "PUT",
            "/api/agent/v1/tally-ledgers",
            Some(&token),
            &fx.tenant,
            Some(json!({"companyName": "Acme Logistics", "ledgers": [{"name": "Freight Income", "parent": "Sales Accounts"}]})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let (st, v) = call(
        &fx.app,
        staff(
            "PUT",
            "/api/integrations/tally-agent/companies",
            &fx.token,
            Some(
                json!({"companies": [{"companyName": "Acme Logistics", "isDefault": true,
                "mapping": {"salesLedger": "Freight Income", "stateCode": "33"}}]}),
            ),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");

    // Manual send, twice: one queue entry.
    let inv = invoice(&fx, &p, 1, &fx.client).await;
    for _ in 0..2 {
        let (st, v) = call(
            &fx.app,
            staff(
                "POST",
                &format!("/api/integrations/accounting/sync/invoices/{inv}"),
                &fx.token,
                None,
            ),
        )
        .await;
        assert!(st.is_success(), "{v}");
    }
    let jobs = |t: &str| {
        agent_req(
            "GET",
            "/api/agent/v1/jobs?wait=0",
            Some(t),
            &fx.tenant,
            None,
        )
    };
    let (st, v) = call(&fx.app, jobs(&token)).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let list = v["jobs"].as_array().unwrap();
    assert_eq!(list.len(), 1, "{v}");
    let job = &list[0];
    let xml = job["xml"].as_str().unwrap();
    assert!(xml.contains("<SVCURRENTCOMPANY>Acme Logistics</SVCURRENTCOMPANY>"));
    assert!(xml.contains("<LEDGERNAME>Freight Income</LEDGERNAME>"));
    // Client in Maharashtra (27), company in Tamil Nadu (33): IGST.
    assert!(xml.contains("<LEDGERNAME>IGST</LEDGERNAME>"));
    assert!(xml.contains("<AMOUNT>-1180.00</AMOUNT>"));

    // Leased: a second poll gets nothing.
    let (_, v) = call(&fx.app, jobs(&token)).await;
    assert_eq!(v["jobs"].as_array().unwrap().len(), 0);

    // A second PC cannot take this company's work.
    let other = pair_new(&fx).await;
    let inv2 = invoice(&fx, &p, 2, &fx.client).await;
    call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/integrations/accounting/sync/invoices/{inv2}"),
            &fx.token,
            None,
        ),
    )
    .await;
    let (_, v) = call(&fx.app, jobs(&other)).await;
    assert_eq!(v["jobs"].as_array().unwrap().len(), 0, "{v}");

    // Tally accepts the first voucher.
    let job_id = job["jobId"].as_str().unwrap();
    let result = |t: &str, id: &str, body: Value| {
        agent_req(
            "POST",
            &format!("/api/agent/v1/jobs/{id}/result"),
            Some(t),
            &fx.tenant,
            Some(body),
        )
    };
    let (st, v) = call(
        &fx.app,
        result(&token, job_id, json!({"outcome": "posted", "reply": {"created": 1, "altered": 1, "errors": 0, "exceptions": 0, "lastVoucherId": "4521", "messages": []}})),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let remote: String = sqlx::query_scalar(
        "SELECT remote_id FROM accounting_remote_ids WHERE tenant_id = $1 AND provider = 'tally_agent' AND local_id = $2",
    )
    .bind(&fx.tenant)
    .bind(&inv)
    .fetch_one(&p)
    .await
    .unwrap();
    assert_eq!(remote, "4521");

    // Tally rejects the second one: failed with Tally's own words, no silent retry.
    let (_, v) = call(&fx.app, jobs(&token)).await;
    let j2 = v["jobs"][0]["jobId"].as_str().unwrap().to_string();
    call(
        &fx.app,
        result(&token, &j2, json!({"outcome": "posted", "reply": {"created": 0, "altered": 0, "errors": 1, "exceptions": 0, "messages": ["Ledger 'IGST' does not exist!"]}})),
    )
    .await;
    let (_, ov) = call(
        &fx.app,
        staff("GET", "/api/integrations/tally-agent", &fx.token, None),
    )
    .await;
    assert_eq!(ov["queue"]["failed"], 1, "{ov}");
    assert_eq!(
        ov["failedJobs"][0]["error"],
        "Ledger 'IGST' does not exist!"
    );
    let (_, v) = call(&fx.app, jobs(&token)).await;
    assert_eq!(v["jobs"].as_array().unwrap().len(), 0);

    // A later "paid" trigger for the first invoice never posts it again.
    sqlx::query(
        r#"INSERT INTO accounting_sync_outbox (id, tenant_id, event, entity_type, entity_id, idempotency_key, status, attempts, provider)
           VALUES ($1, $2, 'payment.create', 'invoice', $3, $4, 'pending', 0, 'tally_agent')"#,
    )
    .bind(format!("aob_paid_{}", fx.tag))
    .bind(&fx.tenant)
    .bind(&inv)
    .bind(format!("{}:paid:{}", fx.tenant, fx.tag))
    .execute(&p)
    .await
    .unwrap();
    let (_, v) = call(&fx.app, jobs(&token)).await;
    assert_eq!(v["jobs"].as_array().unwrap().len(), 0, "{v}");
    let st: String = sqlx::query_scalar("SELECT status FROM accounting_sync_outbox WHERE id = $1")
        .bind(format!("aob_paid_{}", fx.tag))
        .fetch_one(&p)
        .await
        .unwrap();
    assert_eq!(st, "delivered");

    // Uninstall: the credential stops working at once.
    let (st, _) = call(
        &fx.app,
        agent_req(
            "POST",
            "/api/agent/v1/unpair",
            Some(&token),
            &fx.tenant,
            Some(json!({})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let (st, _) = call(&fx.app, hb(&token)).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
    // Its company is free for the other PC now.
    let sender: Option<String> = sqlx::query_scalar(
        "SELECT sender_agent_id FROM accounting_tally_companies WHERE tenant_id = $1",
    )
    .bind(&fx.tenant)
    .fetch_one(&p)
    .await
    .unwrap();
    assert!(sender.is_none());
}
