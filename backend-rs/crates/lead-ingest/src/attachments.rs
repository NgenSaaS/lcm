//! Attachment safety gate.
//!
//! Attachments are untrusted. This version records metadata only and **never** feeds attachment
//! content to the classifier. Before any future content processing (e.g. handing a PDF to
//! `lcm-doc-extract`) an attachment must pass: extension/MIME allow-list, size limit, magic-byte
//! sniffing, and a ClamAV scan (`CLAMAV_ADDR`). Without ClamAV the attachment stays
//! `scan_unavailable` and is not processed.

use crate::adapters::AttachmentMeta;
use anyhow::{bail, Context, Result};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

pub const MAX_ATTACHMENT_BYTES: i64 = 15 * 1024 * 1024;

const ALLOWED: &[(&str, &[&str])] = &[
    ("pdf", &["application/pdf"]),
    ("png", &["image/png", "image"]),
    ("jpg", &["image/jpeg", "image"]),
    ("jpeg", &["image/jpeg", "image"]),
    (
        "xlsx",
        &["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    ),
    (
        "docx",
        &["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ),
    ("csv", &["text/csv", "text/plain"]),
];

/// Initial scan status from metadata alone.
pub fn assess(meta: &AttachmentMeta, clamav_configured: bool) -> &'static str {
    let ext = meta
        .filename
        .as_deref()
        .and_then(|f| f.rsplit_once('.'))
        .map(|(_, e)| e.to_ascii_lowercase());
    let ct = meta
        .content_type
        .as_deref()
        .unwrap_or("")
        .to_ascii_lowercase();
    let allowed = match ext.as_deref() {
        Some(e) => ALLOWED.iter().any(|(x, mimes)| {
            *x == e && (ct.is_empty() || mimes.iter().any(|m| ct.starts_with(m)))
        }),
        // WhatsApp media without a filename: accept images/PDF by MIME only.
        None => ct.starts_with("image") || ct == "application/pdf" || ct == "document",
    };
    if !allowed {
        return "rejected_type";
    }
    if meta.size_bytes.is_some_and(|n| n > MAX_ATTACHMENT_BYTES) {
        return "too_large";
    }
    if clamav_configured {
        "pending"
    } else {
        "scan_unavailable"
    }
}

/// Magic-byte check for downloaded bytes against the declared extension.
pub fn sniff_matches(ext: &str, bytes: &[u8]) -> bool {
    match ext.to_ascii_lowercase().as_str() {
        "pdf" => bytes.starts_with(b"%PDF-"),
        "png" => bytes.starts_with(&[0x89, b'P', b'N', b'G']),
        "jpg" | "jpeg" => bytes.starts_with(&[0xFF, 0xD8, 0xFF]),
        "xlsx" | "docx" => bytes.starts_with(b"PK\x03\x04"),
        "csv" => !bytes.contains(&0) && std::str::from_utf8(bytes).is_ok(),
        _ => false,
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum ScanResult {
    Clean,
    Infected(String),
}

/// Stream bytes to clamd (`INSTREAM`) and parse the verdict.
pub async fn clamav_scan(addr: &str, bytes: &[u8]) -> Result<ScanResult> {
    let mut stream = tokio::time::timeout(
        std::time::Duration::from_secs(10),
        tokio::net::TcpStream::connect(addr),
    )
    .await
    .context("clamd connect timeout")?
    .context("clamd connect")?;
    stream.write_all(b"zINSTREAM\0").await?;
    for chunk in bytes.chunks(64 * 1024) {
        stream
            .write_all(&(chunk.len() as u32).to_be_bytes())
            .await?;
        stream.write_all(chunk).await?;
    }
    stream.write_all(&0u32.to_be_bytes()).await?;
    let mut reply = Vec::new();
    tokio::time::timeout(
        std::time::Duration::from_secs(30),
        stream.read_to_end(&mut reply),
    )
    .await
    .context("clamd reply timeout")??;
    let text = String::from_utf8_lossy(&reply)
        .trim_end_matches('\0')
        .trim()
        .to_string();
    if text.ends_with("OK") {
        Ok(ScanResult::Clean)
    } else if let Some(sig) = text.strip_suffix("FOUND") {
        Ok(ScanResult::Infected(
            sig.trim().trim_start_matches("stream:").trim().to_string(),
        ))
    } else {
        bail!("unexpected clamd reply: {text}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn meta(name: &str, ct: &str, size: i64) -> AttachmentMeta {
        AttachmentMeta {
            filename: Some(name.into()),
            content_type: Some(ct.into()),
            size_bytes: Some(size),
            provider_ref: None,
        }
    }

    #[test]
    fn allow_list_and_limits() {
        assert_eq!(
            assess(&meta("pl.pdf", "application/pdf", 10), false),
            "scan_unavailable"
        );
        assert_eq!(
            assess(&meta("pl.pdf", "application/pdf", 10), true),
            "pending"
        );
        assert_eq!(
            assess(&meta("x.exe", "application/octet-stream", 10), true),
            "rejected_type"
        );
        assert_eq!(
            assess(&meta("x.pdf", "application/x-msdownload", 10), true),
            "rejected_type"
        );
        assert_eq!(
            assess(
                &meta("big.pdf", "application/pdf", MAX_ATTACHMENT_BYTES + 1),
                true
            ),
            "too_large"
        );
    }

    #[test]
    fn magic_bytes() {
        assert!(sniff_matches("pdf", b"%PDF-1.7 ..."));
        assert!(!sniff_matches("pdf", b"MZ\x90\x00"));
        assert!(sniff_matches("xlsx", b"PK\x03\x04rest"));
    }
}
