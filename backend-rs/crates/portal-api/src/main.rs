use anyhow::Result;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{decode_token, extract_access_token, AuthConfig, UserRow};
use lcm_db::{connect_pool, DbConfig};
use serde::Deserialize;
use serde_json::json;
use sqlx::PgPool;
use std::net::SocketAddr;
use tower_http::trace::TraceLayer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};
use utoipa::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

#[derive(Clone)]
struct AppState {
    db: PgPool,
    auth: AuthConfig,
}

#[derive(OpenApi)]
#[openapi(
    paths(
        list_enquiries,
        get_enquiry,
        list_quotations,
        get_quotation,
        list_invoices,
        get_invoice,
        payment_link,
        list_shipments,
        get_shipment,
        portal_reports
    ),
    tags((name = "portal", description = "Client portal microservice"))
)]
struct ApiDoc;

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new("info"))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = DbConfig::from_env();
    let state = AppState {
        db: connect_pool(&cfg).await?,
        auth: AuthConfig::from_env(),
    };

    let environment = std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into());
    let mut app = Router::new()
        .route(
            "/api/health",
            get(|| async { Json(json!({"status":"ok","service":"portal-api"})) }),
        )
        .route("/api/portal/enquiries", get(list_enquiries))
        .route("/api/portal/enquiries/{id}", get(get_enquiry))
        .route("/api/portal/quotations", get(list_quotations))
        .route("/api/portal/quotations/{id}", get(get_quotation))
        .route("/api/portal/invoices", get(list_invoices))
        .route("/api/portal/invoices/{id}", get(get_invoice))
        .route(
            "/api/portal/invoices/{id}/payment-link",
            post(payment_link),
        )
        .route(
            "/api/portal/invoices/{id}/documents/invoice",
            get(document_not_ready),
        )
        .route(
            "/api/portal/invoices/{id}/documents/bl",
            get(document_not_ready),
        )
        .route("/api/portal/shipments", get(list_shipments))
        .route("/api/portal/shipments/{id}", get(get_shipment))
        .route("/api/portal/reports/data", get(portal_reports))
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    if environment != "production" {
        app = app.merge(SwaggerUi::new("/docs").url("/openapi.json", ApiDoc::openapi()));
    }

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8081);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    tracing::info!(%addr, "portal-api listening");
    axum::serve(tokio::net::TcpListener::bind(addr).await?, app).await?;
    Ok(())
}

async fn require_portal(
    state: &AppState,
    headers: &HeaderMap,
    jar: &CookieJar,
) -> Result<UserRow, (StatusCode, Json<serde_json::Value>)> {
    let token = extract_access_token(headers, jar).ok_or((
        StatusCode::UNAUTHORIZED,
        Json(json!({"detail": "Not authenticated"})),
    ))?;
    let claims = decode_token(&state.auth, &token).map_err(|_| {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid token"})),
        )
    })?;
    let user: UserRow = sqlx::query_as(
        r#"
        SELECT id, tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user, false) AS is_super_user,
               COALESCE(is_platform_admin, false) AS is_platform_admin,
               client_id, COALESCE(must_change_password, false) AS must_change_password
        FROM users WHERE id = $1
        "#,
    )
    .bind(&claims.sub)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
    .ok_or((
        StatusCode::UNAUTHORIZED,
        Json(json!({"detail": "User not found"})),
    ))?;
    if user.role != "client_portal" {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Portal users only"})),
        ));
    }
    if user.client_id.is_none() {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Portal user missing client binding"})),
        ));
    }
    Ok(user)
}

async fn fetch_scoped(
    state: &AppState,
    table: &str,
    view: &str,
    id: &str,
    tenant_id: &str,
    client_id: &str,
) -> Option<(String, serde_json::Value)> {
    let sql = format!(
        "SELECT id, data FROM {view} WHERE id = $1 AND id IN (SELECT id FROM {table} WHERE tenant_id = $2 AND client_id = $3)"
    );
    sqlx::query_as::<_, (String, serde_json::Value)>(&sql)
        .bind(id)
        .bind(tenant_id)
        .bind(client_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
}

#[utoipa::path(get, path = "/api/portal/enquiries", tag = "portal")]
async fn list_enquiries(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    let rows = sqlx::query_as::<_, (String, serde_json::Value)>(
        r#"
        SELECT id, data FROM v_enquiries
        WHERE id IN (
          SELECT id FROM enquiries WHERE tenant_id = $1 AND client_id = $2
        )
        ORDER BY id DESC LIMIT 100
        "#,
    )
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({"items": rows.into_iter().map(|(id, data)| json!({"id": id, "data": data})).collect::<Vec<_>>()}))
        .into_response()
}

#[utoipa::path(get, path = "/api/portal/enquiries/{id}", tag = "portal")]
async fn get_enquiry(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    match fetch_scoped(
        &state,
        "enquiries",
        "v_enquiries",
        &id,
        &user.tenant_id,
        &client_id,
    )
    .await
    {
        Some((id, data)) => Json(json!({"id": id, "data": data})).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({"detail":"Enquiry not found"}))).into_response(),
    }
}

#[utoipa::path(get, path = "/api/portal/quotations", tag = "portal")]
async fn list_quotations(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    let rows = sqlx::query_as::<_, (String, serde_json::Value)>(
        "SELECT id, data FROM v_quotations WHERE id IN (SELECT id FROM quotations WHERE tenant_id = $1 AND client_id = $2) ORDER BY id DESC LIMIT 100",
    )
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({"items": rows.into_iter().map(|(id, data)| json!({"id": id, "data": data})).collect::<Vec<_>>()}))
        .into_response()
}

#[utoipa::path(get, path = "/api/portal/quotations/{id}", tag = "portal")]
async fn get_quotation(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    match fetch_scoped(
        &state,
        "quotations",
        "v_quotations",
        &id,
        &user.tenant_id,
        &client_id,
    )
    .await
    {
        Some((id, data)) => Json(json!({"id": id, "data": data})).into_response(),
        None => {
            (StatusCode::NOT_FOUND, Json(json!({"detail":"Quotation not found"}))).into_response()
        }
    }
}

#[utoipa::path(get, path = "/api/portal/invoices", tag = "portal")]
async fn list_invoices(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    let rows = sqlx::query_as::<_, (String, serde_json::Value)>(
        "SELECT id, data FROM v_invoices WHERE id IN (SELECT id FROM invoices WHERE tenant_id = $1 AND client_id = $2) ORDER BY id DESC LIMIT 100",
    )
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({"items": rows.into_iter().map(|(id, data)| json!({"id": id, "data": data})).collect::<Vec<_>>()}))
        .into_response()
}

#[utoipa::path(get, path = "/api/portal/invoices/{id}", tag = "portal")]
async fn get_invoice(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    match fetch_scoped(
        &state,
        "invoices",
        "v_invoices",
        &id,
        &user.tenant_id,
        &client_id,
    )
    .await
    {
        Some((id, data)) => Json(json!({"id": id, "data": data})).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({"detail":"Invoice not found"}))).into_response(),
    }
}

#[utoipa::path(post, path = "/api/portal/invoices/{id}/payment-link", tag = "portal")]
async fn payment_link(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    let scoped = sqlx::query_as::<_, (String,)>(
        "SELECT id FROM invoices WHERE id = $1 AND tenant_id = $2 AND client_id = $3",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    if scoped.is_none() {
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Invoice not found"}))).into_response();
    }
    match create_portal_payment_link(&state.db, &id, &user.tenant_id, &user.id).await {
        Ok(v) => Json(v).into_response(),
        Err((code, detail)) => (code, Json(json!({"detail": detail}))).into_response(),
    }
}

async fn create_portal_payment_link(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
    actor_id: &str,
) -> Result<serde_json::Value, (StatusCode, String)> {
    use lcm_integrations::RazorpayClient;
    let inv = sqlx::query_as::<_, (String, Option<String>, Option<f64>, Option<f64>, Option<f64>, Option<String>, Option<String>)>(
        r#"SELECT id, invoice_id, total_amount::float8, paid_amount::float8, due_amount::float8,
                  currency_code, payment_status_code
           FROM invoices WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(invoice_id)
    .bind(tenant_id)
    .fetch_optional(db)
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
    .ok_or((StatusCode::NOT_FOUND, "Invoice not found".into()))?;
    let (id, label, total, paid, due, currency, pay_status) = inv;
    if pay_status.as_deref() == Some("Paid") {
        return Err((StatusCode::BAD_REQUEST, "Invoice is already paid".into()));
    }
    let amount = {
        let due = due.unwrap_or(0.0);
        let total = total.unwrap_or(0.0);
        let paid = paid.unwrap_or(0.0);
        if due > 0.0 {
            due
        } else {
            (total - paid).max(0.0)
        }
    };
    if amount <= 0.0 {
        return Err((
            StatusCode::BAD_REQUEST,
            "Invoice has no outstanding amount to collect".into(),
        ));
    }
    let amount_minor = (amount * 100.0).round() as i64;
    if amount_minor < 100 {
        return Err((
            StatusCode::BAD_REQUEST,
            "Amount too small for Razorpay (minimum 1.00)".into(),
        ));
    }
    let currency = currency.unwrap_or_else(|| "INR".into()).to_uppercase();
    let client = RazorpayClient::from_env().map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    let intent_id = format!("fpi_{}", uuid::Uuid::new_v4().simple());
    let link = client
        .create_payment_link(
            amount_minor,
            &currency,
            &format!("Invoice {}", label.as_deref().unwrap_or(&id)),
            &intent_id[..intent_id.len().min(40)],
            json!({"invoice_id": id, "tenant_id": tenant_id, "lcm_intent_id": intent_id}),
        )
        .await
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    let payment_url = link.short_url.or(link.url).unwrap_or_default();
    let status = link.status.unwrap_or_else(|| "created".into());
    sqlx::query(
        r#"INSERT INTO freight_payment_intents
           (id, tenant_id, invoice_id, provider, provider_ref, amount, currency, status, payment_url, created_at)
           VALUES ($1,$2,$3,'razorpay',$4,$5,$6,$7,$8,NOW())"#,
    )
    .bind(&intent_id)
    .bind(tenant_id)
    .bind(&id)
    .bind(&link.id)
    .bind(amount)
    .bind(&currency)
    .bind(&status)
    .bind(&payment_url)
    .execute(db)
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let _ = actor_id;
    Ok(json!({
        "id": intent_id,
        "invoiceId": id,
        "paymentUrl": payment_url,
        "amount": amount,
        "currency": currency,
        "status": status
    }))
}

async fn document_not_ready(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(q): Query<DocQuery>,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    let inv = sqlx::query_as::<_, (String, Option<String>, Option<f64>, Option<String>)>(
        r#"SELECT id, invoice_id, total_amount::float8, currency_code
           FROM invoices WHERE id = $1 AND tenant_id = $2 AND client_id = $3"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some((iid, label, total, currency)) = inv else {
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Invoice not found"}))).into_response();
    };
    if q.format.as_deref() == Some("doc") {
        return (
            StatusCode::NOT_IMPLEMENTED,
            Json(json!({"detail": "DOCX export not yet available in portal-api"})),
        )
            .into_response();
    }
    let title = if q.variant.is_some() {
        "Transport document"
    } else {
        "Invoice"
    };
    let html = format!(
        r#"<!DOCTYPE html><html><head><meta charset="utf-8"><title>{title}</title>
        <style>body{{font-family:sans-serif;margin:40px}} h1{{font-size:22px}} .meta{{color:#444;margin-top:24px}}</style>
        </head><body>
        <h1>{title}</h1>
        <div class="meta">
          <p><strong>Invoice:</strong> {label}</p>
          <p><strong>Id:</strong> {iid}</p>
          <p><strong>Amount:</strong> {total} {currency}</p>
          <p><strong>Tenant:</strong> {tenant}</p>
        </div>
        <p style="margin-top:48px;font-size:12px;color:#888">Generated by Logistics CRM portal-api via WeasyPrint</p>
        </body></html>"#,
        title = title,
        label = label.as_deref().unwrap_or(&iid),
        iid = iid,
        total = total.unwrap_or(0.0),
        currency = currency.as_deref().unwrap_or("USD"),
        tenant = user.tenant_id,
    );
    let weasy = lcm_integrations::WeasyPrintClient::from_env();
    match weasy.render_html(&html, "").await {
        Ok(pdf) => {
            let filename = format!("invoice-{}.pdf", label.as_deref().unwrap_or(&id));
            (
                StatusCode::OK,
                [
                    (axum::http::header::CONTENT_TYPE, "application/pdf"),
                    (
                        axum::http::header::CONTENT_DISPOSITION,
                        &format!("attachment; filename=\"{filename}\""),
                    ),
                ],
                pdf,
            )
                .into_response()
        }
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({"detail": format!("WeasyPrint render failed: {e}")})),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct DocQuery {
    #[serde(default)]
    format: Option<String>,
    #[serde(default)]
    variant: Option<String>,
}

#[utoipa::path(get, path = "/api/portal/shipments", tag = "portal")]
async fn list_shipments(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    let rows = sqlx::query_as::<_, (String, Option<String>)>(
        "SELECT id, tracking_public_id FROM shipments WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC NULLS LAST LIMIT 100",
    )
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({"items": rows.into_iter().map(|(id, tracking)| json!({
        "id": id, "trackingPublicId": tracking
    })).collect::<Vec<_>>()}))
    .into_response()
}

#[utoipa::path(get, path = "/api/portal/shipments/{id}", tag = "portal")]
async fn get_shipment(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    let row = sqlx::query_as::<_, (String, Option<String>)>(
        "SELECT id, tracking_public_id FROM shipments WHERE id = $1 AND tenant_id = $2 AND client_id = $3",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    match row {
        Some((id, tracking)) => Json(json!({
            "id": id, "trackingPublicId": tracking
        }))
        .into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({"detail":"Shipment not found"}))).into_response(),
    }
}

#[utoipa::path(get, path = "/api/portal/reports/data", tag = "portal")]
async fn portal_reports(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();

    let enquiries: Vec<(String, Option<String>, Option<String>)> =
        sqlx::query_as(
            r#"SELECT id, status_code,
                      to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
               FROM enquiries
               WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC NULLS LAST LIMIT 200"#,
        )
        .bind(&user.tenant_id)
        .bind(&client_id)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();
    let quotations: Vec<(String, Option<String>, Option<f64>, Option<String>)> = sqlx::query_as(
        r#"SELECT id, status_code, final_amount::float8,
                  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
           FROM quotations
           WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC NULLS LAST LIMIT 200"#,
    )
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let invoices: Vec<(String, Option<String>, Option<f64>, Option<String>)> = sqlx::query_as(
        r#"SELECT id, payment_status_code, total_amount::float8,
                  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
           FROM invoices
           WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC NULLS LAST LIMIT 200"#,
    )
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    Json(json!({
        "enquiries": enquiries.into_iter().map(|(id, status, created)| json!({
            "id": id, "status": status, "createdAt": created
        })).collect::<Vec<_>>(),
        "quotations": quotations.into_iter().map(|(id, status, amount, created)| json!({
            "id": id, "status": status, "finalAmount": amount, "createdAt": created
        })).collect::<Vec<_>>(),
        "invoices": invoices.into_iter().map(|(id, status, amount, created)| json!({
            "id": id, "paymentStatus": status, "totalAmount": amount, "createdAt": created
        })).collect::<Vec<_>>(),
    }))
    .into_response()
}
