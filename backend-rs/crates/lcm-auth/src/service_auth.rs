//! Service-to-service request signing between the CRM and the lead-ingest microservice (ADR-0003).
//!
//! `X-LCM-Timestamp: <unix seconds>` and
//! `X-LCM-Signature: v1=<hex HMAC-SHA256(secret, "{ts}\n{METHOD}\n{path}\n{hex sha256(body)}")>`.
//! The receiver rejects signatures older than the allowed skew (replay window) and compares in
//! constant time. The shared secret (`INTERNAL_API_SECRET`, ≥ 32 chars) never travels on the wire.

use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};

pub const TIMESTAMP_HEADER: &str = "x-lcm-timestamp";
pub const SIGNATURE_HEADER: &str = "x-lcm-signature";
pub const MAX_SKEW_SECS: i64 = 300;

type HmacSha256 = Hmac<Sha256>;

fn canonical(ts: i64, method: &str, path: &str, body: &[u8]) -> String {
    let body_hash = hex::encode(Sha256::digest(body));
    format!("{ts}\n{}\n{path}\n{body_hash}", method.to_ascii_uppercase())
}

/// Signature header value for a request.
pub fn sign(secret: &str, ts: i64, method: &str, path: &str, body: &[u8]) -> String {
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("hmac accepts any key");
    mac.update(canonical(ts, method, path, body).as_bytes());
    format!("v1={}", hex::encode(mac.finalize().into_bytes()))
}

#[derive(Debug, PartialEq, Eq)]
pub enum VerifyError {
    NotConfigured,
    Missing,
    Stale,
    BadSignature,
}

/// Verify a signed request. `now` is unix seconds (injected for tests).
pub fn verify(
    secret: &str,
    ts_header: Option<&str>,
    sig_header: Option<&str>,
    method: &str,
    path: &str,
    body: &[u8],
    now: i64,
) -> Result<(), VerifyError> {
    if secret.len() < 32 {
        return Err(VerifyError::NotConfigured);
    }
    let (Some(ts), Some(sig)) = (ts_header, sig_header) else {
        return Err(VerifyError::Missing);
    };
    let ts: i64 = ts.trim().parse().map_err(|_| VerifyError::Missing)?;
    if (now - ts).abs() > MAX_SKEW_SECS {
        return Err(VerifyError::Stale);
    }
    let Some(hex_sig) = sig.trim().strip_prefix("v1=") else {
        return Err(VerifyError::BadSignature);
    };
    let Ok(given) = hex::decode(hex_sig) else {
        return Err(VerifyError::BadSignature);
    };
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("hmac accepts any key");
    mac.update(canonical(ts, method, path, body).as_bytes());
    mac.verify_slice(&given)
        .map_err(|_| VerifyError::BadSignature)
}

#[cfg(test)]
mod tests {
    use super::*;
    const S: &str = "0123456789abcdef0123456789abcdef-test";

    #[test]
    fn roundtrip_and_tamper_detection() {
        let sig = sign(S, 1000, "post", "/internal/v1/x", b"{\"a\":1}");
        assert_eq!(
            verify(
                S,
                Some("1000"),
                Some(&sig),
                "POST",
                "/internal/v1/x",
                b"{\"a\":1}",
                1010
            ),
            Ok(())
        );
        assert_eq!(
            verify(
                S,
                Some("1000"),
                Some(&sig),
                "POST",
                "/internal/v1/x",
                b"{\"a\":2}",
                1010
            ),
            Err(VerifyError::BadSignature)
        );
        assert_eq!(
            verify(
                S,
                Some("1000"),
                Some(&sig),
                "POST",
                "/internal/v1/y",
                b"{\"a\":1}",
                1010
            ),
            Err(VerifyError::BadSignature)
        );
        assert_eq!(
            verify(
                S,
                Some("1000"),
                Some(&sig),
                "POST",
                "/internal/v1/x",
                b"{\"a\":1}",
                2000
            ),
            Err(VerifyError::Stale)
        );
        assert_eq!(
            verify("short", Some("1000"), Some(&sig), "POST", "/x", b"", 1000),
            Err(VerifyError::NotConfigured)
        );
        assert_eq!(
            verify(S, None, Some(&sig), "POST", "/x", b"", 1000),
            Err(VerifyError::Missing)
        );
    }
}
