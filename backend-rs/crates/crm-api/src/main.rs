use anyhow::Result;
use axum::Router;
use lcm_db::DbConfig;
use state::AppState;
use std::net::SocketAddr;
use tower_http::compression::CompressionLayer;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};
use utoipa::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

mod middleware_layer;
mod routes;
mod state;

#[derive(OpenApi)]
#[openapi(
    paths(
        routes::health::health,
        routes::health::ready,
        routes::auth::login,
        routes::auth::me,
        routes::auth::logout,
        routes::clients::list_clients,
        routes::clients::get_client,
        routes::enquiries::list_enquiries,
        routes::quotations::list_quotations,
        routes::invoices::list_invoices,
        routes::shipments::list_shipments,
        routes::settings::get_ui_settings,
        routes::billing::my_subscription,
        routes::platform::list_tenants,
        routes::import_jobs::list_import_jobs,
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
        (name = "clients", description = "CRM clients"),
        (name = "enquiries", description = "Enquiries"),
        (name = "quotations", description = "Quotations"),
        (name = "invoices", description = "Invoices"),
        (name = "shipments", description = "Shipments"),
        (name = "settings", description = "Settings"),
        (name = "billing", description = "Billing"),
        (name = "platform", description = "Platform admin"),
        (name = "import-jobs", description = "Bulk import"),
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

    let cfg = DbConfig::from_env();
    if std::env::var("RUN_MIGRATIONS").ok().as_deref() == Some("true") {
        tracing::info!("running sqlx migrations via DATABASE_DIRECT_URL");
        lcm_db::migrate(&cfg).await?;
    }

    let state = AppState::from_env(cfg).await?;
    let environment = std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into());
    let docs_enabled = environment != "production";

    let api = routes::router()
        .route("/", axum::routing::get(root))
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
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
    let _ = metrics_exporter_prometheus::PrometheusBuilder::new().install_recorder();
    metrics::describe_counter!("http_requests_total", "HTTP requests");
}
