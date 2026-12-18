use anyhow::{Context, Result};
use once_cell::sync::Lazy;
use tera::{Context as TeraContext, Tera};

use crate::context::{
    build_awb_ctx, build_cmr_ctx, build_invoice_ctx, build_transport_ctx, DocKind, InvoiceHtmlCtx,
    TransportHtmlCtx,
};
use crate::util::{
    write_awb_docx_structured, write_cmr_docx_structured, write_invoice_docx_structured,
    write_transport_docx_structured,
};

static TERA: Lazy<Tera> = Lazy::new(|| {
    let mut t = Tera::default();
    t.add_raw_template(
        "invoice_tax.html",
        include_str!("../templates/invoice_tax.html"),
    )
    .expect("invoice template");
    t.add_raw_template(
        "bl_freight.html",
        include_str!("../templates/bl_freight.html"),
    )
    .expect("bl template");
    t.add_raw_template(
        "awb_iata_neutral.html",
        include_str!("../templates/awb_iata_neutral.html"),
    )
    .expect("awb template");
    t.add_raw_template(
        "cmr_convention.html",
        include_str!("../templates/cmr_convention.html"),
    )
    .expect("cmr template");
    t
});

fn render_invoice_html(ctx: &InvoiceHtmlCtx) -> Result<String> {
    let c = TeraContext::from_serialize(ctx).context("invoice tera context")?;
    TERA.render("invoice_tax.html", &c)
        .context("render invoice html")
}

fn render_transport_html(ctx: &TransportHtmlCtx) -> Result<String> {
    let c = TeraContext::from_serialize(ctx).context("transport tera context")?;
    TERA.render("bl_freight.html", &c)
        .context("render transport html")
}

async fn html_to_pdf(html: &str) -> Result<Vec<u8>> {
    let client = lcm_integrations::WeasyPrintClient::from_env();
    client
        .render_html(html, "")
        .await
        .context("WeasyPrint render failed")
}

pub async fn render_invoice_pdf(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
    variant: Option<&str>,
) -> Result<(Vec<u8>, String)> {
    let (ctx, label) = build_invoice_ctx(db, invoice_id, tenant_id, variant).await?;
    let html = render_invoice_html(&ctx)?;
    let pdf = html_to_pdf(&html).await?;
    Ok((pdf, label))
}

pub async fn render_invoice_docx(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
    variant: Option<&str>,
) -> Result<(Vec<u8>, String)> {
    let (ctx, label) = build_invoice_ctx(db, invoice_id, tenant_id, variant).await?;
    let bytes = write_invoice_docx_structured(&ctx)?;
    Ok((bytes, label))
}

pub async fn render_transport_pdf(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
    forced: Option<DocKind>,
) -> Result<(Vec<u8>, String, &'static str)> {
    let kind = forced.unwrap_or(DocKind::Bl);
    match kind {
        DocKind::Awb => {
            let (ctx, label) = build_awb_ctx(db, invoice_id, tenant_id).await?;
            let c = TeraContext::from_serialize(&ctx).context("awb tera")?;
            let html = TERA
                .render("awb_iata_neutral.html", &c)
                .context("render awb html")?;
            let pdf = html_to_pdf(&html).await?;
            Ok((pdf, label, "awb"))
        }
        DocKind::Cmr => {
            let (ctx, label) = build_cmr_ctx(db, invoice_id, tenant_id).await?;
            let c = TeraContext::from_serialize(&ctx).context("cmr tera")?;
            let html = TERA
                .render("cmr_convention.html", &c)
                .context("render cmr html")?;
            let pdf = html_to_pdf(&html).await?;
            Ok((pdf, label, "cmr"))
        }
        _ => {
            let (ctx, label, _) =
                build_transport_ctx(db, invoice_id, tenant_id, Some(DocKind::Bl)).await?;
            let html = render_transport_html(&ctx)?;
            let pdf = html_to_pdf(&html).await?;
            Ok((pdf, label, "bl"))
        }
    }
}

pub async fn render_transport_docx(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
    forced: Option<DocKind>,
) -> Result<(Vec<u8>, String, &'static str)> {
    let kind = forced.unwrap_or(DocKind::Bl);
    match kind {
        DocKind::Awb => {
            let (ctx, label) = build_awb_ctx(db, invoice_id, tenant_id).await?;
            let bytes = write_awb_docx_structured(&ctx)?;
            Ok((bytes, label, "awb"))
        }
        DocKind::Cmr => {
            let (ctx, label) = build_cmr_ctx(db, invoice_id, tenant_id).await?;
            let bytes = write_cmr_docx_structured(&ctx)?;
            Ok((bytes, label, "cmr"))
        }
        _ => {
            let (ctx, label, _) =
                build_transport_ctx(db, invoice_id, tenant_id, Some(DocKind::Bl)).await?;
            let bytes = write_transport_docx_structured(&ctx)?;
            Ok((bytes, label, "bl"))
        }
    }
}
