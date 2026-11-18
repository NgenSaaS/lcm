//! lead-ingest service entry point: HTTP (webhooks, health, metrics, admin) + background workers.

use anyhow::Result;
use lead_ingest::config::Config;
use lead_ingest::crm::CrmClient;
use lead_ingest::http::{router, HttpState};
use lead_ingest::llm::LlmRouter;
use lead_ingest::pipeline::Ctx;
use lead_ingest::{db, worker};
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::watch;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let cfg = Arc::new(Config::from_env()?);
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| "info,sqlx=warn".into());
    if cfg.is_production() {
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
    let metrics = metrics_exporter_prometheus::PrometheusBuilder::new()
        .install_recorder()
        .ok();

    if std::env::var("LEAD_INGEST_RUN_MIGRATIONS")
        .map(|v| v != "false")
        .unwrap_or(true)
    {
        db::migrate(&cfg.database_direct_url).await?;
    }
    let pool = db::connect(&cfg.database_url, (cfg.worker_concurrency as u32) * 2 + 4).await?;
    let llm = Arc::new(LlmRouter::from_config(&cfg)?);
    let ctx = Ctx {
        db: pool.clone(),
        crm: CrmClient::new(&cfg.crm_base_url, &cfg.internal_api_secret),
        llm,
        max_body_chars: cfg.max_body_chars,
    };

    let (stop_tx, stop_rx) = watch::channel(false);
    let worker_id = format!(
        "{}-{}",
        std::env::var("HOSTNAME").unwrap_or_else(|_| "lead-ingest".into()),
        std::process::id()
    );
    let worker_handle = tokio::spawn(worker::run(
        ctx,
        worker_id,
        cfg.job_lease_secs,
        cfg.worker_concurrency,
        stop_rx.clone(),
    ));

    let app = router(HttpState {
        db: pool,
        cfg: cfg.clone(),
        metrics,
    });
    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    tracing::info!(%addr, llm = %cfg.llm_provider, "lead-ingest listening");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            shutdown_signal().await;
            let _ = stop_tx.send(true);
        })
        .await?;
    // Let in-flight jobs finish (their leases protect against double work if we are killed).
    let _ = tokio::time::timeout(std::time::Duration::from_secs(25), worker_handle).await;
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let term = async {
        if let Ok(mut s) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = term => {} }
}
