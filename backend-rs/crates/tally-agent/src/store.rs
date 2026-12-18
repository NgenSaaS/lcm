//! Where the agent keeps its settings, its device credential and its journal.
//!
//! Windows: `%ProgramData%\NgenSaaS\TallyAgent` (the service runs as LocalSystem). The device
//! credential is encrypted with DPAPI in machine scope, so a copied file is useless on another PC.
//! Other systems (development only): `$TALLY_AGENT_HOME` or `~/.ngensaas-tally-agent`.

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub fn data_dir() -> PathBuf {
    if let Ok(h) = std::env::var("TALLY_AGENT_HOME") {
        if !h.trim().is_empty() {
            return PathBuf::from(h);
        }
    }
    #[cfg(windows)]
    {
        let base = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
        PathBuf::from(base).join("NgenSaaS").join("TallyAgent")
    }
    #[cfg(not(windows))]
    {
        let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
        PathBuf::from(home).join(".ngensaas-tally-agent")
    }
}

pub fn ensure_dir() -> Result<PathBuf> {
    let d = data_dir();
    std::fs::create_dir_all(d.join("logs")).with_context(|| format!("create {}", d.display()))?;
    Ok(d)
}

/// Settings shown in the setup page. Nothing secret lives here.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    /// e.g. `https://alpha.ngensaas.shop`
    pub workspace_address: String,
    pub workspace_name: String,
    pub agent_id: String,
    /// TallyPrime's XML port on this PC.
    pub tally_url: String,
    /// "Enable sync" switch on this PC.
    pub enabled: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            workspace_address: String::new(),
            workspace_name: String::new(),
            agent_id: String::new(),
            tally_url: "http://127.0.0.1:9000".into(),
            enabled: false,
        }
    }
}

impl Config {
    pub fn load() -> Config {
        std::fs::read_to_string(data_dir().join("config.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self) -> Result<()> {
        let d = ensure_dir()?;
        write_atomic(
            &d.join("config.json"),
            serde_json::to_string_pretty(self)?.as_bytes(),
        )
    }

    pub fn paired(&self) -> bool {
        !self.agent_id.is_empty() && load_credential().is_some()
    }
}

fn write_atomic(path: &std::path::Path, bytes: &[u8]) -> Result<()> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, bytes)?;
    restrict(&tmp);
    std::fs::rename(&tmp, path)?;
    Ok(())
}

#[cfg(unix)]
fn restrict(p: &std::path::Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn restrict(_p: &std::path::Path) {}

const CREDENTIAL_FILE: &str = "credential.dat";

pub fn save_credential(token: &str) -> Result<()> {
    let d = ensure_dir()?;
    let sealed = crate::secret::protect(token.as_bytes())?;
    write_atomic(&d.join(CREDENTIAL_FILE), &sealed)
}

pub fn load_credential() -> Option<String> {
    let sealed = std::fs::read(data_dir().join(CREDENTIAL_FILE)).ok()?;
    let plain = crate::secret::unprotect(&sealed).ok()?;
    String::from_utf8(plain)
        .ok()
        .filter(|s| s.starts_with("lta1."))
}

/// Forget the pairing on this PC (uninstall, or after the workspace revoked it).
pub fn forget_pairing() {
    let d = data_dir();
    let _ = std::fs::remove_file(d.join(CREDENTIAL_FILE));
    let mut c = Config::load();
    c.agent_id.clear();
    c.workspace_name.clear();
    c.enabled = false;
    let _ = c.save();
}

/// Local token for the setup page, made by the service. It sits in `ui\`, the one folder that
/// signed-in Windows users may read; the credential and settings folder is SYSTEM and
/// Administrators only (set by the installer).
pub fn ui_token() -> Result<String> {
    let dir = ensure_dir()?.join("ui");
    std::fs::create_dir_all(&dir)?;
    let p = dir.join("ui-token");
    if let Ok(t) = std::fs::read_to_string(&p) {
        let t = t.trim().to_string();
        if t.len() == 48 {
            return Ok(t);
        }
    }
    let mut b = [0u8; 24];
    rand::Rng::fill(&mut rand::thread_rng(), &mut b);
    let t = hex::encode(b);
    write_atomic(&p, t.as_bytes())?;
    Ok(t)
}

/// Read the setup-page token without creating it (the `open` command, run as the signed-in user).
pub fn read_ui_token() -> Option<String> {
    std::fs::read_to_string(data_dir().join("ui").join("ui-token"))
        .ok()
        .map(|t| t.trim().to_string())
        .filter(|t| t.len() == 48)
}
