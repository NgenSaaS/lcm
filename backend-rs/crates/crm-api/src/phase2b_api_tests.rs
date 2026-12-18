//! Customs partner, enquiry compliance, accounting connect and exports — HTTP tests on real
//! Postgres (RLS enforced).

use crate::automation_api_tests::{call, fixture, pool, staff, Fx};
use crate::state::AppState;
use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use http_body_util::BodyExt;
use lcm_auth::create_access_token;
use serde_json::{json, Value};
use tower::ServiceExt;
use uuid::Uuid;

async fn admin(fx: &Fx) -> String {
    let p = pool().await.unwrap();
    let id = format!("u_adm_{}", Uuid::new_v4().simple());
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user, is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,'Admin','admin','x',true,false,false,NOW())"#,
    )
    .bind(&id)
    .bind(&fx.tenant)
    .bind(format!("{id}@x.test"))
    .execute(&p)
    .await
    .unwrap();
    create_access_token(&AppState::for_tests(p).auth, &id, Some(&fx.tenant)).unwrap()
}

async fn seed_enquiry(fx: &Fx) -> String {
    let p = pool().await.unwrap();
    let id = format!("enq_{}", Uuid::new_v4().simple());
    sqlx::query(
        r#"INSERT INTO enquiries (id, tenant_id, enquiry_id, client_id, service_type_code, shipment_type_code,
               dangerous_goods, un_number, commodity_description, customer_company_name)
           VALUES ($1,$2,'ENQ-77',$3,'air','export',true,'UN1263','Paint','Acme Exports')"#,
    )
    .bind(&id)
    .bind(&fx.tenant)
    .bind(&fx.client)
    .execute(&p)
    .await
    .unwrap();
    id
}

async fn raw(fx: &Fx, req: Request<Body>) -> (StatusCode, axum::http::HeaderMap, Vec<u8>) {
    let res = fx.app.clone().oneshot(req).await.unwrap();
    let (st, h) = (res.status(), res.headers().clone());
    (
        st,
        h,
        res.into_body().collect().await.unwrap().to_bytes().to_vec(),
    )
}

#[tokio::test]
async fn customs_jobs_settings_handoff_and_partner_webhook() {
    let Some(fx) = fixture().await else { return };
    let adm = admin(&fx).await;
    let enq = seed_enquiry(&fx).await;

    // Settings: private / metadata URLs are refused; sales cannot change settings.
    let (st, _) = call(
        &fx.app,
        staff(
            "PUT",
            "/api/integrations/customs/settings",
            &fx.token,
            Some(json!({"provider": "manual"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (st, v) = call(
        &fx.app,
        staff("PUT", "/api/integrations/customs/settings", &adm, Some(json!({"provider": "generic_webhook", "handoffUrl": "http://169.254.169.254/latest"}))),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST, "{v}");
    assert!(v["detail"]
        .as_str()
        .unwrap()
        .contains("private or internal"));
    let (st, v) = call(
        &fx.app,
        staff(
            "PUT",
            "/api/integrations/customs/settings",
            &adm,
            Some(json!({"provider": "manual", "portalUrlTemplate": "https://cha.example/jobs/{jobId}", "webhookSecret": "partner-shared-secret"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["webhookSecretConfigured"], true);

    // Create from the enquiry: direction and client copied.
    let (st, job) = call(
        &fx.app,
        staff(
            "POST",
            "/api/integrations/customs/jobs",
            &fx.token,
            Some(json!({"enquiryId": enq})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{job}");
    assert_eq!(job["direction"], "export");
    assert_eq!(job["clientId"], fx.client);
    let id = job["id"].as_str().unwrap().to_string();
    assert_eq!(job["portalUrl"], format!("https://cha.example/jobs/{id}"));
    let (_, list) = call(
        &fx.app,
        staff("GET", "/api/integrations/customs/jobs", &fx.token, None),
    )
    .await;
    assert_eq!(list["total"], 1);

    let (st, v) = call(
        &fx.app,
        staff(
            "PATCH",
            &format!("/api/integrations/customs/jobs/{id}"),
            &fx.token,
            Some(json!({"billOfEntryNo": "BE-1", "status": "bogus"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST, "{v}");
    let (st, v) = call(
        &fx.app,
        staff("PATCH", &format!("/api/integrations/customs/jobs/{id}"), &fx.token, Some(json!({"shippingBillNo": "SB-9", "docChecklist": [{"code": "awb", "label": "AWB", "attached": true}]}))),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["shippingBillNo"], "SB-9");
    assert_eq!(v["docChecklist"][0]["attached"], true);

    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/integrations/customs/jobs/{id}/handoff"),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["job"]["status"], "handed_off");
    assert_eq!(v["handoff"]["delivered"], false);
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/integrations/customs/jobs/{id}/handoff"),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT, "only drafts are handed off");

    // Partner callback: bad signature refused, good one updates status + history.
    let body =
        json!({"tenantId": fx.tenant, "jobId": id, "status": "cleared", "billOfEntryNo": "BE-55"})
            .to_string();
    let ts = chrono::Utc::now().timestamp();
    let sig = |secret: &str| {
        use hmac::{Hmac, Mac};
        let mut m = Hmac::<sha2::Sha256>::new_from_slice(secret.as_bytes()).unwrap();
        m.update(format!("{ts}.").as_bytes());
        m.update(body.as_bytes());
        format!("v1={}", hex::encode(m.finalize().into_bytes()))
    };
    let hook = |s: String| {
        Request::builder()
            .method("POST")
            .uri("/api/integrations/customs/webhooks/manual")
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-lcm-timestamp", ts.to_string())
            .header("x-lcm-signature", s)
            .body(Body::from(body.clone()))
            .unwrap()
    };
    assert_eq!(
        call(&fx.app, hook(sig("wrong"))).await.0,
        StatusCode::UNAUTHORIZED
    );
    let (st, v) = call(&fx.app, hook(sig("partner-shared-secret"))).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (_, job) = call(
        &fx.app,
        staff(
            "GET",
            &format!("/api/integrations/customs/jobs/{id}"),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(job["status"], "cleared");
    assert_eq!(job["billOfEntryNo"], "BE-55");
    assert_eq!(job["statusHistory"].as_array().unwrap().len(), 3);

    // Isolation.
    let other = fixture().await.unwrap();
    let (st, _) = call(
        &other.app,
        staff(
            "GET",
            &format!("/api/integrations/customs/jobs/{id}"),
            &other.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn enquiry_compliance_readiness_and_checklist() {
    let Some(fx) = fixture().await else { return };
    let enq = seed_enquiry(&fx).await;
    let (st, r) = call(
        &fx.app,
        staff(
            "GET",
            &format!("/api/compliance/enquiries/{enq}/readiness"),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{r}");
    assert_eq!(
        (
            r["direction"].as_str(),
            r["mode"].as_str(),
            r["dangerousGoods"].as_bool()
        ),
        (Some("export"), Some("air"), Some(true))
    );
    let gaps = r["gaps"].to_string();
    assert!(
        gaps.contains("HS code") && gaps.contains("IMO") && !gaps.contains("UN number"),
        "{gaps}"
    );

    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/compliance/enquiries/{enq}/apply-checklist"),
            &fx.token,
            Some(json!({})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let job = v["job"]["id"].as_str().unwrap().to_string();
    assert!(v["job"]["docChecklist"]
        .as_array()
        .unwrap()
        .iter()
        .any(|d| d["code"] == "awb"));
    // Tick one document, re-apply: same job, tick kept.
    call(
        &fx.app,
        staff(
            "PATCH",
            &format!("/api/integrations/customs/jobs/{job}"),
            &fx.token,
            Some(json!({"docChecklist": [{"code": "awb", "attached": true}]})),
        ),
    )
    .await;
    let (_, v) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/compliance/enquiries/{enq}/apply-checklist"),
            &fx.token,
            Some(json!({})),
        ),
    )
    .await;
    assert_eq!(v["job"]["id"], job);
    let awb = v["job"]["docChecklist"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["code"] == "awb")
        .cloned()
        .unwrap();
    assert_eq!(awb["attached"], true);

    let other = fixture().await.unwrap();
    let (st, _) = call(
        &other.app,
        staff(
            "GET",
            &format!("/api/compliance/enquiries/{enq}/readiness"),
            &other.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn gl_csv_and_tally_exports() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    for (n, status) in [("INV-A", "Paid"), ("INV-B", "Pending")] {
        let id = format!("inv_{}", Uuid::new_v4().simple());
        sqlx::query("INSERT INTO invoices (id, tenant_id, invoice_id, client_id, currency_code, payment_status_code) VALUES ($1,$2,$3,$4,'INR',$5)")
            .bind(&id)
            .bind(&fx.tenant)
            .bind(n)
            .bind(&fx.client)
            .bind(status)
            .execute(&p)
            .await
            .unwrap();
        sqlx::query("INSERT INTO invoice_items (id, tenant_id, invoice_id, name, quantity, price, tax_percent, position) VALUES ($1,$2,$3,'Freight',2,500,18,0)")
            .bind(format!("ii_{}", Uuid::new_v4().simple()))
            .bind(&fx.tenant)
            .bind(&id)
            .execute(&p)
            .await
            .unwrap();
    }
    let (st, h, body) = raw(
        &fx,
        staff(
            "GET",
            "/api/invoices/export/gl.csv?paid=paid",
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert!(h[header::CONTENT_TYPE]
        .to_str()
        .unwrap()
        .starts_with("text/csv"));
    let csv = String::from_utf8(body).unwrap();
    assert!(
        csv.contains("INV-A") && !csv.contains("INV-B"),
        "paid filter"
    );
    assert!(csv.contains("1180.00,0.00") && csv.contains("0.00,180.00"));
    let (st, _, _) = raw(
        &fx,
        staff(
            "GET",
            "/api/invoices/export/gl.csv?dateFrom=yesterday",
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);

    let (st, _, body) = raw(
        &fx,
        staff(
            "GET",
            "/api/integrations/accounting/tally/export.zip",
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(body)).unwrap();
    let mut v = String::new();
    std::io::Read::read_to_string(&mut zip.by_name("2-sales-vouchers.xml").unwrap(), &mut v)
        .unwrap();
    assert_eq!(v.matches("<VOUCHER ").count(), 2);
    assert!(v.contains("Acme Exports"));

    let other = fixture().await.unwrap();
    let (_, _, body) = raw(
        &other,
        staff("GET", "/api/invoices/export/gl.csv", &other.token, None),
    )
    .await;
    assert!(
        !String::from_utf8(body).unwrap().contains("INV-A"),
        "other tenants export nothing of ours"
    );
}

#[tokio::test]
async fn accounting_oauth_state_is_verified_and_quickbooks_connects() {
    let Some(fx) = fixture().await else { return };
    let adm = admin(&fx).await;
    // Fake Intuit token endpoint.
    let fake = axum::Router::new().route(
        "/token",
        axum::routing::post(|| async {
            axum::Json(json!({"access_token": "qbo-access", "refresh_token": "qbo-refresh"}))
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let token_url = format!("http://{}/token", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, fake).await.unwrap() });
    std::env::set_var("QBO_CLIENT_ID", "cid");
    std::env::set_var("QBO_CLIENT_SECRET", "csecret");
    std::env::set_var(
        "QBO_REDIRECT_URI",
        "https://app.example/api/integrations/accounting/oauth/quickbooks/callback",
    );
    std::env::set_var("QBO_TOKEN_URL", &token_url);
    std::env::set_var(
        "SETTINGS_ENCRYPTION_KEY",
        "test-settings-encryption-key-0123456789",
    );

    let (st, _) = call(
        &fx.app,
        staff(
            "GET",
            "/api/integrations/accounting/oauth/quickbooks/start",
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN, "sales cannot connect books");
    let (st, v) = call(
        &fx.app,
        staff(
            "GET",
            "/api/integrations/accounting/oauth/quickbooks/start",
            &adm,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert!(v["url"]
        .as_str()
        .unwrap()
        .starts_with("https://appcenter.intuit.com/connect/oauth2?client_id=cid"));
    let state = v["state"].as_str().unwrap().to_string();

    // A forged state naming this tenant (the old Xero hole) is rejected.
    let forged = format!(
        "{}:quickbooks:n:{}:deadbeef",
        fx.tenant,
        chrono::Utc::now().timestamp()
    );
    let cb = |s: &str| {
        Request::builder()
            .uri(format!(
                "/api/integrations/accounting/oauth/quickbooks/callback?code=abc&realmId=9130&state={}",
                urlencoding::encode(s)
            ))
            .body(Body::empty())
            .unwrap()
    };
    let (st, h, _) = raw(&fx, cb(&forged)).await;
    assert_eq!(st, StatusCode::TEMPORARY_REDIRECT);
    assert!(h[header::LOCATION]
        .to_str()
        .unwrap()
        .ends_with("connected=0"));
    let xero_forged = Request::builder()
        .uri(format!(
            "/api/integrations/accounting/oauth/xero/callback?code=abc&state={}",
            urlencoding::encode(&forged.replace("quickbooks", "xero"))
        ))
        .body(Body::empty())
        .unwrap();
    let (_, h, _) = raw(&fx, xero_forged).await;
    assert!(
        h[header::LOCATION]
            .to_str()
            .unwrap()
            .ends_with("connected=0"),
        "xero callback now verifies state too"
    );

    let (_, h, _) = raw(&fx, cb(&state)).await;
    assert!(h[header::LOCATION]
        .to_str()
        .unwrap()
        .ends_with("connected=1"));
    let p = pool().await.unwrap();
    let (provider, realm, tok): (String, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT provider, realm_id, access_token_encrypted FROM accounting_sync_settings WHERE tenant_id = $1",
    )
    .bind(&fx.tenant)
    .fetch_one(&p)
    .await
    .unwrap();
    assert_eq!(
        (provider.as_str(), realm.as_deref()),
        ("quickbooks", Some("9130"))
    );
    assert!(
        tok.unwrap().starts_with("enc:rs1:"),
        "token encrypted at rest"
    );

    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            "/api/integrations/accounting/oauth/quickbooks/disconnect",
            &adm,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let tok: Option<String> = sqlx::query_scalar(
        "SELECT access_token_encrypted FROM accounting_sync_settings WHERE tenant_id = $1",
    )
    .bind(&fx.tenant)
    .fetch_one(&p)
    .await
    .unwrap();
    assert!(tok.is_none());
    for k in [
        "QBO_CLIENT_ID",
        "QBO_CLIENT_SECRET",
        "QBO_REDIRECT_URI",
        "QBO_TOKEN_URL",
    ] {
        std::env::remove_var(k);
    }
    let _: Value = json!(null);
}
