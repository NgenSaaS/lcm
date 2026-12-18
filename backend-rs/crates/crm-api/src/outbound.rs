//! Guard for server-side HTTP requests to URLs that tenants configure (partner webhooks, …).
//!
//! Without it a workspace admin could point the server at internal services (other containers,
//! the database proxy, cloud metadata at 169.254.169.254). The URL must be https (http allowed
//! outside production), its host must resolve only to public addresses, the request is pinned to
//! the address that was checked (no DNS-rebinding window) and redirects are not followed.
//! `OUTBOUND_ALLOW_PRIVATE=true` lifts the address check for local development; it is ignored in
//! production.

use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

fn production() -> bool {
    std::env::var("ENVIRONMENT")
        .map(|e| e == "production")
        .unwrap_or(false)
}

fn allow_private() -> bool {
    !production()
        && std::env::var("OUTBOUND_ALLOW_PRIVATE")
            .map(|v| matches!(v.as_str(), "1" | "true" | "yes"))
            .unwrap_or(false)
}

/// True for addresses a tenant-configured URL must never reach.
pub fn is_internal(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || v4.is_documentation()
                || o[0] == 0
                || (o[0] == 100 && (64..=127).contains(&o[1])) // CGNAT 100.64/10
                || (o[0] == 192 && o[1] == 0 && o[2] == 0) // 192.0.0/24
                || (o[0] == 198 && (o[1] == 18 || o[1] == 19)) // benchmarking
                || o[0] >= 240
        }
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_internal(IpAddr::V4(v4));
            }
            let s = v6.segments();
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (s[0] & 0xfe00) == 0xfc00 // unique local fc00::/7
                || (s[0] & 0xffc0) == 0xfe80 // link local
                || (s[0] == 0x2001 && s[1] == 0x0db8) // documentation
        }
    }
}

/// Validate `raw` and return a client pinned to the checked address plus the parsed URL.
pub async fn checked_client(raw: &str) -> Result<(reqwest::Client, reqwest::Url), String> {
    let url = reqwest::Url::parse(raw.trim()).map_err(|_| "Enter a valid URL".to_string())?;
    match url.scheme() {
        "https" => {}
        "http" if !production() => {}
        _ => return Err("The URL must start with https://".into()),
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Credentials in the URL are not allowed".into());
    }
    let host = url.host_str().ok_or("The URL has no host")?.to_string();
    let port = url.port_or_known_default().unwrap_or(443);
    let addrs: Vec<SocketAddr> = tokio::time::timeout(
        Duration::from_secs(5),
        tokio::net::lookup_host((host.trim_matches(['[', ']']), port)),
    )
    .await
    .map_err(|_| "Could not resolve the host in time".to_string())?
    .map_err(|_| format!("Could not resolve {host}"))?
    .collect();
    if addrs.is_empty() {
        return Err(format!("Could not resolve {host}"));
    }
    if !allow_private() && addrs.iter().any(|a| is_internal(a.ip())) {
        return Err(
            "That address points to a private or internal network and is not allowed".into(),
        );
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .resolve(&host, addrs[0])
        .build()
        .map_err(|e| e.to_string())?;
    Ok((client, url))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn internal_ranges() {
        for ip in [
            "127.0.0.1",
            "10.1.2.3",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "::1",
            "fd00::1",
            "fe80::1",
            "::ffff:10.0.0.1",
        ] {
            assert!(is_internal(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"] {
            assert!(!is_internal(ip.parse().unwrap()), "{ip}");
        }
    }

    #[tokio::test]
    async fn rejects_bad_urls() {
        assert!(checked_client("ftp://example.com/x").await.is_err());
        assert!(checked_client("http://user:pw@example.com/").await.is_err());
        assert!(checked_client("not a url").await.is_err());
        assert!(checked_client("http://127.0.0.1:8080/api").await.is_err());
        assert!(checked_client("http://169.254.169.254/latest/meta-data")
            .await
            .is_err());
        assert!(checked_client("http://localhost/").await.is_err());
    }
}
