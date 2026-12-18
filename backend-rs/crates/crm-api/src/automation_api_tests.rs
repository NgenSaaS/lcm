//! End-to-end HTTP tests for the enquiry-automation API (ADR-0003): channel registration and
//! inbound verification, signed internal identity resolution, idempotent draft creation, the
//! sales inbox and manual approval. Real Postgres (RLS enforced); skips without DATABASE_URL
//! unless LCM_REQUIRE_DB_TESTS=1.

use crate::middleware_layer::CsrfLayer;
use crate::state::AppState;
use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use axum::Router;
use http_body_util::BodyExt;
use lcm_auth::{create_access_token, service_auth};
use serde_json::{json, Value};
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;

pub(crate) const SECRET: &str = "test-internal-api-secret-0123456789abcdef";

pub(crate) async fn pool() -> Option<PgPool> {
    let required = std::env::var("LCM_REQUIRE_DB_TESTS").ok().as_deref() == Some("1");
    let url = std::env::var("DATABASE_URL").ok().filter(|s| !s.is_empty());
    let Some(url) = url else {
        assert!(!required, "DATABASE_URL unset");
        return None;
    };
    let pool = PgPool::connect(&url).await.ok();
    assert!(pool.is_some() || !required, "Postgres unreachable");
    let pool = pool?;
    let ready: bool = sqlx::query_scalar("SELECT to_regclass('public.sales_channels') IS NOT NULL")
        .fetch_one(&pool)
        .await
        .unwrap_or(false);
    assert!(ready || !required, "migrations missing");
    ready.then_some(pool)
}

pub(crate) struct Fx {
    pub app: Router,
    pub tenant: String,
    pub user: String,
    pub token: String,
    pub client: String,
    pub tag: String,
}

pub(crate) async fn fixture() -> Option<Fx> {
    let pool = pool().await?;
    std::env::set_var("INTERNAL_API_SECRET", SECRET);
    let state = AppState::for_tests(pool.clone());
    let tag = Uuid::new_v4().simple().to_string()[..10].to_string();
    let tenant = format!("t_auto_{tag}");
    let user = format!("u_auto_{tag}");
    let client = format!("c_auto_{tag}");
    sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$1,$1,NOW())")
        .bind(&tenant)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,'John Sales','sales','x',false,false,false,NOW())"#,
    )
    .bind(&user)
    .bind(&tenant)
    .bind(format!("{user}@auto.test"))
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        r#"INSERT INTO clients (id, tenant_id, client_name, company_name, email, phone, status, created_at)
           VALUES ($1,$2,'Acme Exports','Acme Exports','x@unused.test','+10000000001','Active',NOW())"#,
    )
    .bind(&client)
    .bind(&tenant)
    .execute(&pool)
    .await
    .unwrap();
    let token = create_access_token(&state.auth, &user, Some(&tenant)).unwrap();
    let app = crate::routes::router().layer(CsrfLayer).with_state(state);
    Some(Fx {
        app,
        tenant,
        user,
        token,
        client,
        tag,
    })
}

pub(crate) async fn call(app: &Router, req: Request<Body>) -> (StatusCode, Value) {
    let res = app.clone().oneshot(req).await.unwrap();
    let st = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (st, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

pub(crate) fn staff(method: &str, path: &str, token: &str, body: Option<Value>) -> Request<Body> {
    let b = Request::builder()
        .method(method)
        .uri(path)
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(header::CONTENT_TYPE, "application/json");
    b.body(body.map(|v| Body::from(v.to_string())).unwrap_or_default())
        .unwrap()
}

fn signed(method: &str, path: &str, body: Option<Value>) -> Request<Body> {
    let bytes = body.map(|v| v.to_string().into_bytes()).unwrap_or_default();
    let ts = chrono::Utc::now().timestamp();
    let sig = service_auth::sign(SECRET, ts, method, path, &bytes);
    Request::builder()
        .method(method)
        .uri(path)
        .header(header::CONTENT_TYPE, "application/json")
        .header(service_auth::TIMESTAMP_HEADER, ts.to_string())
        .header(service_auth::SIGNATURE_HEADER, sig)
        .body(Body::from(bytes))
        .unwrap()
}

#[tokio::test]
async fn full_inbound_to_enquiry_flow() {
    let Some(fx) = fixture().await else { return };
    let inbox = format!("john.{}@forwarder.test", fx.tag);

    // 1. Sales member registers their official inbox → pending + verification code.
    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            "/api/me/channels",
            &fx.token,
            Some(json!({"channel": "email", "identifier": format!("John <{}>", inbox.to_uppercase())})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{v}");
    assert_eq!(v["identifier"], inbox);
    let code = v["verification"]["code"].as_str().unwrap().to_string();

    // Not monitored until verified: messages to it are not processed.
    let resolve = json!({"channel": "email", "recipient": inbox, "sender": "ops@acme-buyer.test"});
    let (_, v) = call(
        &fx.app,
        signed(
            "POST",
            "/internal/v1/identity/resolve",
            Some(resolve.clone()),
        ),
    )
    .await;
    assert_eq!(v["decision"], "recipient_not_monitored");

    // 2. Inbound proof: a message containing the code arrives at the inbox.
    let (_, v) = call(
        &fx.app,
        signed(
            "POST",
            "/internal/v1/channels/verify-inbound",
            Some(json!({"channel": "email", "recipient": inbox, "text": format!("Verifying {code}")})),
        ),
    )
    .await;
    assert_eq!(v["verified"], true, "{v}");

    // 3. Unknown senders never create drafts; registered client contacts are accepted.
    let (_, v) = call(
        &fx.app,
        signed(
            "POST",
            "/internal/v1/identity/resolve",
            Some(resolve.clone()),
        ),
    )
    .await;
    assert_eq!(v["decision"], "unknown_sender");
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/clients/{}/contact-identifiers", fx.client),
            &fx.token,
            Some(json!({"kind": "email", "identifier": "Ops <OPS@acme-buyer.test>", "contactName": "Ops desk"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    let (_, v) = call(
        &fx.app,
        signed("POST", "/internal/v1/identity/resolve", Some(resolve)),
    )
    .await;
    assert_eq!(v["decision"], "accept", "{v}");
    assert_eq!(v["clientId"], fx.client);
    assert_eq!(v["salesUserId"], fx.user);
    assert_eq!(v["tenantId"], fx.tenant);

    // 4. Draft creation is idempotent on the source message id.
    let draft = json!({
        "tenantId": fx.tenant, "salesUserId": fx.user, "clientId": fx.client,
        "contactIdentifierId": v["contactIdentifierId"], "channel": "email",
        "sourceRef": format!("msg_{}", fx.tag), "classification": "NEW_FREIGHT_ENQUIRY",
        "confidence": 0.93,
        "extracted": {
            "origin": "Chennai", "destination": "Hamburg", "transportMode": "sea",
            "loadType": "FCL", "containerType": "40HC", "containerQuantity": 1,
            "commodity": "Cotton yarn", "incoterms": "FOB", "summary": "1x40HC Chennai to Hamburg"
        }
    });
    let (st, v) = call(
        &fx.app,
        signed("POST", "/internal/v1/enquiry-drafts", Some(draft.clone())),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{v}");
    assert_eq!(v["status"], "PENDING_REVIEW");
    assert_eq!(v["missingFields"], json!([]));
    let draft_id = v["draftId"].as_str().unwrap().to_string();
    let (st, v) = call(
        &fx.app,
        signed("POST", "/internal/v1/enquiry-drafts", Some(draft)),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(
        (v["created"].clone(), v["draftId"].as_str()),
        (json!(false), Some(draft_id.as_str()))
    );

    // 5. The sales member sees it in their inbox and has a notification.
    let (_, v) = call(
        &fx.app,
        staff(
            "GET",
            "/api/automation/drafts?bucket=pending",
            &fx.token,
            None,
        ),
    )
    .await;
    assert!(v["items"]
        .as_array()
        .unwrap()
        .iter()
        .any(|d| d["id"] == draft_id.as_str()));
    let (_, v) = call(
        &fx.app,
        staff("GET", "/api/notifications?unread=true", &fx.token, None),
    )
    .await;
    assert!(v["unread"].as_i64().unwrap() >= 1);

    // 6. Manual approval creates the enquiry via the CRM write path.
    let (_, detail) = call(
        &fx.app,
        staff(
            "GET",
            &format!("/api/automation/drafts/{draft_id}"),
            &fx.token,
            None,
        ),
    )
    .await;
    let version = detail["version"].as_i64().unwrap();
    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/automation/drafts/{draft_id}/approve"),
            &fx.token,
            Some(json!({"version": version})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let enquiry_id = v["enquiryId"].as_str().unwrap().to_string();
    let (st, e) = call(
        &fx.app,
        staff(
            "GET",
            &format!("/api/enquiries/{enquiry_id}"),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(e["clientId"], fx.client, "{e}");

    // Approving again is a conflict, never a second enquiry.
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/automation/drafts/{draft_id}/approve"),
            &fx.token,
            Some(json!({})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);
}

#[tokio::test]
async fn internal_api_rejects_unsigned_and_tampered_requests() {
    let Some(fx) = fixture().await else { return };
    let body = json!({"channel": "email", "recipient": "a@b.test", "sender": "c@d.test"});
    let unsigned = Request::builder()
        .method("POST")
        .uri("/internal/v1/identity/resolve")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let (st, _) = call(&fx.app, unsigned).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Signature over a different body.
    let ts = chrono::Utc::now().timestamp();
    let sig = service_auth::sign(SECRET, ts, "POST", "/internal/v1/identity/resolve", b"{}");
    let tampered = Request::builder()
        .method("POST")
        .uri("/internal/v1/identity/resolve")
        .header(service_auth::TIMESTAMP_HEADER, ts.to_string())
        .header(service_auth::SIGNATURE_HEADER, sig)
        .body(Body::from(body.to_string()))
        .unwrap();
    let (st, _) = call(&fx.app, tampered).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn channel_identifiers_cannot_be_claimed_twice() {
    let Some(fx) = fixture().await else { return };
    let num = format!(
        "+9198{}",
        fx.tag
            .chars()
            .filter(|c| c.is_ascii_digit())
            .chain("12345678".chars())
            .take(8)
            .collect::<String>()
    );
    let body = json!({"channel": "whatsapp", "identifier": num});
    let (st, _) = call(
        &fx.app,
        staff("POST", "/api/me/channels", &fx.token, Some(body.clone())),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    let (st, v) = call(
        &fx.app,
        staff("POST", "/api/me/channels", &fx.token, Some(body)),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT, "{v}");
}

#[tokio::test]
async fn sales_members_only_see_their_own_drafts() {
    let Some(fx) = fixture().await else { return };
    let pool = pool().await.unwrap();
    let other = format!("u_other_{}", fx.tag);
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,'Other','sales','x',false,false,false,NOW())"#,
    )
    .bind(&other)
    .bind(&fx.tenant)
    .bind(format!("{other}@auto.test"))
    .execute(&pool)
    .await
    .unwrap();
    let id = format!("edft_other_{}", fx.tag);
    sqlx::query(
        r#"INSERT INTO enquiry_drafts (id, tenant_id, status, sales_user_id, client_id, classification, confidence)
           VALUES ($1,$2,'PENDING_REVIEW',$3,$4,'NEW_FREIGHT_ENQUIRY',0.9)"#,
    )
    .bind(&id)
    .bind(&fx.tenant)
    .bind(&other)
    .bind(&fx.client)
    .execute(&pool)
    .await
    .unwrap();
    let (_, v) = call(
        &fx.app,
        staff(
            "GET",
            "/api/automation/drafts?bucket=pending",
            &fx.token,
            None,
        ),
    )
    .await;
    assert!(!v["items"]
        .as_array()
        .unwrap()
        .iter()
        .any(|d| d["id"] == id.as_str()));
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/automation/drafts/{id}/reject"),
            &fx.token,
            Some(json!({})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);
}

/// A suspected duplicate is shown to the reviewer to resolve: it can be rejected (and approved
/// when the match was wrong). Previously every action on it returned 409 "changed by someone else".
#[tokio::test]
async fn duplicate_drafts_can_be_resolved_by_a_reviewer() {
    let Some(fx) = fixture().await else { return };
    let pool = pool().await.unwrap();
    let original = format!("edft_orig_{}", fx.tag);
    let copy = format!("edft_dup_{}", fx.tag);
    let other = format!("edft_dup2_{}", fx.tag);
    for (id, st, dup_of) in [
        (&original, "APPROVED", None),
        (&copy, "DUPLICATE", Some(&original)),
        (&other, "DUPLICATE", Some(&original)),
    ] {
        sqlx::query(
            r#"INSERT INTO enquiry_drafts (id, tenant_id, status, sales_user_id, client_id, classification,
                   confidence, duplicate_of_draft_id, extracted_json, channel)
               VALUES ($1,$2,$3,$4,$5,'QUOTATION_REQUEST',0.93,$6,$7,'email')"#,
        )
        .bind(id)
        .bind(&fx.tenant)
        .bind(st)
        .bind(&fx.user)
        .bind(&fx.client)
        .bind(dup_of)
        .bind(json!({"origin": "Chennai", "destination": "Hamburg", "transportMode": "sea",
                     "commodity": "cotton yarn", "containerQuantity": 2, "containerType": "40HC"}))
        .execute(&pool)
        .await
        .unwrap();
    }

    // Reject the copy with the current version.
    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/automation/drafts/{copy}/reject"),
            &fx.token,
            Some(json!({"version": 1, "reason": "same shipment"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let status: String = sqlx::query_scalar("SELECT status FROM enquiry_drafts WHERE id = $1")
        .bind(&copy)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(status, "REJECTED");

    // A stale version is still a conflict.
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/automation/drafts/{other}/reject"),
            &fx.token,
            Some(json!({"version": 7})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);

    // A wrong match can be approved by the reviewer, creating exactly one enquiry.
    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/automation/drafts/{other}/approve"),
            &fx.token,
            Some(json!({"version": 1})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert!(v["enquiryId"].as_str().is_some_and(|s| !s.is_empty()));
    // Approved drafts get a reference number from the server like any other enquiry.
    let no: Option<String> = sqlx::query_scalar("SELECT enquiry_id FROM enquiries WHERE id = $1")
        .bind(v["enquiryId"].as_str().unwrap())
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(
        no.is_some_and(|n| n.starts_with("ENQ-")),
        "approved draft has a number"
    );

    // Finished drafts stay closed.
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/automation/drafts/{original}/reject"),
            &fx.token,
            Some(json!({})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);
}
