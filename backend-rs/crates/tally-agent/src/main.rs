//! NgenSaaS Tally Agent.
//!
//! ```text
//! tally-agent service   Windows service entry point (started by the Service Control Manager)
//! tally-agent run       same work in the foreground (development, troubleshooting)
//! tally-agent open      open the setup page in the default browser (Start-menu shortcut)
//! tally-agent unpair    tell the workspace this PC is gone and delete the credential (uninstaller)
//! tally-agent --version
//! ```

mod clients;
mod runner;
mod secret;
mod store;
mod web;

use anyhow::Result;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

pub const SERVICE_NAME: &str = "NgenSaaSTallyAgent";

fn main() {
    let cmd = std::env::args().nth(1).unwrap_or_default();
    let code = match cmd.as_str() {
        "service" => service_entry(),
        "run" => {
            init_logging(true);
            block_on(serve(ctrl_c_stop()))
        }
        "open" => open_setup(),
        "unpair" => {
            init_logging(false);
            block_on(async {
                unpair_now().await;
                Ok(())
            })
        }
        "--version" | "version" => {
            println!("NgenSaaS Tally Agent {}", clients::VERSION);
            Ok(())
        }
        _ => {
            // Double-clicked: open the setup page.
            open_setup()
        }
    };
    if let Err(e) = code {
        eprintln!("{e:#}");
        std::process::exit(1);
    }
}

fn block_on<F: std::future::Future<Output = Result<()>>>(f: F) -> Result<()> {
    tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .worker_threads(2)
        .build()?
        .block_on(f)
}

fn init_logging(to_stdout: bool) {
    use tracing_subscriber::fmt;
    let filter = tracing_subscriber::EnvFilter::try_from_env("TALLY_AGENT_LOG")
        .unwrap_or_else(|_| "info".into());
    if to_stdout {
        let _ = fmt().with_env_filter(filter).try_init();
        return;
    }
    let Ok(dir) = store::ensure_dir() else { return };
    let path = dir.join("logs").join("agent.log");
    // Keep the log small: start over past 5 MB (the previous one is kept as agent.old.log).
    if std::fs::metadata(&path)
        .map(|m| m.len() > 5_000_000)
        .unwrap_or(false)
    {
        let _ = std::fs::rename(&path, dir.join("logs").join("agent.old.log"));
    }
    if let Ok(file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    {
        let _ = fmt()
            .with_env_filter(filter)
            .with_ansi(false)
            .with_writer(std::sync::Mutex::new(file))
            .try_init();
    }
}

fn ctrl_c_stop() -> tokio::sync::watch::Receiver<bool> {
    let (tx, rx) = tokio::sync::watch::channel(false);
    std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build();
        if let Ok(rt) = rt {
            rt.block_on(async {
                let _ = tokio::signal::ctrl_c().await;
            });
        }
        let _ = tx.send(true);
    });
    rx
}

/// Setup page + sync loop until `stop` turns true.
async fn serve(stop: tokio::sync::watch::Receiver<bool>) -> Result<()> {
    store::ensure_dir()?;
    let status = runner::shared();
    let kick = Arc::new(AtomicBool::new(false));
    let ui = web::Ui {
        status: status.clone(),
        token: store::ui_token()?,
        kick: kick.clone(),
    };
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", web::PORT)).await?;
    tracing::info!(
        version = clients::VERSION,
        "Tally agent started; setup page on 127.0.0.1:{}",
        web::PORT
    );
    let mut web_stop = stop.clone();
    let server = axum::serve(listener, web::router(ui)).with_graceful_shutdown(async move {
        while !*web_stop.borrow() {
            if web_stop.changed().await.is_err() {
                break;
            }
        }
    });
    let sync = tokio::spawn(runner::run(status, kick, stop));
    server.await?;
    let _ = sync.await;
    tracing::info!("Tally agent stopped");
    Ok(())
}

/// Revoke this PC in the workspace (best effort) and forget the credential either way.
pub async fn unpair_now() {
    let cfg = store::Config::load();
    if let Some(token) = store::load_credential() {
        let crm = clients::Crm::new(&cfg.workspace_address, Some(token));
        match tokio::time::timeout(std::time::Duration::from_secs(15), crm.unpair()).await {
            Ok(Ok(())) => tracing::info!("workspace revoked this PC"),
            Ok(Err(e)) => {
                tracing::warn!(error = %e, "could not tell the workspace; credential deleted anyway")
            }
            Err(_) => tracing::warn!("workspace did not answer; credential deleted anyway"),
        }
    }
    store::forget_pairing();
}

fn open_setup() -> Result<()> {
    let Some(token) = store::read_ui_token() else {
        anyhow::bail!(
            "The NgenSaaS Tally Agent service is not running. Start it in Windows Services, then try again."
        );
    };
    let url = format!("http://127.0.0.1:{}/?t={token}", web::PORT);
    #[cfg(windows)]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &url])
            .spawn()?;
    }
    #[cfg(not(windows))]
    {
        if std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .is_err()
        {
            println!("Open {url}");
        }
    }
    Ok(())
}

#[cfg(windows)]
fn service_entry() -> Result<()> {
    service::start()
}

#[cfg(not(windows))]
fn service_entry() -> Result<()> {
    anyhow::bail!("`service` runs only on Windows; use `run`")
}

#[cfg(windows)]
mod service {
    use super::*;
    use std::ffi::OsString;
    use std::time::Duration;
    use windows_service::service::{
        ServiceControl, ServiceControlAccept, ServiceExitCode, ServiceState, ServiceStatus,
        ServiceType,
    };
    use windows_service::service_control_handler::{self, ServiceControlHandlerResult};
    use windows_service::{define_windows_service, service_dispatcher};

    define_windows_service!(ffi_service_main, service_main);

    pub fn start() -> Result<()> {
        service_dispatcher::start(SERVICE_NAME, ffi_service_main)?;
        Ok(())
    }

    fn service_main(_args: Vec<OsString>) {
        init_logging(false);
        if let Err(e) = run_service() {
            tracing::error!(error = %e, "service failed");
        }
    }

    fn run_service() -> Result<()> {
        let (tx, rx) = tokio::sync::watch::channel(false);
        let handler = move |event| match event {
            ServiceControl::Stop | ServiceControl::Shutdown => {
                let _ = tx.send(true);
                ServiceControlHandlerResult::NoError
            }
            ServiceControl::Interrogate => ServiceControlHandlerResult::NoError,
            _ => ServiceControlHandlerResult::NotImplemented,
        };
        let status = service_control_handler::register(SERVICE_NAME, handler)?;
        let report = |state, accept, code| {
            let _ = status.set_service_status(ServiceStatus {
                service_type: ServiceType::OWN_PROCESS,
                current_state: state,
                controls_accepted: accept,
                exit_code: ServiceExitCode::Win32(code),
                checkpoint: 0,
                wait_hint: Duration::from_secs(10),
                process_id: None,
            });
        };
        report(
            ServiceState::Running,
            ServiceControlAccept::STOP | ServiceControlAccept::SHUTDOWN,
            0,
        );
        let result = block_on(serve(rx));
        report(
            ServiceState::Stopped,
            ServiceControlAccept::empty(),
            if result.is_ok() { 0 } else { 1 },
        );
        result
    }
}
