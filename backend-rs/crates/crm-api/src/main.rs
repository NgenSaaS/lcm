use anyhow::Result;
use axum::Router;
use lcm_db::DbConfig;
use metrics_exporter_prometheus::PrometheusHandle;
use middleware_layer::{
    assert_production_ready, build_cors_layer, CsrfLayer, RateLimitConfig, RateLimitLayer,
    SecurityHeadersLayer,
};
use state::AppState;
use std::net::SocketAddr;
use std::sync::OnceLock;
use tower_http::compression::CompressionLayer;
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::timeout::TimeoutLayer;
use tower_http::trace::TraceLayer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};
use utoipa::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

mod brevo;
mod login_guard;
mod middleware_layer;
mod outbound;
mod provision;
mod routes;
mod state;

static PROM_HANDLE: OnceLock<PrometheusHandle> = OnceLock::new();

#[derive(OpenApi)]
#[openapi(
    paths(
        routes::health::health,
        routes::health::ready,
        routes::auth::login,
        routes::auth::me,
        routes::auth::logout,
        routes::shell::get_shell,
        routes::public_api::public_branding,
        routes::clients::list_clients,
        routes::clients::get_client,
        routes::clients::create_client,
        routes::enquiries::list_enquiries,
        routes::quotations::list_quotations,
        routes::invoices::list_invoices,
        routes::shipments::list_shipments,
        routes::settings::get_ui_settings,
        routes::billing::my_subscription,
        routes::platform::list_tenants,
        routes::import_jobs::list_import_jobs,
        routes::doc_extract::list_jobs,
        routes::doc_extract::upload_jobs,
        routes::doc_extract::get_job,
    ),
    components(schemas(
        lcm_domain::HealthResponse,
        lcm_domain::ReadyResponse,
        lcm_domain::LoginRequest,
        lcm_domain::TokenResponse,
        lcm_domain::MeResponse,
        lcm_domain::ErrorBody,
        lcm_domain::ClientListItem,
        lcm_domain::EnquiryListItem,
        lcm_domain::QuotationListItem,
        lcm_domain::InvoiceListItem,
        lcm_domain::ShipmentListItem,
    )),
    tags(
        (name = "health", description = "Liveness / readiness"),
        (name = "auth", description = "Authentication"),
        (name = "app", description = "SPA shell"),
        (name = "public", description = "Public endpoints"),
        (name = "clients", description = "CRM clients"),
        (name = "enquiries", description = "Enquiries"),
        (name = "quotations", description = "Quotations"),
        (name = "invoices", description = "Invoices"),
        (name = "shipments", description = "Shipments"),
        (name = "settings", description = "Settings"),
        (name = "billing", description = "Billing"),
        (name = "platform", description = "Platform admin"),
        (name = "import-jobs", description = "Bulk import"),
        (name = "doc-extract", description = "AI document ingest"),
    )
)]
struct ApiDoc;

async fn root() -> axum::Json<serde_json::Value> {
    let docs_enabled =
        std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into()) != "production";
    axum::Json(serde_json::json!({
        "service": "crm-api",
        "stack": "rust-axum",
        "docs": if docs_enabled { serde_json::json!("/docs") } else { serde_json::Value::Null },
        "health": "/api/health"
    }))
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    init_tracing();

    if let Err(e) = assert_production_ready() {
        tracing::error!(error = %e, "production startup guard failed");
        anyhow::bail!(e);
    }

    let cfg = DbConfig::from_env();
    if std::env::var("RUN_MIGRATIONS").ok().as_deref() == Some("true") {
        tracing::info!("bootstrap + sqlx migrate via DATABASE_DIRECT_URL");
        lcm_db::upgrade(&cfg).await?;
    }

    let state = AppState::from_env(cfg).await?;
    let environment = state.environment.clone();
    let docs_enabled = environment != "production";
    let enable_hsts = std::env::var("ENABLE_HSTS")
        .map(|v| v == "true" || v == "1")
        .unwrap_or(environment == "production");

    let body_limit: usize = std::env::var("MAX_BODY_BYTES")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(25 * 1024 * 1024);

    let api = routes::router()
        .route("/", axum::routing::get(root))
        .layer(axum::middleware::from_fn(
            lcm_auth::error_scrub::scrub_errors,
        ))
        .layer(RequestBodyLimitLayer::new(body_limit))
        .layer(TimeoutLayer::with_status_code(
            axum::http::StatusCode::GATEWAY_TIMEOUT,
            std::time::Duration::from_secs(60),
        ))
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .layer(CsrfLayer)
        .layer(RateLimitLayer::new(RateLimitConfig::from_env()).with_redis(state.redis.clone()))
        .layer(SecurityHeadersLayer {
            environment: environment.clone(),
            enable_hsts,
        })
        .layer(build_cors_layer())
        .with_state(state);

    let app = if docs_enabled {
        Router::new()
            .merge(SwaggerUi::new("/docs").url("/openapi.json", ApiDoc::openapi()))
            .merge(api)
    } else {
        api
    };

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    tracing::info!(%addr, docs_enabled, "crm-api listening");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;
    Ok(())
}

fn init_tracing() {
    let env = std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into());
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| "info,tower_http=info,sqlx=warn".into());
    if env == "production" {
        tracing_subscriber::registry()
            .with(filter)
            .with(tracing_subscriber::fmt::layer().json())
            .init();
    } else {
        tracing_subscriber::registry()
            .with(filter)
            .with(tracing_subscriber::fmt::layer())
            .init();
    }
    if let Ok(handle) = metrics_exporter_prometheus::PrometheusBuilder::new().install_recorder() {
        let _ = PROM_HANDLE.set(handle);
    }
    metrics::describe_counter!("http_requests_total", "HTTP requests");
    metrics::describe_histogram!("http_request_duration_seconds", "HTTP latency");
}

pub fn metrics_render() -> String {
    PROM_HANDLE
        .get()
        .map(|h| h.render())
        .unwrap_or_else(|| "# HELP lcm_up 1\nlcm_up 1\n".into())
}

#[cfg(test)]
mod appearance_api_tests;
#[cfg(test)]
mod automation_api_tests;
#[cfg(test)]
mod dashboard_api_tests;
#[cfg(test)]
mod doc_extract_api_tests;
#[cfg(test)]
mod impersonation_api_tests;
#[cfg(test)]
mod lead_ingest_e2e_tests;
#[cfg(test)]
mod numbering_api_tests;
#[cfg(test)]
mod phase2b_api_tests;
#[cfg(test)]
mod recently_deleted_api_tests;
#[cfg(test)]
mod security_hardening_tests;
#[cfg(test)]
mod tally_agent_api_tests;
#[cfg(test)]
mod targets_api_tests;
#[cfg(test)]
mod tenant_isolation_tests;
#[cfg(test)]
mod workspace_api_tests;
#[cfg(test)]
mod workspace_owner_api_tests;
