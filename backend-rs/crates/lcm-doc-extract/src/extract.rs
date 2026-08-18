//! Hybrid extract: embedded PDF text when dense, otherwise vision on rasterized pages/images.

use crate::config::ExtractConfig;
use crate::llm::{llm_client_from_config, LlmClient};
use anyhow::Result;
use serde_json::{json, Map, Value};
use std::process::Stdio;
use tokio::process::Command;

#[derive(Debug, Clone)]
pub struct ExtractOutcome {
    pub document_type: String,
    pub extractor: String,
    pub result_json: Value,
    pub confidence_json: Value,
    pub error: Option<String>,
}

pub async fn extract_bytes(
    cfg: &ExtractConfig,
    filename: &str,
    bytes: &[u8],
    content_type: &str,
) -> ExtractOutcome {
    let client = llm_client_from_config(cfg);
    extract_bytes_with(cfg, client.as_ref(), filename, bytes, content_type).await
}

pub async fn extract_bytes_with(
    cfg: &ExtractConfig,
    llm: &dyn LlmClient,
    filename: &str,
    bytes: &[u8],
    content_type: &str,
) -> ExtractOutcome {
    let kind = classify_document(filename, content_type);
    match kind {
        "pdf" => extract_pdf(cfg, llm, filename, bytes).await,
        "image" => extract_image(cfg, llm, filename, bytes, content_type).await,
        _ => ExtractOutcome {
            document_type: "other".into(),
            extractor: "failed".into(),
            result_json: json!({}),
            confidence_json: json!({}),
            error: Some(format!("unsupported file type for {filename}")),
        },
    }
}

/// MIME / extension routing used by extract and tests. Returns `pdf`, `image`, or `other`.
pub fn classify_document(filename: &str, content_type: &str) -> &'static str {
    let lower = filename.to_lowercase();
    let ct = content_type.to_lowercase();
    if lower.ends_with(".pdf") || ct.contains("pdf") {
        return "pdf";
    }
    if lower.ends_with(".png")
        || lower.ends_with(".jpg")
        || lower.ends_with(".jpeg")
        || lower.ends_with(".webp")
        || ct.starts_with("image/")
    {
        return "image";
    }
    "other"
}

async fn extract_pdf(
    cfg: &ExtractConfig,
    llm: &dyn LlmClient,
    filename: &str,
    bytes: &[u8],
) -> ExtractOutcome {
    let text = pdf_extract::extract_text_from_mem(bytes).unwrap_or_default();
    let trimmed = text.trim().to_string();
    if trimmed.chars().count() >= cfg.text_density_min {
        return match llm.extract_from_text(filename, &trimmed).await {
            Ok(v) => outcome_from_llm("pdf_text", v),
            Err(e) => fail("pdf_text", e.to_string()),
        };
    }
    match rasterize_pdf(cfg, bytes).await {
        Ok(images) if !images.is_empty() => {
            match llm.extract_from_images(filename, &images).await {
                Ok(v) => outcome_from_llm("vision", v),
                Err(e) => fail("vision", e.to_string()),
            }
        }
        Ok(_) => fail(
            "failed",
            "scanned PDF produced no pages (install poppler-utils / pdftoppm)".into(),
        ),
        Err(e) => fail("failed", e.to_string()),
    }
}

async fn extract_image(
    _cfg: &ExtractConfig,
    llm: &dyn LlmClient,
    filename: &str,
    bytes: &[u8],
    content_type: &str,
) -> ExtractOutcome {
    let mime = if content_type.starts_with("image/") {
        content_type.to_string()
    } else if filename.to_lowercase().ends_with(".png") {
        "image/png".into()
    } else if filename.to_lowercase().ends_with(".webp") {
        "image/webp".into()
    } else {
        "image/jpeg".into()
    };
    match llm
        .extract_from_images(filename, &[(mime, bytes.to_vec())])
        .await
    {
        Ok(v) => outcome_from_llm("vision", v),
        Err(e) => fail("vision", e.to_string()),
    }
}

async fn rasterize_pdf(cfg: &ExtractConfig, bytes: &[u8]) -> Result<Vec<(String, Vec<u8>)>> {
    let dir = tempfile_dir()?;
    let pdf_path = dir.join("in.pdf");
    tokio::fs::write(&pdf_path, bytes).await?;
    let prefix = dir.join("page");
    let status = Command::new(&cfg.raster_cmd)
        .args([
            "-png",
            "-f",
            "1",
            "-l",
            &cfg.max_pages.to_string(),
            "-r",
            "110",
        ])
        .arg(&pdf_path)
        .arg(&prefix)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .status()
        .await;
    let ok = match status {
        Ok(s) if s.success() => true,
        Ok(s) => {
            tracing::warn!(code = ?s.code(), "pdftoppm failed");
            false
        }
        Err(e) => {
            tracing::warn!(error = %e, cmd = %cfg.raster_cmd, "rasterizer not available");
            false
        }
    };
    let mut images = Vec::new();
    if ok {
        let mut entries = tokio::fs::read_dir(&dir).await?;
        while let Some(ent) = entries.next_entry().await? {
            let name = ent.file_name();
            let name = name.to_string_lossy();
            if name.starts_with("page") && name.ends_with(".png") {
                let b = tokio::fs::read(ent.path()).await?;
                if !b.is_empty() {
                    images.push(("image/png".into(), b));
                }
            }
        }
        images.sort_by(|a, b| a.1.len().cmp(&b.1.len()).reverse());
        images.truncate(cfg.max_pages as usize);
        // Restore page order by filename if possible
        let mut named = Vec::new();
        let mut entries = tokio::fs::read_dir(&dir).await?;
        while let Some(ent) = entries.next_entry().await? {
            let path = ent.path();
            if path.extension().and_then(|e| e.to_str()) == Some("png") {
                if let Ok(b) = tokio::fs::read(&path).await {
                    named.push((path.file_name().unwrap().to_string_lossy().to_string(), b));
                }
            }
        }
        named.sort_by(|a, b| a.0.cmp(&b.0));
        images = named
            .into_iter()
            .take(cfg.max_pages as usize)
            .map(|(_, b)| ("image/png".into(), b))
            .collect();
    }
    let _ = tokio::fs::remove_dir_all(&dir).await;
    if images.is_empty() && !ok {
        anyhow::bail!(
            "scanned PDF requires {} (poppler-utils) on the API/worker image",
            cfg.raster_cmd
        );
    }
    Ok(images)
}

fn tempfile_dir() -> Result<std::path::PathBuf> {
    let base = std::env::temp_dir().join(format!("lcm-dx-{}", uuid::Uuid::new_v4().simple()));
    std::fs::create_dir_all(&base)?;
    Ok(base)
}

pub fn outcome_from_llm(extractor: &str, parsed: Value) -> ExtractOutcome {
    let document_type = parsed
        .get("documentType")
        .or_else(|| parsed.get("document_type"))
        .and_then(|v| v.as_str())
        .unwrap_or("other")
        .to_string();
    let mut fields = parsed
        .get("fields")
        .cloned()
        .unwrap_or_else(|| parsed.clone());
    if let Some(obj) = fields.as_object_mut() {
        obj.remove("documentType");
        obj.remove("document_type");
        obj.remove("confidence");
        obj.remove("fields");
    }
    apply_document_flags(&mut fields, &document_type);
    let confidence = parsed
        .get("confidence")
        .cloned()
        .unwrap_or_else(|| json!({}));
    ExtractOutcome {
        document_type,
        extractor: extractor.into(),
        result_json: fields,
        confidence_json: normalize_confidence(confidence),
        error: None,
    }
}

fn apply_document_flags(fields: &mut Value, document_type: &str) {
    let Some(obj) = fields.as_object_mut() else {
        return;
    };
    match document_type {
        "invoice_sheet" => {
            obj.entry("attachHasInvoice".to_string())
                .or_insert(json!(true));
        }
        "packing_list" => {
            obj.entry("attachHasPackingList".to_string())
                .or_insert(json!(true));
        }
        "bill_of_lading" => {
            obj.entry("source".to_string())
                .or_insert(json!("bill_of_lading"));
        }
        _ => {}
    }
}

fn normalize_confidence(v: Value) -> Value {
    match v {
        Value::Object(map) => {
            let mut out = Map::new();
            for (k, val) in map {
                let n = val.as_f64().or_else(|| val.as_str()?.parse().ok());
                if let Some(n) = n {
                    out.insert(k, json!(n.clamp(0.0, 1.0)));
                }
            }
            Value::Object(out)
        }
        _ => json!({}),
    }
}

fn fail(extractor: &str, error: String) -> ExtractOutcome {
    ExtractOutcome {
        document_type: "other".into(),
        extractor: extractor.into(),
        result_json: json!({}),
        confidence_json: json!({}),
        error: Some(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::llm::FakeLlm;

    #[test]
    fn classify_table() {
        let cases = [
            ("invoice.pdf", "application/pdf", "pdf"),
            ("x.PDF", "application/octet-stream", "pdf"),
            ("a.png", "image/png", "image"),
            ("b.jpg", "image/jpeg", "image"),
            ("c.jpeg", "", "image"),
            ("d.webp", "image/webp", "image"),
            ("notes.txt", "text/plain", "other"),
            ("payload.exe", "application/octet-stream", "other"),
        ];
        for (name, ct, want) in cases {
            assert_eq!(classify_document(name, ct), want, "{name} {ct}");
        }
    }

    #[test]
    fn outcome_parses_fields_confidence_and_strips_meta() {
        let parsed = json!({
            "documentType": "invoice_sheet",
            "fields": {
                "hsCode": "8708",
                "documentType": "should-drop",
                "confidence": 1
            },
            "confidence": { "hsCode": 0.84, "commodityDescription": 0.99 }
        });
        let out = outcome_from_llm("pdf_text", parsed);
        assert_eq!(out.document_type, "invoice_sheet");
        assert_eq!(out.extractor, "pdf_text");
        assert_eq!(out.result_json["hsCode"], "8708");
        assert!(out.result_json.get("documentType").is_none());
        assert!(out.result_json.get("confidence").is_none());
        assert_eq!(out.result_json["attachHasInvoice"], true);
        assert_eq!(out.confidence_json["hsCode"], 0.84);
        assert!(out.error.is_none());
    }

    #[test]
    fn missing_fields_uses_top_level_object() {
        let parsed = json!({ "documentType": "other", "customerCompanyName": "Acme" });
        let out = outcome_from_llm("pdf_text", parsed);
        assert_eq!(out.result_json["customerCompanyName"], "Acme");
    }

    #[test]
    fn document_flags() {
        let invoice = outcome_from_llm(
            "pdf_text",
            json!({"documentType":"invoice_sheet","fields":{}}),
        );
        assert_eq!(invoice.result_json["attachHasInvoice"], true);
        let packing = outcome_from_llm(
            "pdf_text",
            json!({"documentType":"packing_list","fields":{}}),
        );
        assert_eq!(packing.result_json["attachHasPackingList"], true);
        let bl = outcome_from_llm(
            "pdf_text",
            json!({"documentType":"bill_of_lading","fields":{}}),
        );
        assert_eq!(bl.result_json["source"], "bill_of_lading");
    }

    #[tokio::test]
    async fn unsupported_mime_fails_without_panic() {
        let cfg = ExtractConfig::from_env();
        let llm = FakeLlm::fixture();
        let out =
            extract_bytes_with(&cfg, &llm, "notes.exe", b"MZ", "application/octet-stream").await;
        assert_eq!(out.extractor, "failed");
        assert!(out.error.as_deref().unwrap_or("").contains("unsupported"));
    }

    #[tokio::test]
    async fn fake_llm_timeout_language_marks_failed() {
        let mut cfg = ExtractConfig::from_env();
        cfg.text_density_min = 1;
        let llm = FakeLlm::fail("LLM timed out after 25s");
        let png = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
        let out = extract_bytes_with(&cfg, &llm, "scan.png", &png, "image/png").await;
        assert_eq!(out.extractor, "vision");
        assert!(out.error.as_deref().unwrap_or("").contains("timed out"));
    }

    #[tokio::test]
    async fn image_happy_path_uses_fake_llm() {
        let cfg = ExtractConfig::from_env();
        let llm = FakeLlm::fixture();
        let out = extract_bytes_with(&cfg, &llm, "invoice.png", b"\x89PNG", "image/png").await;
        assert!(out.error.is_none());
        assert_eq!(out.document_type, "invoice_sheet");
        assert_eq!(out.result_json["customerCompanyName"], "Acme Freight");
        assert_eq!(out.result_json["attachHasInvoice"], true);
    }
}
