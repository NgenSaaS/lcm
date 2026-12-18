//! HTTP tests for the endpoints added in phase 2a: e-mail templates, NPS, team invites, send via
//! Brevo, self-serve sign-up, platform tenant edit/export and import rejections. Real Postgres
//! with RLS enforced; Brevo is a local fake that records what would have been sent.

use crate::automation_api_tests::{call, fixture, pool, staff, Fx};
use crate::state::AppState;
use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use axum::routing::post;
use http_body_util::BodyExt;
use lcm_auth::create_access_token;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tower::ServiceExt;
use uuid::Uuid;

async fn user(fx: &Fx, role: &str, super_user: bool, platform: bool) -> (String, String) {
    let p = pool().await.unwrap();
    let id = format!("u_{}_{}", role, Uuid::new_v4().simple());
    let email = format!("{id}@ws.test");
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,$4,$5,'x',$6,$7,false,NOW())"#,
    )
    .bind(&id)
    .bind(&fx.tenant)
    .bind(&email)
    .bind(format!("Test {role}"))
    .bind(role)
    .bind(super_user)
    .bind(platform)
    .execute(&p)
    .await
    .unwrap();
    let state = AppState::for_tests(p);
    let token = create_access_token(&state.auth, &id, Some(&fx.tenant)).unwrap();
    (id, token)
}

fn public(method: &str, path: &str, body: Value) -> Request<Body> {
    Request::builder()
        .method(method)
        .uri(path)
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap()
}

#[tokio::test]
async fn email_templates_crud_defaults_and_isolation() {
    let Some(fx) = fixture().await else { return };
    let (_, admin) = user(&fx, "admin", true, false).await;
    let t = |n: &str, default: bool| {
        json!({"name": n, "category": "client_email", "subjectTemplate": "Hi {{client}}",
               "bodyHtmlTemplate": "<p>Body</p>", "isDefault": default,
               "branding": {"accentColor": "#123456", "companyName": "Acme"}})
    };
    // Sales cannot manage templates.
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            "/api/email-templates",
            &fx.token,
            Some(t("x", false)),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    let (st, a) = call(
        &fx.app,
        staff("POST", "/api/email-templates", &admin, Some(t("A", true))),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{a}");
    assert_eq!(a["branding"]["accentColor"], "#123456");
    let (_, b) = call(
        &fx.app,
        staff("POST", "/api/email-templates", &admin, Some(t("B", true))),
    )
    .await;
    let a_id = a["id"].as_str().unwrap().to_string();
    let b_id = b["id"].as_str().unwrap().to_string();

    let (st, list) = call(
        &fx.app,
        staff("GET", "/api/email-templates", &fx.token, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let items = list["items"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    let def = |id: &str| {
        items.iter().find(|x| x["id"] == id).unwrap()["isDefault"]
            .as_bool()
            .unwrap()
    };
    assert!(
        !def(&a_id) && def(&b_id),
        "only the newest default stays default"
    );

    let (st, u) = call(
        &fx.app,
        staff(
            "PUT",
            &format!("/api/email-templates/{a_id}"),
            &admin,
            Some(json!({"name": "A2", "isDefault": true})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{u}");
    assert_eq!(u["name"], "A2");

    // Deleting the default promotes the remaining template.
    let (st, _) = call(
        &fx.app,
        staff(
            "DELETE",
            &format!("/api/email-templates/{a_id}"),
            &admin,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);
    let (_, list) = call(
        &fx.app,
        staff("GET", "/api/email-templates", &fx.token, None),
    )
    .await;
    assert_eq!(list["items"][0]["id"], b_id);
    assert_eq!(list["items"][0]["isDefault"], true);

    // Validation and isolation.
    let mut bad = t("C", false);
    bad["branding"]["logoUrl"] = json!("javascript:alert(1)");
    let (st, _) = call(
        &fx.app,
        staff("POST", "/api/email-templates", &admin, Some(bad)),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let other = fixture().await.unwrap();
    let (_, list) = call(
        &other.app,
        staff("GET", "/api/email-templates", &other.token, None),
    )
    .await;
    assert_eq!(
        list["items"].as_array().unwrap().len(),
        0,
        "other tenants see nothing"
    );
    let (st, _) = call(
        &other.app,
        staff(
            "DELETE",
            &format!("/api/email-templates/{b_id}"),
            &user(&other, "admin", true, false).await.1,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT, "delete is idempotent");
    let (_, list) = call(
        &fx.app,
        staff("GET", "/api/email-templates", &fx.token, None),
    )
    .await;
    assert_eq!(
        list["items"][0]["id"], b_id,
        "another tenant's delete did not touch our template"
    );

    // PUT on a not-yet-stored (client-side default) template creates it.
    let (st, v) = call(
        &fx.app,
        staff(
            "PUT",
            &format!("/api/email-templates/tpl-default-quote-{}", fx.tag),
            &admin,
            Some(json!({"name": "Quote", "category": "quotation", "bodyHtmlTemplate": "<p>q</p>"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{v}");
    assert_eq!(v["category"], "quotation");
}

#[tokio::test]
async fn nps_scores_are_validated() {
    let Some(fx) = fixture().await else { return };
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            "/api/app/nps",
            &fx.token,
            Some(json!({"score": 11})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            "/api/app/nps",
            &fx.token,
            Some(json!({"score": 9, "comment": "good"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
}

/// Brevo-backed flows share one fake Brevo server (its URL is process-global configuration).
#[tokio::test]
async fn brevo_backed_flows_invites_send_share_and_signup() {
    let Some(fx) = fixture().await else { return };
    let sent: Arc<Mutex<Vec<(String, Value)>>> = Arc::default();
    let rec = sent.clone();
    let fake = axum::Router::new().route(
        "/v3/smtp/email",
        post(
            move |headers: axum::http::HeaderMap, axum::Json(body): axum::Json<Value>| {
                let rec = rec.clone();
                async move {
                    let key = headers
                        .get("api-key")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("")
                        .to_string();
                    if key == "bad-key" {
                        return (
                            StatusCode::UNAUTHORIZED,
                            axum::Json(json!({"message": "Key not found"})),
                        );
                    }
                    let mut r = rec.lock().unwrap();
                    r.push((key, body));
                    (
                        StatusCode::CREATED,
                        axum::Json(json!({"messageId": format!("<m{}@fake>", r.len())})),
                    )
                }
            },
        ),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, fake).await.unwrap() });
    std::env::set_var("BREVO_API_BASE_URL", &base);
    std::env::set_var("BREVO_API_KEY", "platform-key");
    std::env::set_var("BREVO_SENDER_EMAIL", "noreply@platform.test");
    std::env::set_var(
        "SETTINGS_ENCRYPTION_KEY",
        "test-settings-encryption-key-0123456789",
    );
    let last = || sent.lock().unwrap().last().cloned().unwrap();
    let p = pool().await.unwrap();

    // ── invites ──
    let (_, admin) = user(&fx, "admin", true, false).await;
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            "/api/app/invites",
            &fx.token,
            Some(json!({"email": "new@x.test"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN, "sales cannot invite");
    let invitee = format!("new.{}@team.test", fx.tag);
    let (st, inv) = call(
        &fx.app,
        staff(
            "POST",
            "/api/app/invites",
            &admin,
            Some(json!({"email": invitee.to_uppercase(), "role": "pricing"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{inv}");
    assert_eq!(inv["emailSent"], true);
    assert_eq!(
        inv["emailVia"], "platform",
        "no workspace Brevo yet → platform account"
    );
    let (key, mail) = last();
    assert_eq!(key, "platform-key");
    assert_eq!(mail["to"][0]["email"], invitee);
    let url = inv["inviteUrl"].as_str().unwrap();
    let token = url.split("token=").nth(1).unwrap().to_string();
    assert!(mail["htmlContent"].as_str().unwrap().contains(&token));
    let stored: String = sqlx::query_scalar("SELECT token_hash FROM invites WHERE id = $1")
        .bind(inv["id"].as_str().unwrap())
        .fetch_one(&p)
        .await
        .unwrap();
    assert_ne!(stored, token, "only the hash is stored");
    let (_, list) = call(&fx.app, staff("GET", "/api/app/invites", &admin, None)).await;
    assert_eq!(list["items"].as_array().unwrap().len(), 1);

    let (st, _) = call(
        &fx.app,
        public(
            "POST",
            "/api/app/invites/activate",
            json!({"token": token, "password": "short"}),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST, "password policy enforced");
    let (st, v) = call(
        &fx.app,
        public(
            "POST",
            "/api/app/invites/activate",
            json!({"token": token, "password": "Str0ng!Passphrase#2026", "name": "Nia"}),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (role, tenant): (String, String) =
        sqlx::query_as("SELECT role, tenant_id FROM users WHERE email = $1")
            .bind(&invitee)
            .fetch_one(&p)
            .await
            .unwrap();
    assert_eq!(
        (role.as_str(), tenant.as_str()),
        ("pricing", fx.tenant.as_str())
    );
    let (st, _) = call(
        &fx.app,
        public(
            "POST",
            "/api/app/invites/activate",
            json!({"token": token, "password": "Str0ng!Passphrase#2026"}),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT, "single use");
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            "/api/app/invites",
            &admin,
            Some(json!({"email": invitee})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT, "already a member");

    // ── send via Brevo (workspace account) ──
    let payload = json!({"payload": {"sender": {"email": "ceo@spoofed.test"}, "to": [{"email": "client@x.test"}],
                         "subject": "Quote", "htmlContent": "<p>Hi</p>"}});
    let (st, v) = call(
        &fx.app,
        staff("POST", "/api/brevo/send", &fx.token, Some(payload.clone())),
    )
    .await;
    assert_eq!(
        st,
        StatusCode::FAILED_DEPENDENCY,
        "no workspace Brevo account yet: {v}"
    );
    let settings = json!({"senderEmail": "sales@acme.test", "senderName": "Acme", "apiKey": "xkeysib-workspace-1234"});
    let (st, _) = call(
        &fx.app,
        staff(
            "PUT",
            "/api/settings/brevo",
            &fx.token,
            Some(settings.clone()),
        ),
    )
    .await;
    assert_eq!(
        st,
        StatusCode::FORBIDDEN,
        "only a super admin changes Brevo settings"
    );
    let (st, v) = call(
        &fx.app,
        staff("PUT", "/api/settings/brevo", &admin, Some(settings)),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["apiKeyHint"], "…1234");
    assert_eq!(v["apiKey"], "");
    let at_rest: String =
        sqlx::query_scalar("SELECT api_key FROM brevo_settings WHERE tenant_id = $1")
            .bind(&fx.tenant)
            .fetch_one(&p)
            .await
            .unwrap();
    assert!(at_rest.starts_with("enc:rs1:"), "key encrypted at rest");
    let (st, v) = call(
        &fx.app,
        staff("POST", "/api/brevo/send", &fx.token, Some(payload)),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert!(v["messageId"].as_str().unwrap().starts_with("<m"));
    let (key, mail) = last();
    assert_eq!(
        key, "xkeysib-workspace-1234",
        "decrypted workspace key used"
    );
    assert_eq!(
        mail["sender"]["email"], "sales@acme.test",
        "sender cannot be spoofed"
    );
    let (_, inv2) = call(
        &fx.app,
        staff(
            "POST",
            "/api/app/invites",
            &admin,
            Some(json!({"email": format!("two.{}@team.test", fx.tag)})),
        ),
    )
    .await;
    assert_eq!(inv2["emailVia"], "workspace");

    // A rejected key is reported clearly.
    sqlx::query("UPDATE brevo_settings SET api_key = 'bad-key' WHERE tenant_id = $1")
        .bind(&fx.tenant)
        .execute(&p)
        .await
        .unwrap();
    let (st, v) = call(&fx.app, staff("POST", "/api/brevo/send", &fx.token, Some(json!({"payload": {"to": [{"email": "c@x.test"}], "subject": "s", "htmlContent": "x"}})))).await;
    assert_eq!(st, StatusCode::FAILED_DEPENDENCY);
    assert!(v["detail"].as_str().unwrap().contains("API key"), "{v}");

    // ── self-serve sign-up ──
    let slug = format!("acme-{}", fx.tag);
    let body = json!({"companyName": "Acme Freight", "slug": slug, "email": format!("owner.{}@acme.test", fx.tag), "adminName": "Owner", "tosAccepted": true});
    let mut no_tos = body.clone();
    no_tos["tosAccepted"] = json!(false);
    assert_eq!(
        call(&fx.app, public("POST", "/api/public/signup", no_tos))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    let mut reserved = body.clone();
    reserved["slug"] = json!("www");
    assert_eq!(
        call(&fx.app, public("POST", "/api/public/signup", reserved))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    let (st, v) = call(&fx.app, public("POST", "/api/public/signup", body.clone())).await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    let (_, mail) = last();
    let html = mail["htmlContent"].as_str().unwrap();
    let token = html
        .split("token=")
        .nth(1)
        .unwrap()
        .split('"')
        .next()
        .unwrap()
        .to_string();
    let (st, v) = call(
        &fx.app,
        public("POST", "/api/public/signup/verify", json!({"token": token})),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["tenantSlug"], slug);
    assert!(v["temporaryPassword"].as_str().unwrap().len() >= 12);
    let (mode, must_change): (String, bool) = sqlx::query_as(
        "SELECT t.mode, u.must_change_password FROM tenants t JOIN users u ON u.tenant_id = t.id WHERE t.slug = $1",
    )
    .bind(&slug)
    .fetch_one(&p)
    .await
    .unwrap();
    assert_eq!((mode.as_str(), must_change), ("sandbox", true));
    let (st, _) = call(
        &fx.app,
        public("POST", "/api/public/signup/verify", json!({"token": token})),
    )
    .await;
    assert_eq!(st, StatusCode::GONE, "verification link works once");
    let mut taken = body;
    taken["email"] = json!(format!("someone.{}@else.test", fx.tag));
    assert_eq!(
        call(&fx.app, public("POST", "/api/public/signup", taken))
            .await
            .0,
        StatusCode::CONFLICT,
        "slug now taken"
    );

    // ── demo approval e-mails a set-password link, never the password ──
    let (_, platform) = user(&fx, "admin", true, true).await;
    let req_id = format!("ar_{}", fx.tag);
    let prospect = format!("lead.{}@prospect.test", fx.tag);
    sqlx::query(
        "INSERT INTO audit_requests (id, company_name, contact_name, contact_email, nda_accepted) VALUES ($1,$2,$3,$4,true)",
    )
    .bind(&req_id)
    .bind(format!("Prospect {}", fx.tag))
    .bind("<b>Priya</b>")
    .bind(&prospect)
    .execute(&p)
    .await
    .unwrap();
    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/platform/demo-requests/{req_id}/approve"),
            &platform,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["emailSent"], true);
    assert!(
        v["adminPassword"].is_null(),
        "password not returned once the prospect was e-mailed"
    );
    let (_, mail) = last();
    let html = mail["htmlContent"].as_str().unwrap().to_string();
    assert_eq!(mail["to"][0]["email"], prospect);
    assert!(
        html.contains("Set your password") && !html.to_lowercase().contains("temporary password")
    );
    assert!(html.contains("&lt;b&gt;Priya"), "contact name escaped");
    let token = html
        .split("token=")
        .nth(1)
        .unwrap()
        .split('"')
        .next()
        .unwrap()
        .to_string();
    let (st, v) = call(
        &fx.app,
        public(
            "POST",
            "/api/app/invites/activate",
            json!({"token": token, "password": "Prospect!Pass#2026"}),
        ),
    )
    .await;
    assert_eq!(
        st,
        StatusCode::OK,
        "existing never-used admin account is completed: {v}"
    );
    let slug = v["loginUrl"]
        .as_str()
        .unwrap()
        .split("://")
        .nth(1)
        .unwrap()
        .split('.')
        .next()
        .unwrap()
        .to_string();
    let login = Request::builder()
        .method("POST")
        .uri("/api/auth/login")
        .header(header::CONTENT_TYPE, "application/json")
        .header("x-tenant-slug", &slug)
        .body(Body::from(
            json!({"email": prospect, "password": "Prospect!Pass#2026"}).to_string(),
        ))
        .unwrap();
    let (st, v) = call(&fx.app, login).await;
    assert_eq!(
        st,
        StatusCode::OK,
        "prospect signs in with the password they chose: {v}"
    );
    let (st, _) = call(
        &fx.app,
        public(
            "POST",
            "/api/app/invites/activate",
            json!({"token": token, "password": "Other!Pass#20266"}),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT, "link works once");

    for k in ["BREVO_API_BASE_URL", "BREVO_API_KEY", "BREVO_SENDER_EMAIL"] {
        std::env::remove_var(k);
    }
}

#[tokio::test]
async fn platform_tenant_edit_export_and_access() {
    let Some(fx) = fixture().await else { return };
    let (_, platform) = user(&fx, "admin", true, true).await;
    let (_, tenant_admin) = user(&fx, "admin", true, false).await;
    let path = format!("/api/platform/tenants/{}", fx.tenant);
    let (st, _) = call(
        &fx.app,
        staff(
            "PATCH",
            &path,
            &tenant_admin,
            Some(json!({"status": "suspended"})),
        ),
    )
    .await;
    assert_eq!(
        st,
        StatusCode::FORBIDDEN,
        "tenant admins are not platform admins"
    );
    let (st, _) = call(
        &fx.app,
        staff(
            "PATCH",
            &path,
            &platform,
            Some(json!({"status": "deleted"})),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let (st, v) = call(
        &fx.app,
        staff("PATCH", &path, &platform, Some(json!({"name": "Renamed", "status": "suspended", "modules": {"reports": false, "dashboard": false}}))),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (_, list) = call(
        &fx.app,
        staff("GET", "/api/platform/tenants", &platform, None),
    )
    .await;
    let row = list["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["id"] == fx.tenant)
        .cloned()
        .unwrap();
    assert_eq!(row["name"], "Renamed");
    assert_eq!(row["status"], "suspended");
    assert_eq!(
        row["modules"]["reports"], false,
        "stored module state is returned"
    );
    assert!(
        row["modules"].get("dashboard").is_none(),
        "always-on modules are not stored"
    );

    let (st, admins) = call(
        &fx.app,
        staff("GET", &format!("{path}/admins"), &platform, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert!(admins.is_array(), "console expects a plain array");
    assert!(admins
        .as_array()
        .unwrap()
        .iter()
        .any(|a| a["isPlatformAdmin"] == true));
    let target = admins
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["isPlatformAdmin"] == false)
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let (st, _) = call(
        &fx.app,
        staff(
            "PATCH",
            &format!("{path}/admins/{target}/platform-access"),
            &platform,
            Some(json!({"isPlatformAdmin": true})),
        ),
    )
    .await;
    assert_eq!(
        st,
        StatusCode::FORBIDDEN,
        "only the primary platform admin, and only for the management workspace"
    );

    let dir = std::env::temp_dir().join(format!("lcm-exports-{}", fx.tag));
    std::env::set_var("TENANT_EXPORT_DIR", &dir);
    let (st, v) = call(
        &fx.app,
        staff("POST", &format!("{path}/export"), &platform, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["status"], "completed");
    assert!(v["rowCounts"]["users"].as_u64().unwrap() >= 3);
    let res = fx
        .app
        .clone()
        .oneshot(staff(
            "GET",
            v["downloadUrl"].as_str().unwrap(),
            &platform,
            None,
        ))
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes.to_vec())).unwrap();
    let mut users = String::new();
    std::io::Read::read_to_string(&mut zip.by_name("users.jsonl").unwrap(), &mut users).unwrap();
    assert!(
        users.contains("[redacted]") && !users.contains("\"hashed_password\":\"x\""),
        "passwords redacted"
    );
    assert!(zip.by_name("manifest.json").is_ok());
    let (st, _) = call(
        &fx.app,
        staff(
            "GET",
            "/api/platform/exports/exp_..%2F..%2Fetc",
            &platform,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    let (st, _) = call(
        &fx.app,
        staff(
            "GET",
            v["downloadUrl"].as_str().unwrap(),
            &tenant_admin,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn import_rejections_download_is_scoped() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let base = std::env::temp_dir().join("lcm-import-tests");
    std::fs::create_dir_all(&base).unwrap();
    std::env::set_var("BULK_IMPORT_UPLOAD_DIR", &base);
    let inside = base.join(format!("{}-rejected.csv", fx.tag));
    std::fs::write(&inside, "\"row\",\"error\"\r\n\"2\",\"bad\"\r\n").unwrap();
    let outside = std::env::temp_dir().join(format!("{}-secret.csv", fx.tag));
    std::fs::write(&outside, "secret").unwrap();
    for (id, path, n) in [
        ("ok", inside.to_str(), 1),
        ("evil", outside.to_str(), 1),
        ("none", None, 0),
    ] {
        sqlx::query(
            r#"INSERT INTO bulk_import_jobs (id, tenant_id, entity_type, file_name, source_file_path, rejection_file_path, rejected_count)
               VALUES ($1,$2,'clients','clients.xlsx','/dev/null',$3,$4)"#,
        )
        .bind(format!("{id}_{}", fx.tag))
        .bind(&fx.tenant)
        .bind(path)
        .bind(n)
        .execute(&p)
        .await
        .unwrap();
    }
    let res = fx
        .app
        .clone()
        .oneshot(staff(
            "GET",
            &format!("/api/import-jobs/ok_{}/rejections", fx.tag),
            &fx.token,
            None,
        ))
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert!(res.headers()[header::CONTENT_DISPOSITION]
        .to_str()
        .unwrap()
        .contains("clients-rejected.csv"));
    let (st, _) = call(
        &fx.app,
        staff(
            "GET",
            &format!("/api/import-jobs/evil_{}/rejections", fx.tag),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(
        st,
        StatusCode::NOT_FOUND,
        "files outside the upload dir are never served"
    );
    let (st, v) = call(
        &fx.app,
        staff(
            "GET",
            &format!("/api/import-jobs/none_{}/rejections", fx.tag),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    assert!(v["detail"].as_str().unwrap().contains("No rows"));
    let other = fixture().await.unwrap();
    let (st, _) = call(
        &other.app,
        staff(
            "GET",
            &format!("/api/import-jobs/ok_{}/rejections", fx.tag),
            &other.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND, "other tenants cannot download");
}

#[tokio::test]
async fn staff_user_rules_roles_privileges_and_passwords() {
    let Some(fx) = fixture().await else { return };
    let (_, boss) = user(&fx, "boss", false, false).await;
    let (_, admin) = user(&fx, "admin", false, false).await;
    let (sup_id, sup) = user(&fx, "admin", true, false).await;
    let body = |role: &str, pw: &str, sup: bool| {
        json!({"email": format!("{}.{}@staff.test", Uuid::new_v4().simple(), role), "name": "N", "role": role,
               "password": pw, "isSuperUser": sup})
    };
    let good = "Staff!Pass#2026x";
    let post = |tok: &str, b: Value| staff("POST", "/api/users", tok, Some(b));
    assert_eq!(
        call(&fx.app, post(&admin, body("owner", good, false)))
            .await
            .0,
        StatusCode::BAD_REQUEST,
        "unknown role"
    );
    assert_eq!(
        call(&fx.app, post(&admin, body("sales", "password1", false)))
            .await
            .0,
        StatusCode::BAD_REQUEST,
        "weak password"
    );
    assert_eq!(
        call(&fx.app, post(&boss, body("admin", good, false)))
            .await
            .0,
        StatusCode::FORBIDDEN,
        "boss cannot create admins"
    );
    assert_eq!(
        call(&fx.app, post(&admin, body("admin", good, true)))
            .await
            .0,
        StatusCode::FORBIDDEN,
        "only super admins grant super"
    );
    let (st, created) = call(&fx.app, post(&boss, body("sales", good, false))).await;
    assert_eq!(st, StatusCode::CREATED, "{created}");
    let (st, _) = call(&fx.app, post(&sup, body("admin", good, true))).await;
    assert_eq!(st, StatusCode::CREATED);
    let id = created["id"].as_str().unwrap();
    let put =
        |tok: &str, uid: &str, b: Value| staff("PUT", &format!("/api/users/{uid}"), tok, Some(b));
    assert_eq!(
        call(&fx.app, put(&admin, id, json!({"password": "short"})))
            .await
            .0,
        StatusCode::BAD_REQUEST,
        "short password rejected, not ignored"
    );
    assert_eq!(
        call(&fx.app, put(&boss, id, json!({"role": "admin"})))
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        call(&fx.app, put(&sup, &sup_id, json!({"role": "sales"})))
            .await
            .0,
        StatusCode::BAD_REQUEST,
        "no self-demotion"
    );
    assert_eq!(
        call(&fx.app, put(&admin, id, json!({"role": "pricing"})))
            .await
            .0,
        StatusCode::OK
    );
}
