//! The sync loop that runs inside the Windows service.
//!
//! Every minute: check TallyPrime, report status to the workspace (and every 15 minutes upload the
//! ledger list of each open company for the mapping drop-downs). In between: long-poll the
//! workspace for invoice jobs and post them to Tally one at a time, in order.
//!
//! A journal of posted jobs makes a retry safe: if Tally accepted a voucher but the answer never
//! reached the workspace, the job comes back and the stored answer is reported instead of posting
//! the voucher a second time.

use crate::clients::{machine_name, Crm, Job, NotPaired, Tally};
use crate::store::{self, Config};
use lcm_tally::{parse_import_reply, ImportReply};
use serde::Serialize;
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub paired: bool,
    pub workspace_address: String,
    pub workspace_name: String,
    pub enabled: bool,
    pub tally_url: String,
    pub tally_reachable: Option<bool>,
    pub tally_companies: Vec<String>,
    pub workspace_reachable: Option<bool>,
    pub paused_by_workspace: bool,
    pub update_required: bool,
    pub last_sent: Option<String>,
    pub last_sent_at: Option<chrono::DateTime<chrono::Utc>>,
    pub sent_since_start: u64,
    pub last_error: Option<String>,
    pub version: &'static str,
}

pub type Shared = Arc<Mutex<Status>>;

pub fn shared() -> Shared {
    Arc::new(Mutex::new(Status {
        version: crate::clients::VERSION,
        ..Default::default()
    }))
}

fn set(s: &Shared, f: impl FnOnce(&mut Status)) {
    let mut g = s.lock().unwrap_or_else(|p| p.into_inner());
    f(&mut g);
}

// ── journal ──────────────────────────────────────────────────────────────────────────────────

const JOURNAL_KEEP: usize = 2000;

#[derive(Serialize, serde::Deserialize)]
struct Entry {
    job: String,
    reply: ImportReply,
}

fn journal_path() -> std::path::PathBuf {
    store::data_dir().join("journal.jsonl")
}

fn journal_find(job: &str) -> Option<ImportReply> {
    let text = std::fs::read_to_string(journal_path()).ok()?;
    text.lines()
        .rev()
        .filter_map(|l| serde_json::from_str::<Entry>(l).ok())
        .find(|e| e.job == job)
        .map(|e| e.reply)
}

fn journal_add(job: &str, reply: &ImportReply) {
    let path = journal_path();
    let mut lines: VecDeque<String> = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .lines()
        .map(str::to_string)
        .collect();
    if let Ok(l) = serde_json::to_string(&Entry {
        job: job.to_string(),
        reply: reply.clone(),
    }) {
        lines.push_back(l);
    }
    while lines.len() > JOURNAL_KEEP {
        lines.pop_front();
    }
    let _ = store::ensure_dir();
    let body: String = lines.into_iter().map(|l| l + "\n").collect();
    let _ = std::fs::write(path, body);
}

// ── loop ─────────────────────────────────────────────────────────────────────────────────────

const HEARTBEAT: Duration = Duration::from_secs(60);
const LEDGER_UPLOAD: Duration = Duration::from_secs(15 * 60);

pub async fn run(
    status: Shared,
    kick: std::sync::Arc<std::sync::atomic::AtomicBool>,
    stop: tokio::sync::watch::Receiver<bool>,
) {
    let mut last_heartbeat: Option<Instant> = None;
    let mut last_ledgers: Option<Instant> = None;
    let mut backoff = Duration::from_secs(30);
    let mut reachable = false;
    loop {
        if *stop.borrow() {
            return;
        }
        // The setup page changed something: check Tally and the workspace now.
        if kick.swap(false, std::sync::atomic::Ordering::SeqCst) {
            last_heartbeat = None;
            last_ledgers = None;
            backoff = Duration::from_secs(30);
        }
        let cfg = Config::load();
        let token = store::load_credential();
        set(&status, |s| {
            s.paired = cfg.paired();
            s.workspace_address = cfg.workspace_address.clone();
            s.workspace_name = cfg.workspace_name.clone();
            s.enabled = cfg.enabled;
            s.tally_url = cfg.tally_url.clone();
        });
        let (Some(token), true) = (token, cfg.paired()) else {
            sleep(&stop, &kick, Duration::from_secs(5)).await;
            continue;
        };
        let crm = Crm::new(&cfg.workspace_address, Some(token));
        let tally = Tally::new(&cfg.tally_url);

        if last_heartbeat
            .map(|t| t.elapsed() >= HEARTBEAT)
            .unwrap_or(true)
        {
            last_heartbeat = Some(Instant::now());
            let (companies, err) = match tally.companies().await {
                Ok(c) => (c, None),
                Err(e) => (Vec::new(), Some(e.to_string())),
            };
            reachable = err.is_none();
            set(&status, |s| {
                s.tally_reachable = Some(reachable);
                s.tally_companies = companies.clone();
            });
            match crm
                .heartbeat(&machine_name(), reachable, &companies, err.as_deref())
                .await
            {
                Ok(v) => set(&status, |s| {
                    s.workspace_reachable = Some(true);
                    s.paused_by_workspace =
                        v.get("paused").and_then(|x| x.as_bool()).unwrap_or(false);
                    s.update_required = v
                        .get("updateRequired")
                        .and_then(|x| x.as_bool())
                        .unwrap_or(false);
                }),
                Err(e) if e.is::<NotPaired>() => {
                    tracing::warn!("workspace revoked this PC; forgetting the pairing");
                    store::forget_pairing();
                    set(&status, |s| s.last_error = Some(NotPaired.to_string()));
                    continue;
                }
                Err(e) => set(&status, |s| {
                    s.workspace_reachable = Some(false);
                    s.last_error = Some(e.to_string());
                }),
            }
            if reachable
                && last_ledgers
                    .map(|t| t.elapsed() >= LEDGER_UPLOAD)
                    .unwrap_or(true)
            {
                last_ledgers = Some(Instant::now());
                for company in &companies {
                    match tally.ledgers(company).await {
                        Ok(l) => {
                            if let Err(e) = crm.put_ledgers(company, &l).await {
                                tracing::warn!(error = %e, company, "ledger upload failed");
                            }
                        }
                        Err(e) => tracing::warn!(error = %e, company, "ledger read failed"),
                    }
                }
            }
        }

        if !cfg.enabled {
            sleep(&stop, &kick, Duration::from_secs(5)).await;
            continue;
        }
        if !reachable {
            // Tally closed: take no jobs; they wait safely in the workspace.
            sleep(&stop, &kick, backoff).await;
            backoff = (backoff * 2).min(Duration::from_secs(300));
            last_heartbeat = None;
            continue;
        }
        backoff = Duration::from_secs(30);

        let jobs = tokio::select! {
            r = crm.jobs() => r,
            _ = wait_stop(stop.clone()) => return,
        };
        match jobs {
            Ok((jobs, paused)) => {
                set(&status, |s| s.paused_by_workspace = paused);
                for job in jobs {
                    if !post_one(&crm, &tally, &job, &status).await {
                        reachable = false;
                        break;
                    }
                }
            }
            Err(e) if e.is::<NotPaired>() => {
                store::forget_pairing();
                set(&status, |s| s.last_error = Some(NotPaired.to_string()));
            }
            Err(e) => {
                set(&status, |s| {
                    s.workspace_reachable = Some(false);
                    s.last_error = Some(e.to_string());
                });
                sleep(&stop, &kick, Duration::from_secs(15)).await;
            }
        }
    }
}

/// Post one voucher. `false` when Tally stopped answering (the job goes back to the queue).
async fn post_one(crm: &Crm, tally: &Tally, job: &Job, status: &Shared) -> bool {
    let reply = match journal_find(&job.job_id) {
        Some(r) => r,
        None => match tally.post(&job.xml).await {
            Ok(text) => {
                let r = parse_import_reply(&text);
                journal_add(&job.job_id, &r);
                r
            }
            Err(e) => {
                let msg = e.to_string();
                let _ = crm.unreachable(&job.job_id, &msg).await;
                set(status, |s| {
                    s.tally_reachable = Some(false);
                    s.last_error = Some(msg);
                });
                return false;
            }
        },
    };
    if let Err(e) = crm.posted(&job.job_id, &reply).await {
        // The journal keeps the answer; it is reported when the job comes back.
        tracing::warn!(error = %e, job = job.job_id, "result not recorded yet");
    }
    set(status, |s| {
        if reply.ok() {
            s.last_sent = Some(format!("{} → {}", job.invoice_number, job.company_name));
            s.last_sent_at = Some(chrono::Utc::now());
            s.sent_since_start += 1;
            s.last_error = None;
        } else {
            s.last_error = Some(format!(
                "Tally refused {}: {}",
                job.invoice_number,
                reply.messages.join("; ")
            ));
        }
    });
    true
}

async fn sleep(
    stop: &tokio::sync::watch::Receiver<bool>,
    kick: &std::sync::atomic::AtomicBool,
    d: Duration,
) {
    // Short steps so a change on the setup page is picked up within a second.
    let until = Instant::now() + d;
    while Instant::now() < until {
        if *stop.borrow() || kick.load(std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(500).min(until - Instant::now())).await;
    }
}

async fn wait_stop(mut stop: tokio::sync::watch::Receiver<bool>) {
    while !*stop.borrow() {
        if stop.changed().await.is_err() {
            std::future::pending::<()>().await;
        }
    }
}
