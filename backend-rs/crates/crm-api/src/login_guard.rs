//! Per-account sign-in lockout. The IP rate limit alone does not stop a password-guessing run
//! spread across many addresses against one account, so failed attempts are also counted per
//! (workspace, e-mail). After `LOGIN_LOCKOUT_ATTEMPTS` failures (default 10) within
//! `LOGIN_LOCKOUT_MINUTES` (default 15) the account refuses sign-in — even with the right
//! password — until the window ends. Unknown e-mails are counted the same way, so the response
//! never reveals whether an account exists. Counters live in Redis (shared by all API instances)
//! with an in-process fallback for local runs without Redis.

use crate::state::AppState;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

fn attempts() -> u64 {
    std::env::var("LOGIN_LOCKOUT_ATTEMPTS")
        .ok()
        .and_then(|v| v.parse().ok())
        .filter(|n: &u64| *n > 0)
        .unwrap_or(10)
}

fn window_secs() -> u64 {
    std::env::var("LOGIN_LOCKOUT_MINUTES")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .filter(|n| *n > 0)
        .unwrap_or(15)
        * 60
}

fn key(scope: &str, email: &str) -> String {
    let h = Sha256::digest(format!(
        "{}:{}",
        scope.to_lowercase(),
        email.trim().to_lowercase()
    ));
    format!("crm:login_fail:{}", hex::encode(h))
}

static LOCAL: Mutex<Option<HashMap<String, (u64, Instant)>>> = Mutex::new(None);

fn local_get(k: &str) -> Option<(u64, u64)> {
    let mut g = LOCAL.lock().ok()?;
    let map = g.get_or_insert_with(HashMap::new);
    let (n, start) = *map.get(k)?;
    let elapsed = start.elapsed().as_secs();
    if elapsed >= window_secs() {
        map.remove(k);
        return None;
    }
    Some((n, window_secs() - elapsed))
}

/// Seconds until sign-in is allowed again, when the account is locked.
pub async fn locked_for(state: &AppState, scope: &str, email: &str) -> Option<u64> {
    let k = key(scope, email);
    if let Some(mut conn) = state.redis.clone() {
        let res: Result<(Option<u64>, i64), _> = redis::pipe()
            .cmd("GET")
            .arg(&k)
            .cmd("TTL")
            .arg(&k)
            .query_async(&mut conn)
            .await;
        if let Ok((n, ttl)) = res {
            return (n.unwrap_or(0) >= attempts()).then(|| ttl.max(1) as u64);
        }
    }
    local_get(&k).and_then(|(n, left)| (n >= attempts()).then_some(left))
}

pub async fn record_failure(state: &AppState, scope: &str, email: &str) {
    let k = key(scope, email);
    let n = crate::middleware_layer::redis_window_hit(&state.redis, &k, window_secs()).await;
    let n = match n {
        Some(n) => n,
        None => {
            let Ok(mut g) = LOCAL.lock() else { return };
            let map = g.get_or_insert_with(HashMap::new);
            if map.len() > 50_000 {
                map.retain(|_, (_, t)| t.elapsed() < Duration::from_secs(window_secs()));
            }
            let e = map.entry(k).or_insert((0, Instant::now()));
            if e.1.elapsed().as_secs() >= window_secs() {
                *e = (0, Instant::now());
            }
            e.0 += 1;
            e.0
        }
    };
    if n == attempts() {
        tracing::warn!(scope, "account locked after repeated failed sign-ins");
    }
}

pub async fn clear(state: &AppState, scope: &str, email: &str) {
    let k = key(scope, email);
    if let Some(mut conn) = state.redis.clone() {
        let _: Result<i64, _> = redis::cmd("DEL").arg(&k).query_async(&mut conn).await;
    }
    if let Ok(mut g) = LOCAL.lock() {
        if let Some(map) = g.as_mut() {
            map.remove(&k);
        }
    }
}

pub fn locked_response(secs: u64) -> axum::response::Response {
    use axum::response::IntoResponse;
    let minutes = secs.div_ceil(60).max(1);
    let mut res = (
        axum::http::StatusCode::TOO_MANY_REQUESTS,
        axum::Json(serde_json::json!({
            "detail": format!("Too many failed sign-in attempts. Try again in {minutes} minute(s) or reset your password."),
            "code": "account_locked",
            "retryAfterSeconds": secs,
        })),
    )
        .into_response();
    if let Ok(v) = axum::http::HeaderValue::from_str(&secs.to_string()) {
        res.headers_mut().insert(axum::http::header::RETRY_AFTER, v);
    }
    res
}
