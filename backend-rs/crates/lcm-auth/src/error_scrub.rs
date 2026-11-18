//! Error responses without internal details (finding M1).
//!
//! Handlers historically put `e.to_string()` of database, HTTP-client and I/O errors into the
//! JSON `detail`. This middleware is the single place that stops those details reaching
//! clients: every 500 gets a generic message, and any other error whose text looks like it came
//! from a driver or the OS is replaced too. The original text is logged with the request id,
//! which is returned to the client (`requestId`) so support can find the log line.
//! Deliberate messages ("Client not found", validation errors) pass through unchanged.

use axum::body::Body;
use axum::extract::Request;
use axum::http::{header, HeaderValue, StatusCode};
use axum::middleware::Next;
use axum::response::Response;
use serde_json::Value;

const MAX_ERROR_BODY: usize = 256 * 1024;

const INTERNAL_MARKERS: &[&str] = &[
    "error returned from database",
    "sqlx",
    "sqlstate",
    "violates ",
    "relation \"",
    "column \"",
    "syntax error",
    "pool timed out",
    "connection refused",
    "connection reset",
    "deadlock detected",
    "duplicate key value",
    "permission denied for",
    "invalid input syntax",
    "no rows returned",
    "error decoding",
    "unexpected null",
    "error sending request",
    "tcp connect error",
    "dns error",
    "os error",
    "panicked",
    "backtrace",
    "redis",
    "pgbouncer",
    "postgres://",
    "/app/",
    "/home/",
    "src/",
    ".rs:",
];

/// True when an error message looks like it came from a library, driver or the OS.
pub fn looks_internal(detail: &str) -> bool {
    let d = detail.to_ascii_lowercase();
    INTERNAL_MARKERS.iter().any(|m| d.contains(m))
}

fn generic(status: StatusCode) -> &'static str {
    match status.as_u16() {
        500 => "Something went wrong on our side. Please try again; if it keeps happening, contact support with the request id.",
        502..=504 => "A service we depend on is unavailable. Please try again shortly.",
        _ => "The request could not be completed.",
    }
}

/// Axum middleware: `.layer(axum::middleware::from_fn(lcm_auth::error_scrub::scrub_errors))`.
pub async fn scrub_errors(req: Request, next: Next) -> Response {
    let request_id = req
        .headers()
        .get("x-request-id")
        .and_then(|v| v.to_str().ok())
        .filter(|s| s.len() <= 128)
        .map(str::to_string)
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let path = req.uri().path().to_string();
    let res = next.run(req).await;
    let status = res.status();
    if !(status.is_client_error() || status.is_server_error()) {
        return res;
    }
    let is_json = res
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|c| c.starts_with("application/json"));
    if !is_json {
        return res;
    }
    let (mut parts, body) = res.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, MAX_ERROR_BODY).await else {
        parts.headers.remove(header::CONTENT_LENGTH);
        return Response::from_parts(
            parts,
            Body::from(format!(
                "{{\"detail\":\"{}\",\"requestId\":\"{request_id}\"}}",
                generic(status)
            )),
        );
    };
    let Ok(mut v) = serde_json::from_slice::<Value>(&bytes) else {
        return Response::from_parts(parts, Body::from(bytes));
    };
    let mut scrubbed = false;
    if let Some(obj) = v.as_object_mut() {
        for key in ["detail", "error", "message"] {
            let Some(text) = obj.get(key).and_then(|x| x.as_str()).map(str::to_string) else {
                continue;
            };
            if status == StatusCode::INTERNAL_SERVER_ERROR || looks_internal(&text) {
                tracing::error!(%request_id, status = status.as_u16(), %path, detail = %text, "error detail hidden from client");
                obj.insert(key.to_string(), Value::String(generic(status).to_string()));
                scrubbed = true;
            }
        }
        if scrubbed {
            obj.insert("requestId".into(), Value::String(request_id.clone()));
        }
    }
    if !scrubbed {
        return Response::from_parts(parts, Body::from(bytes));
    }
    parts.headers.remove(header::CONTENT_LENGTH);
    if let Ok(h) = HeaderValue::from_str(&request_id) {
        parts.headers.insert("x-request-id", h);
    }
    Response::from_parts(
        parts,
        Body::from(serde_json::to_vec(&v).unwrap_or_default()),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::routing::get;
    use axum::{Json, Router};
    use serde_json::json;
    use tower::ServiceExt;

    async fn hit(app: &Router, path: &str) -> (StatusCode, Value) {
        let res = app
            .clone()
            .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
            .await
            .unwrap();
        let st = res.status();
        let b = axum::body::to_bytes(res.into_body(), 1 << 20)
            .await
            .unwrap();
        (st, serde_json::from_slice(&b).unwrap_or(Value::Null))
    }

    #[tokio::test]
    async fn hides_driver_errors_keeps_business_messages() {
        let app = Router::new()
            .route("/db", get(|| async {
                (StatusCode::BAD_REQUEST, Json(json!({"detail": "error returned from database: duplicate key value violates unique constraint \"clients_email_key\""})))
            }))
            .route("/boom", get(|| async { (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"detail": "Client not found"}))) }))
            .route("/biz", get(|| async { (StatusCode::NOT_FOUND, Json(json!({"detail": "Client not found"}))) }))
            .route("/ok", get(|| async { Json(json!({"detail": "error returned from database"})) }))
            .layer(axum::middleware::from_fn(scrub_errors));
        let (st, v) = hit(&app, "/db").await;
        assert_eq!(st, StatusCode::BAD_REQUEST);
        assert!(!v["detail"].as_str().unwrap().contains("clients_email_key"));
        assert!(v["requestId"].is_string());
        let (_, v) = hit(&app, "/boom").await;
        assert!(v["detail"]
            .as_str()
            .unwrap()
            .starts_with("Something went wrong"));
        let (_, v) = hit(&app, "/biz").await;
        assert_eq!(v["detail"], "Client not found");
        assert!(v.get("requestId").is_none());
        let (_, v) = hit(&app, "/ok").await;
        assert_eq!(
            v["detail"], "error returned from database",
            "successes untouched"
        );
    }
}
