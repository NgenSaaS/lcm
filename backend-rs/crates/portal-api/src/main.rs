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
    /// JTI denylist (logout / refresh rotation). Required in production — fail closed.
    redis: Option<redis::aio::ConnectionManager>,
    environment: String,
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
    let environment = std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into());
    let redis = match std::env::var("REDIS_URL") {
        Ok(url) if !url.is_empty() => {
            let client = redis::Client::open(url)?;
            Some(redis::aio::ConnectionManager::new(client).await?)
        }
        _ => None,
    };
    if environment == "production" && redis.is_none() {
        anyhow::bail!("REDIS_URL required in production (JWT denylist fail-closed)");
    }
    let state = AppState {
        db: connect_pool(&cfg).await?,
        auth: AuthConfig::from_env(),
        redis,
        environment: environment.clone(),
    };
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
        .route("/api/portal/invoices/{id}/payment-link", post(payment_link))
        .route(
            "/api/portal/invoices/{id}/documents/{kind}",
            get(download_document),
        )
        .route("/api/portal/shipments", get(list_shipments))
        .route("/api/portal/shipments/{id}", get(get_shipment))
        .route("/api/portal/reports/data", get(portal_reports))
        .layer(axum::middleware::from_fn(
            lcm_auth::error_scrub::scrub_errors,
        ))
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
    // Only access tokens authorise API calls — never refresh or `mfa_pending` tokens
    // (security finding H3: otherwise an MFA-pending token would bypass the second factor).
    if claims.typ != "access" {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid token"})),
        ));
    }
    let fail_closed = state.environment == "production";
    let mut redis = state.redis.clone();
    match lcm_auth::is_jti_denied(&mut redis, &claims.jti, fail_closed).await {
        Ok(true) => {
            return Err((
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "Token revoked"})),
            ));
        }
        Err(_) if fail_closed => {
            return Err((
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({"detail": "Auth dependency unavailable"})),
            ));
        }
        _ => {}
    }
    let user: UserRow = sqlx::query_as(
        r#"
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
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
    if let Some(tid) = claims.tenant_id.as_deref() {
        if tid != user.tenant_id {
            return Err((
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "Invalid token"})),
            ));
        }
    }
    ensure_workspace_matches(state, headers, &user).await?;
    Ok(user)
}

/// Reject requests whose Host subdomain / `X-Tenant-Slug` names a different workspace than the
/// portal user's tenant (mirrors crm-api `staff::ensure_workspace_matches`).
async fn ensure_workspace_matches(
    state: &AppState,
    headers: &HeaderMap,
    user: &UserRow,
) -> Result<(), (StatusCode, Json<serde_json::Value>)> {
    let root = std::env::var("ROOT_DOMAIN").unwrap_or_default();
    let Some(slug) = lcm_tenant::resolve_slug_from_headers(headers, &root) else {
        return Ok(());
    };
    let requested: Option<String> =
        sqlx::query_scalar("SELECT id FROM tenants WHERE lower(slug) = lower($1) LIMIT 1")
            .bind(&slug)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| {
                tracing::error!(error = %e, "workspace lookup failed");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({"detail": "Auth lookup failed"})),
                )
            })?;
    match requested {
        Some(tid) if tid != user.tenant_id => Err((
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "This account does not belong to the requested workspace"})),
        )),
        _ => Ok(()),
    }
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

/// Merge a view `data` object with its `id`, matching Python `_view_row_to_api`.
fn flatten_row(id: &str, data: serde_json::Value) -> serde_json::Value {
    let mut obj = match data {
        serde_json::Value::Object(m) => m,
        _ => serde_json::Map::new(),
    };
    obj.insert("id".into(), json!(id));
    serde_json::Value::Object(obj)
}

fn pick(row: &serde_json::Value, keys: &[&str]) -> serde_json::Value {
    let mut out = serde_json::Map::new();
    for k in keys {
        out.insert((*k).into(), row.get(*k).cloned().unwrap_or(json!(null)));
    }
    serde_json::Value::Object(out)
}

/// Portal enquiry redaction — hide pricing internals, trim line items (Python parity).
fn enquiry_for_portal(row: serde_json::Value) -> serde_json::Value {
    let mut obj = match row {
        serde_json::Value::Object(m) => m,
        other => return other,
    };
    obj.remove("pricingByUser");
    obj.remove("assignedPricingUserIds");
    if let Some(serde_json::Value::Array(lines)) = obj.get("lineItems").cloned() {
        let trimmed: Vec<serde_json::Value> = lines
            .into_iter()
            .filter(|li| li.is_object())
            .map(|li| {
                json!({
                    "id": li.get("id").cloned().unwrap_or(json!(null)),
                    "description": li.get("description").cloned().unwrap_or(json!(null)),
                    "quantity": li.get("quantity").cloned().unwrap_or(json!(null)),
                })
            })
            .collect();
        obj.insert("lineItems".into(), json!(trimmed));
    }
    serde_json::Value::Object(obj)
}

fn quotation_for_portal(row: serde_json::Value) -> serde_json::Value {
    let mut obj = match row {
        serde_json::Value::Object(m) => m,
        other => return other,
    };
    obj.remove("clientResponseToken");
    serde_json::Value::Object(obj)
}

const ENQUIRY_LIST_KEYS: &[&str] = &[
    "id",
    "enquiryId",
    "status",
    "serviceType",
    "modeType",
    "originCity",
    "originCountry",
    "destCity",
    "destCountry",
    "createdAt",
];

const QUOTATION_LIST_KEYS: &[&str] = &[
    "id",
    "quoteId",
    "status",
    "currency",
    "finalAmount",
    "validUntil",
    "enquiryId",
    "createdAt",
];

const INVOICE_LIST_KEYS: &[&str] = &[
    "id",
    "invoiceId",
    "paymentStatus",
    "currency",
    "totalAmount",
    "paidAmount",
    "dueAmount",
    "dueDate",
    "createdAt",
];

#[derive(sqlx::FromRow)]
struct ShipmentRow {
    id: String,
    tracking_public_id: Option<String>,
    client_id: Option<String>,
    invoice_id: Option<String>,
    status_code: Option<String>,
    status_label: Option<String>,
    service_type_code: Option<String>,
    latitude: Option<f64>,
    longitude: Option<f64>,
    last_status_at: Option<String>,
    updated_at: Option<String>,
    location_label: Option<String>,
    carrier_code: Option<String>,
    tracking_number: Option<String>,
    container_id: Option<String>,
    bill_of_lading: Option<String>,
    last_lat: Option<f64>,
    last_lon: Option<f64>,
    last_position_at: Option<String>,
    vizion_reference_id: Option<String>,
    external_provider: Option<String>,
}

const SHIPMENT_COLUMNS: &str = r#"s.id, s.tracking_public_id, s.client_id, s.invoice_id,
       s.status_code, COALESCE(lk.label, s.status_code) AS status_label,
       s.service_type_code, s.latitude::float8 AS latitude, s.longitude::float8 AS longitude,
       to_char(s.last_status_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_status_at,
       to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS updated_at,
       s.location_label, s.carrier_code, s.tracking_number, s.container_id,
       s.bill_of_lading, s.last_lat::float8 AS last_lat, s.last_lon::float8 AS last_lon,
       to_char(s.last_position_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_position_at,
       s.vizion_reference_id, s.external_provider"#;

fn shipment_to_public(s: ShipmentRow) -> serde_json::Value {
    json!({
        "id": s.id,
        "trackingPublicId": s.tracking_public_id,
        "clientId": s.client_id,
        "invoiceId": s.invoice_id,
        "statusCode": s.status_code,
        "statusLabel": s.status_label,
        "serviceType": s.service_type_code,
        "locationLabel": s.location_label,
        "latitude": s.latitude,
        "longitude": s.longitude,
        "lastStatusAt": s.last_status_at,
        "updatedAt": s.updated_at,
        "carrierCode": s.carrier_code,
        "trackingNumber": s.tracking_number,
        "containerId": s.container_id,
        "billOfLading": s.bill_of_lading,
        "lastLat": s.last_lat,
        "lastLon": s.last_lon,
        "lastPositionAt": s.last_position_at,
        "vizionReferenceId": s.vizion_reference_id,
        "externalProvider": s.external_provider,
    })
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
        SELECT ve.id, ve.data FROM v_enquiries ve
        INNER JOIN enquiries e ON e.id = ve.id
        WHERE e.tenant_id = $1 AND e.client_id = $2
        ORDER BY e.created_at DESC NULLS LAST
        "#,
    )
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|(id, data)| pick(&flatten_row(&id, data), ENQUIRY_LIST_KEYS))
        .collect();
    Json(items).into_response()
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
        Some((id, data)) => Json(enquiry_for_portal(flatten_row(&id, data))).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Enquiry not found"})),
        )
            .into_response(),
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
        r#"SELECT vq.id, vq.data FROM v_quotations vq
           INNER JOIN quotations q ON q.id = vq.id
           WHERE q.tenant_id = $1 AND q.client_id = $2
           ORDER BY q.created_at DESC NULLS LAST"#,
    )
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|(id, data)| pick(&flatten_row(&id, data), QUOTATION_LIST_KEYS))
        .collect();
    Json(items).into_response()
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
        Some((id, data)) => Json(quotation_for_portal(flatten_row(&id, data))).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Quotation not found"})),
        )
            .into_response(),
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
        r#"SELECT vi.id, vi.data FROM v_invoices vi
           INNER JOIN invoices inv ON inv.id = vi.id
           WHERE inv.tenant_id = $1 AND inv.client_id = $2
           ORDER BY inv.created_at DESC NULLS LAST"#,
    )
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|(id, data)| pick(&flatten_row(&id, data), INVOICE_LIST_KEYS))
        .collect();
    Json(items).into_response()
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
        Some((id, data)) => Json(flatten_row(&id, data)).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Invoice not found"})),
        )
            .into_response(),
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
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Invoice not found"})),
        )
            .into_response();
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
    let inv = sqlx::query_as::<
        _,
        (
            String,
            Option<String>,
            Option<f64>,
            Option<f64>,
            Option<f64>,
            Option<String>,
            Option<String>,
        ),
    >(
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
    let client =
        RazorpayClient::from_env().map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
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

async fn download_document(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path((id, kind)): Path<(String, String)>,
    Query(q): Query<DocQuery>,
) -> impl IntoResponse {
    let user = match require_portal(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = user.client_id.unwrap();
    let scoped = sqlx::query_scalar::<_, String>(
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
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Invoice not found"})),
        )
            .into_response();
    }
    let doc_kind = match lcm_documents::parse_doc_kind(&kind) {
        Ok(k) => k,
        Err(e) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    };
    let format = lcm_documents::DocFormat::parse(q.format.as_deref());
    match lcm_documents::render_document(
        &state.db,
        &id,
        &user.tenant_id,
        doc_kind,
        format,
        q.variant.as_deref(),
    )
    .await
    {
        Ok((bytes, filename, content_type)) => (
            StatusCode::OK,
            [
                (axum::http::header::CONTENT_TYPE, content_type),
                (
                    axum::http::header::CONTENT_DISPOSITION,
                    &format!("attachment; filename=\"{filename}\""),
                ),
            ],
            bytes,
        )
            .into_response(),
        Err(e) => {
            let msg = e.to_string();
            let code = if msg.contains("not found") {
                StatusCode::NOT_FOUND
            } else if msg.contains("WeasyPrint") {
                StatusCode::BAD_GATEWAY
            } else {
                StatusCode::INTERNAL_SERVER_ERROR
            };
            (code, Json(json!({"detail": msg}))).into_response()
        }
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
    let sql = format!(
        r#"SELECT {SHIPMENT_COLUMNS}
           FROM shipments s
           LEFT JOIN lk_shipment_tracking_status lk ON lk.code = s.status_code
           WHERE s.tenant_id = $1 AND s.client_id = $2
           ORDER BY s.updated_at DESC NULLS LAST"#
    );
    let rows = sqlx::query_as::<_, ShipmentRow>(&sql)
        .bind(&user.tenant_id)
        .bind(&client_id)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();
    let items: Vec<serde_json::Value> = rows.into_iter().map(shipment_to_public).collect();
    Json(items).into_response()
}

/// Path segment is the public tracking id (SPA links use `trackingPublicId`); row id also accepted.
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
    let sql = format!(
        r#"SELECT {SHIPMENT_COLUMNS}
           FROM shipments s
           LEFT JOIN lk_shipment_tracking_status lk ON lk.code = s.status_code
           WHERE (s.tracking_public_id = $1 OR s.id = $1)
             AND s.tenant_id = $2 AND s.client_id = $3"#
    );
    let row = sqlx::query_as::<_, ShipmentRow>(&sql)
        .bind(id.trim())
        .bind(&user.tenant_id)
        .bind(&client_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    match row {
        Some(r) => Json(shipment_to_public(r)).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Shipment not found"})),
        )
            .into_response(),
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

    let enquiries = client_view_rows(
        &state,
        "v_enquiries",
        "enquiries",
        &user.tenant_id,
        &client_id,
    )
    .await
    .into_iter()
    .map(|(id, data)| enquiry_for_portal(flatten_row(&id, data)))
    .collect::<Vec<_>>();
    let quotations = client_view_rows(
        &state,
        "v_quotations",
        "quotations",
        &user.tenant_id,
        &client_id,
    )
    .await
    .into_iter()
    .map(|(id, data)| quotation_for_portal(flatten_row(&id, data)))
    .collect::<Vec<_>>();
    let invoices = client_view_rows(
        &state,
        "v_invoices",
        "invoices",
        &user.tenant_id,
        &client_id,
    )
    .await
    .into_iter()
    .map(|(id, data)| flatten_row(&id, data))
    .collect::<Vec<_>>();

    Json(json!({
        "enquiries": enquiries,
        "quotations": quotations,
        "invoices": invoices,
    }))
    .into_response()
}

async fn client_view_rows(
    state: &AppState,
    view: &str,
    table: &str,
    tenant_id: &str,
    client_id: &str,
) -> Vec<(String, serde_json::Value)> {
    let sql = format!(
        "SELECT v.id, v.data FROM {view} v INNER JOIN {table} t ON t.id = v.id
         WHERE t.tenant_id = $1 AND t.client_id = $2"
    );
    sqlx::query_as::<_, (String, serde_json::Value)>(&sql)
        .bind(tenant_id)
        .bind(client_id)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default()
}
