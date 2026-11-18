//! Freight invoice / BL / AWB / CMR documents via WeasyPrint HTML + structured DOCX.

mod context;
mod render;
mod util;

pub use context::{resolve_invoice_variant, resolve_transport_doc_kind, DocKind};
pub use render::{
    render_invoice_docx, render_invoice_pdf, render_transport_docx, render_transport_pdf,
};

use anyhow::{bail, Result};

/// Output format requested by API `?format=`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocFormat {
    Pdf,
    Doc,
}

impl DocFormat {
    pub fn parse(s: Option<&str>) -> Self {
        match s.map(|x| x.to_ascii_lowercase()).as_deref() {
            Some("doc") | Some("docx") => Self::Doc,
            _ => Self::Pdf,
        }
    }
}

pub fn parse_doc_kind(s: &str) -> Result<DocKind> {
    match s.trim().to_ascii_lowercase().as_str() {
        "invoice" => Ok(DocKind::Invoice),
        "bl" => Ok(DocKind::Bl),
        "awb" => Ok(DocKind::Awb),
        "cmr" => Ok(DocKind::Cmr),
        other => bail!("unknown document kind: {other}"),
    }
}

pub fn filename_prefix(kind: DocKind) -> &'static str {
    match kind {
        DocKind::Invoice => "invoice",
        DocKind::Bl => "bl",
        DocKind::Awb => "awb",
        DocKind::Cmr => "cmr",
    }
}

/// Render any portal/staff document kind for an invoice.
pub async fn render_document(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
    kind: DocKind,
    format: DocFormat,
    variant: Option<&str>,
) -> Result<(Vec<u8>, String, &'static str)> {
    match kind {
        DocKind::Invoice => match format {
            DocFormat::Pdf => {
                let (bytes, label) = render_invoice_pdf(db, invoice_id, tenant_id, variant).await?;
                Ok((bytes, format!("invoice-{label}.pdf"), "application/pdf"))
            }
            DocFormat::Doc => {
                let (bytes, label) =
                    render_invoice_docx(db, invoice_id, tenant_id, variant).await?;
                Ok((
                    bytes,
                    format!("invoice-{label}.docx"),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                ))
            }
        },
        DocKind::Bl | DocKind::Awb | DocKind::Cmr => {
            let forced = Some(kind);
            match format {
                DocFormat::Pdf => {
                    let (bytes, label, prefix) =
                        render_transport_pdf(db, invoice_id, tenant_id, forced).await?;
                    Ok((bytes, format!("{prefix}-{label}.pdf"), "application/pdf"))
                }
                DocFormat::Doc => {
                    let (bytes, label, prefix) =
                        render_transport_docx(db, invoice_id, tenant_id, forced).await?;
                    Ok((
                        bytes,
                        format!("{prefix}-{label}.docx"),
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    ))
                }
            }
        }
    }
}

/// The transport document that belongs with an invoice (BL for sea, AWB for air, CMR for road),
/// from the linked enquiry's service type, falling back to the shipment's.
pub async fn transport_kind_for_invoice(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
) -> Result<DocKind> {
    let (_inv, enquiry, _client, _branding, shipment) =
        context::load_invoice_bundle(db, invoice_id, tenant_id).await?;
    let svc = enquiry
        .as_ref()
        .and_then(|e| {
            e.get("serviceType")
                .and_then(|v| v.as_str())
                .map(str::to_string)
        })
        .or_else(|| shipment.as_ref().and_then(|s| s.service_type_code.clone()));
    Ok(resolve_transport_doc_kind(svc.as_deref()))
}
