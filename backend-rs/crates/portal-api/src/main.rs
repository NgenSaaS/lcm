use anyhow::Result;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{decode_token, extract_access_token, AuthConfig, UserRow};
use lcm_db::{connect_pool, DbConfig};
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
    paths(list_enquiries, get_enquiry, list_quotations, list_invoices, list_shipments),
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
        .route("/api/health", get(|| async { Json(json!({"status":"ok","service":"portal-api"})) }))
        .route("/api/portal/enquiries", get(list_enquiries))
        .route("/api/portal/enquiries/{id}", get(get_enquiry))
        .route("/api/portal/quotations", get(list_quotations))
        .route("/api/portal/invoices", get(list_invoices))
        .route("/api/portal/shipments", get(list_shipments))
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
    let row = sqlx::query_as::<_, (String, serde_json::Value)>(
        r#"
        SELECT id, data FROM v_enquiries
        WHERE id = $1 AND id IN (
          SELECT id FROM enquiries WHERE tenant_id = $2 AND client_id = $3
        )
        "#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&client_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    match row {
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
    Json(json!({"items": rows.into_iter().map(|(id, tracking)| json!({"id": id, "trackingPublicId": tracking})).collect::<Vec<_>>()}))
        .into_response()
}
