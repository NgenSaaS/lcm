//! Memory-safe ZIP unpack: zip-slip + zip-bomb guards.

use crate::config::ExtractConfig;
use std::io::{Cursor, Read};
use std::path::{Component, Path};
use thiserror::Error;
use zip::ZipArchive;

#[derive(Debug, Error)]
pub enum ZipSandboxError {
    #[error("invalid zip archive: {0}")]
    Invalid(String),
    #[error("zip-slip: rejected path {0}")]
    ZipSlip(String),
    #[error("zip-bomb: uncompressed entry {0} exceeds {1} bytes")]
    ZipBomb(String, u64),
    #[error("too many zip entries ({0} > {1})")]
    TooManyEntries(usize, usize),
    #[error("nested zip archives are not allowed")]
    NestedZip,
}

#[derive(Clone, Debug)]
pub struct UnzippedEntry {
    pub filename: String,
    pub bytes: Vec<u8>,
}

/// Unpack `bytes` in memory with zip-slip / zip-bomb checks. Nested zips are rejected.
pub fn safe_unzip(
    bytes: &[u8],
    cfg: &ExtractConfig,
) -> Result<Vec<UnzippedEntry>, ZipSandboxError> {
    let cursor = Cursor::new(bytes);
    let mut archive =
        ZipArchive::new(cursor).map_err(|e| ZipSandboxError::Invalid(e.to_string()))?;
    let len = archive.len();
    if len > cfg.max_zip_entries {
        return Err(ZipSandboxError::TooManyEntries(len, cfg.max_zip_entries));
    }

    let mut out = Vec::with_capacity(len);
    for i in 0..len {
        let file = archive
            .by_index(i)
            .map_err(|e| ZipSandboxError::Invalid(e.to_string()))?;
        if file.is_dir() {
            continue;
        }
        let raw_name = file.name().to_string();
        let safe_name = sanitize_zip_name(&raw_name)
            .ok_or_else(|| ZipSandboxError::ZipSlip(raw_name.clone()))?;
        let lower = safe_name.to_lowercase();
        if lower.ends_with(".zip") {
            return Err(ZipSandboxError::NestedZip);
        }
        let declared = file.size();
        if declared > cfg.max_uncompressed_bytes {
            return Err(ZipSandboxError::ZipBomb(
                safe_name,
                cfg.max_uncompressed_bytes,
            ));
        }
        let mut buf = Vec::new();
        let mut limited = file.take(cfg.max_uncompressed_bytes + 1);
        limited
            .read_to_end(&mut buf)
            .map_err(|e| ZipSandboxError::Invalid(e.to_string()))?;
        if buf.len() as u64 > cfg.max_uncompressed_bytes {
            return Err(ZipSandboxError::ZipBomb(
                safe_name,
                cfg.max_uncompressed_bytes,
            ));
        }
        out.push(UnzippedEntry {
            filename: safe_name,
            bytes: buf,
        });
    }
    Ok(out)
}

fn sanitize_zip_name(name: &str) -> Option<String> {
    if name.contains('\0') {
        return None;
    }
    let normalized = name.trim().replace('\\', "/");
    if normalized.is_empty() {
        return None;
    }
    if normalized.starts_with('/')
        || Path::new(&normalized).is_absolute()
        || normalized.chars().nth(1) == Some(':')
    {
        return None;
    }
    let path = Path::new(&normalized);
    let mut parts = Vec::new();
    for c in path.components() {
        match c {
            Component::Normal(s) => {
                let s = s.to_string_lossy();
                if s.is_empty() || s == "." || s == ".." {
                    return None;
                }
                parts.push(s.to_string());
            }
            Component::CurDir => continue,
            _ => return None,
        }
    }
    if parts.is_empty() {
        return None;
    }
    Some(parts.join("/"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn cfg() -> ExtractConfig {
        let mut c = ExtractConfig::from_env();
        c.max_uncompressed_bytes = 1024;
        c.max_zip_entries = 8;
        c
    }

    fn zip_one(name: &str, payload: &[u8]) -> Vec<u8> {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut w = ZipWriter::new(&mut buf);
            w.start_file(name, SimpleFileOptions::default()).unwrap();
            w.write_all(payload).unwrap();
            w.finish().unwrap();
        }
        buf.into_inner()
    }

    #[test]
    fn rejects_zip_slip() {
        let bytes = zip_one("../etc/passwd", b"nope");
        let err = safe_unzip(&bytes, &cfg()).unwrap_err();
        assert!(matches!(err, ZipSandboxError::ZipSlip(_)));
    }

    #[test]
    fn rejects_zip_bomb_declared_size() {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut w = ZipWriter::new(&mut buf);
            w.start_file("big.txt", SimpleFileOptions::default())
                .unwrap();
            w.write_all(&[b'a'; 2000]).unwrap();
            w.finish().unwrap();
        }
        let bytes = buf.into_inner();
        let err = safe_unzip(&bytes, &cfg()).unwrap_err();
        assert!(matches!(err, ZipSandboxError::ZipBomb(_, _)));
    }

    #[test]
    fn accepts_plain_pdf_name() {
        let bytes = zip_one("docs/invoice.pdf", b"%PDF-1.4");
        let out = safe_unzip(&bytes, &cfg()).unwrap();
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].filename, "docs/invoice.pdf");
        assert_eq!(out[0].bytes, b"%PDF-1.4");
    }

    #[test]
    fn rejects_absolute_unix_path() {
        let bytes = zip_one("/etc/passwd", b"nope");
        let err = safe_unzip(&bytes, &cfg()).unwrap_err();
        assert!(matches!(err, ZipSandboxError::ZipSlip(_)));
    }

    #[test]
    fn rejects_backslash_traversal() {
        let bytes = zip_one("docs\\..\\secret.txt", b"nope");
        let err = safe_unzip(&bytes, &cfg()).unwrap_err();
        assert!(matches!(err, ZipSandboxError::ZipSlip(_)));
    }

    #[test]
    fn rejects_nested_zip_entry() {
        let bytes = zip_one("inner.zip", b"PK\x03\x04");
        let err = safe_unzip(&bytes, &cfg()).unwrap_err();
        assert!(matches!(err, ZipSandboxError::NestedZip));
    }

    #[test]
    fn rejects_too_many_entries() {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut w = ZipWriter::new(&mut buf);
            for i in 0..9 {
                w.start_file(format!("f{i}.pdf"), SimpleFileOptions::default())
                    .unwrap();
                w.write_all(b"%PDF").unwrap();
            }
            w.finish().unwrap();
        }
        let err = safe_unzip(&buf.into_inner(), &cfg()).unwrap_err();
        assert!(matches!(err, ZipSandboxError::TooManyEntries(9, 8)));
    }

    #[test]
    fn empty_zip_returns_empty_vec() {
        let mut buf = Cursor::new(Vec::new());
        {
            let w = ZipWriter::new(&mut buf);
            w.finish().unwrap();
        }
        let out = safe_unzip(&buf.into_inner(), &cfg()).unwrap();
        assert!(out.is_empty());
    }

    #[test]
    fn streamed_read_over_cap_is_zip_bomb() {
        let mut c = cfg();
        c.max_uncompressed_bytes = 16;
        let bytes = zip_one("big.pdf", &[b'x'; 64]);
        let err = safe_unzip(&bytes, &c).unwrap_err();
        assert!(matches!(err, ZipSandboxError::ZipBomb(_, _)));
    }
}
