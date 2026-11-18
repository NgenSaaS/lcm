use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocKind {
    Invoice,
    Bl,
    Awb,
    Cmr,
}

#[derive(Debug, Clone, Serialize)]
pub struct LineRow {
    pub no: String,
    pub name: String,
    pub sac: String,
    pub qty: String,
    pub curr: String,
    pub rate: String,
    pub taxable: String,
    pub tax_pct: String,
    /// First tax column (CGST or IGST).
    pub tax_a: String,
    /// Second tax column (SGST or "—").
    pub tax_b: String,
    pub amount: String,
    pub is_spacer: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct InvoiceHtmlCtx {
    pub logo_data_uri: String,
    pub header_text: String,
    pub variant_label: String,
    pub tax_mode: String,
    pub tax_regime_label: String,
    pub tax_h1: String,
    pub tax_h2: String,
    pub reverse_charge: String,
    pub e_invoice_ref: String,
    pub bill_to: String,
    pub shipper: String,
    pub consignee: String,
    pub invoice_no: String,
    pub invoice_date: String,
    pub payment: String,
    pub shipment_mode: String,
    pub mawb: String,
    pub hawb: String,
    pub igm: String,
    pub ex_rate: String,
    pub be_sb: String,
    pub carrier: String,
    pub flight: String,
    pub pol: String,
    pub pod: String,
    pub etd: String,
    pub weight: String,
    pub pkgs: String,
    pub line_rows: Vec<LineRow>,
    pub subtotal: String,
    pub tax_total_a: String,
    pub tax_total_b: String,
    pub total: String,
    pub amount_words: String,
    pub bank_details: String,
    pub has_bank: bool,
    pub signatory_line: String,
    pub footer_note: String,
    pub doc_chrome_id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TransportHtmlCtx {
    pub copy_labels: Vec<String>,
    pub logo_data_uri: String,
    pub header_text: String,
    pub doc_title: String,
    pub doc_no_label: String,
    pub conveyance_label: String,
    pub pol_label: String,
    pub pod_label: String,
    pub bl_no: String,
    pub legalese: String,
    pub shipper: String,
    pub consignee: String,
    pub notify: String,
    pub place_of_receipt: String,
    pub place_of_delivery: String,
    pub pol: String,
    pub pod: String,
    pub mode: String,
    pub carrier: String,
    pub goods_face: String,
    pub goods_continuation: Vec<String>,
    pub freight_payable: String,
    pub issue_place: String,
    pub signatory_line: String,
    pub include_terms: bool,
    pub terms_body: String,
    pub doc_chrome_id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AwbHtmlCtx {
    pub copy_labels: Vec<String>,
    pub logo_data_uri: String,
    pub header_text: String,
    pub awb_number: String,
    pub shipper: String,
    pub consignee: String,
    pub agent_name: String,
    pub accounting_info: String,
    pub airport_dep: String,
    pub airport_dest: String,
    pub to_by_routing: String,
    pub flight_date: String,
    pub currency: String,
    pub chgs_code: String,
    pub wt_val_ppd: String,
    pub wt_val_coll: String,
    pub other_ppd: String,
    pub other_coll: String,
    pub declared_carriage: String,
    pub declared_customs: String,
    pub insurance: String,
    pub handling_info: String,
    pub sci: String,
    pub pieces: String,
    pub gross_weight: String,
    pub chargeable_weight: String,
    pub rate_class: String,
    pub rate_charge: String,
    pub total_charge: String,
    pub nature_of_goods: String,
    pub volume: String,
    pub hs_code: String,
    pub executed_at: String,
    pub executed_date: String,
    pub signatory_shipper: String,
    pub signatory_carrier: String,
    pub montreal_notice: String,
    pub facsimile_disclaimer: String,
    pub doc_chrome_id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CmrHtmlCtx {
    pub copy_labels: Vec<String>,
    pub logo_data_uri: String,
    pub header_text: String,
    pub cmr_no: String,
    pub sender: String,
    pub consignee: String,
    pub place_of_delivery: String,
    pub place_taking_over: String,
    pub documents_attached: String,
    pub marks_nos: String,
    pub num_packages: String,
    pub packing_method: String,
    pub nature_of_goods: String,
    pub statistical_no: String,
    pub gross_weight: String,
    pub volume: String,
    pub sender_instructions: String,
    pub carrier_instructions: String,
    pub cash_on_delivery: String,
    pub carrier: String,
    pub successive_carriers: String,
    pub carrier_reservations: String,
    pub special_agreements: String,
    pub to_be_paid_by: String,
    pub established_in: String,
    pub established_date: String,
    pub signature_sender: String,
    pub signature_carrier: String,
    pub goods_received: String,
    pub cmr_notice: String,
    pub facsimile_disclaimer: String,
    pub doc_chrome_id: String,
}

const MONTREAL_NOTICE: &str = "It is agreed that the goods described herein are accepted in apparent good order and condition \
(except as noted) for carriage SUBJECT TO THE CONDITIONS OF CONTRACT AND THE MONTREAL CONVENTION / WARSAW CONVENTION \
as applicable. The shipper's attention is drawn to the notice concerning carrier's limitation of liability.";

const AWB_FACSIMILE: &str =
    "Operational Neutral AWB face for print / file use — not airline stock and not e-AWB filing.";

const CMR_NOTICE: &str = "This consignment note is subject to the Convention on the Contract for the International Carriage of Goods \
by Road (CMR). Carrier liability is limited as provided by the Convention unless a higher value is declared.";

const CMR_FACSIMILE: &str =
    "Operational CMR Convention face for print / file use — not a networked e-CMR instrument.";

pub fn resolve_invoice_variant(service_type: Option<&str>, shipment_type: Option<&str>) -> String {
    let mut svc = service_type.unwrap_or("air").to_ascii_lowercase();
    if !matches!(svc.as_str(), "air" | "sea" | "road" | "multimodal") {
        svc = "air".into();
    }
    let mut st = shipment_type.unwrap_or("export").to_ascii_lowercase();
    if st == "domestic" {
        st = "export".into();
    }
    if !matches!(st.as_str(), "import" | "export") {
        st = "export".into();
    }
    let key = format!("{svc}_{st}");
    match key.as_str() {
        "air_export" | "sea_export" | "air_import" | "sea_import" | "road_export"
        | "road_import" | "multimodal_export" | "multimodal_import" => key,
        _ => "air_export".into(),
    }
}

pub fn resolve_transport_doc_kind(service_type: Option<&str>) -> DocKind {
    match service_type.unwrap_or("sea").to_ascii_lowercase().as_str() {
        "air" => DocKind::Awb,
        "road" => DocKind::Cmr,
        _ => DocKind::Bl,
    }
}

pub fn shipment_mode_label(variant_key: &str) -> String {
    let mut parts = variant_key.split('_');
    let a = parts.next().unwrap_or("");
    let b = parts.next().unwrap_or("");
    let sa = match a {
        "air" => "AIR",
        "sea" => "SEA",
        "road" => "ROAD",
        "multimodal" => "MULTIMODAL",
        _ => "AIR",
    };
    let sb = match b {
        "import" => "IMPORT",
        "export" => "EXPORT",
        "domestic" => "DOMESTIC",
        _ => "EXPORT",
    };
    format!("{sa} {sb}")
}

pub fn transport_meta(
    kind: DocKind,
) -> (
    &'static str,
    &'static str,
    &'static str,
    &'static str,
    &'static str,
) {
    match kind {
        DocKind::Awb => (
            "AIR WAYBILL (AWB)",
            "AWB NO",
            "FLIGHT / CARRIER",
            "AIRPORT OF DEPARTURE",
            "AIRPORT OF DESTINATION",
        ),
        DocKind::Cmr => (
            "CMR / ROAD CONSIGNMENT NOTE",
            "CMR NO",
            "VEHICLE / HAULIER",
            "PLACE OF TAKING OVER",
            "PLACE OF DELIVERY",
        ),
        _ => (
            "MULTIMODAL TRANSPORT DOCUMENT / BILL OF LADING",
            "MTD / BL NO",
            "VESSEL / VOYAGE",
            "PORT OF LOADING",
            "PORT OF DISCHARGE",
        ),
    }
}

const BL_LEGALESE: &str = "Received by the Carrier the goods as specified above in apparent good order and condition unless otherwise stated, to be transported subject to the terms and conditions of this Multimodal Transport Document / Bill of Lading. In witness whereof the original(s) of this document have been signed.";

pub async fn load_invoice_bundle(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
) -> anyhow::Result<(
    serde_json::Value,
    Option<serde_json::Value>,
    Option<ClientRow>,
    BrandingRow,
    Option<ShipmentRow>,
)> {
    let inv_row: Option<(String, serde_json::Value)> = sqlx::query_as(
        r#"SELECT id, data FROM v_invoices
           WHERE id = $1 AND id IN (SELECT id FROM invoices WHERE tenant_id = $2)"#,
    )
    .bind(invoice_id)
    .bind(tenant_id)
    .fetch_optional(db)
    .await?;
    let Some((id, mut data)) = inv_row else {
        anyhow::bail!("invoice not found");
    };
    if let Some(obj) = data.as_object_mut() {
        obj.insert("id".into(), serde_json::json!(id));
    }

    let quote_ref = data
        .get("quoteId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let enquiry = if quote_ref.is_empty() {
        None
    } else {
        load_enquiry_for_quote(db, tenant_id, &quote_ref).await?
    };

    let client_id = data
        .get("clientId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let client = if client_id.is_empty() {
        None
    } else {
        sqlx::query_as::<_, ClientRow>(
            r#"SELECT id, company_name, client_name, address, city, state, gst_tax_id
               FROM clients WHERE id = $1 AND tenant_id = $2"#,
        )
        .bind(&client_id)
        .bind(tenant_id)
        .fetch_optional(db)
        .await?
    };

    let branding = sqlx::query_as::<_, BrandingRow>(
        r#"SELECT application_name, application_logo_url, company_logo_url, document_header
           FROM crm_branding_settings WHERE tenant_id = $1"#,
    )
    .bind(tenant_id)
    .fetch_optional(db)
    .await?
    .unwrap_or_default();

    let shipment = sqlx::query_as::<_, ShipmentRow>(
        r#"SELECT awb_number, flight_iata, flight_number, dep_iata, arr_iata,
                  carrier_code, bill_of_lading, tracking_number, service_type_code
           FROM shipments WHERE invoice_id = $1 AND tenant_id = $2 LIMIT 1"#,
    )
    .bind(invoice_id)
    .bind(tenant_id)
    .fetch_optional(db)
    .await?;

    Ok((data, enquiry, client, branding, shipment))
}

async fn load_enquiry_for_quote(
    db: &sqlx::PgPool,
    tenant_id: &str,
    quote_ref: &str,
) -> anyhow::Result<Option<serde_json::Value>> {
    let enq_id: Option<String> = sqlx::query_scalar(
        r#"SELECT enquiry_id FROM quotations
           WHERE tenant_id = $1 AND (id = $2 OR quote_id = $2)
           LIMIT 1"#,
    )
    .bind(tenant_id)
    .bind(quote_ref)
    .fetch_optional(db)
    .await?
    .flatten();
    let Some(eid) = enq_id else {
        return Ok(None);
    };
    let row: Option<(String, serde_json::Value)> = sqlx::query_as(
        r#"SELECT id, data FROM v_enquiries
               WHERE id = $1 AND id IN (SELECT id FROM enquiries WHERE tenant_id = $2)"#,
    )
    .bind(&eid)
    .bind(tenant_id)
    .fetch_optional(db)
    .await?;
    Ok(row.map(|(id, mut d)| {
        if let Some(obj) = d.as_object_mut() {
            obj.insert("id".into(), serde_json::json!(id));
        }
        d
    }))
}

#[derive(Debug, Clone, Default, sqlx::FromRow)]
pub struct ShipmentRow {
    pub awb_number: Option<String>,
    pub flight_iata: Option<String>,
    pub flight_number: Option<String>,
    pub dep_iata: Option<String>,
    pub arr_iata: Option<String>,
    pub carrier_code: Option<String>,
    pub bill_of_lading: Option<String>,
    pub tracking_number: Option<String>,
    pub service_type_code: Option<String>,
}

#[derive(Debug, Clone, Default, sqlx::FromRow)]
#[allow(dead_code)]
pub struct ClientRow {
    pub id: String,
    pub company_name: Option<String>,
    pub client_name: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub state: Option<String>,
    pub gst_tax_id: Option<String>,
}

#[derive(Debug, Clone, Default, sqlx::FromRow)]
pub struct BrandingRow {
    pub application_name: Option<String>,
    pub application_logo_url: Option<String>,
    pub company_logo_url: Option<String>,
    pub document_header: Option<String>,
}

pub async fn build_invoice_ctx(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
    variant: Option<&str>,
) -> anyhow::Result<(InvoiceHtmlCtx, String)> {
    use crate::util::*;

    let (inv, enquiry, client, branding, shipment) =
        load_invoice_bundle(db, invoice_id, tenant_id).await?;
    let svc = enquiry
        .as_ref()
        .and_then(|e| e.get("serviceType").and_then(|v| v.as_str()));
    let ship = enquiry
        .as_ref()
        .and_then(|e| e.get("shipmentType").and_then(|v| v.as_str()));
    let mut vkey = variant
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| resolve_invoice_variant(svc, ship));
    if !matches!(
        vkey.as_str(),
        "air_export"
            | "sea_export"
            | "air_import"
            | "sea_import"
            | "road_export"
            | "road_import"
            | "multimodal_export"
            | "multimodal_import"
    ) {
        vkey = "air_export".into();
    }

    let raw_header = branding.document_header.clone().unwrap_or_default();
    let (letterhead, bank_from_header) = split_document_header(&raw_header);
    let logo_url = resolve_document_logo_url(
        branding.company_logo_url.as_deref(),
        branding.application_logo_url.as_deref(),
    );
    let logo_uri = fetch_logo_data_uri(logo_url.as_deref()).await;
    let ctxmap = enquiry_context_lines(enquiry.as_ref(), client.as_ref(), &inv, shipment.as_ref());
    let bill_to = bill_to_lines(client.as_ref(), &inv).join("\n");
    // Prefer shipment AWB on invoice face when present
    let mut mawb = dash(&ctxmap.mawb);
    if let Some(s) = shipment.as_ref() {
        if let Some(a) = s.awb_number.as_deref().filter(|x| !x.is_empty()) {
            if !a.eq_ignore_ascii_case("fwb pending") {
                mawb = a.to_string();
            }
        }
    }
    let shipper = shipper_lines(enquiry.as_ref(), client.as_ref(), &inv).join("\n");
    let consignee = consignee_lines(enquiry.as_ref(), client.as_ref(), &inv).join("\n");

    let seller_gstin = extract_gstin(&raw_header);
    let buyer_gstin = client
        .as_ref()
        .and_then(|c| c.gst_tax_id.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or_else(|| extract_gstin(&bill_to));
    let tax_mode = resolve_tax_mode(seller_gstin.as_deref(), buyer_gstin.as_deref());
    let (tax_h1, tax_h2, tax_regime_label) = if tax_mode == "igst" {
        ("IGST".into(), "—".into(), "IGST".into())
    } else {
        ("CGST".into(), "SGST".into(), "CGST + SGST".into())
    };

    let inv_label = inv
        .get("invoiceId")
        .and_then(|v| v.as_str())
        .unwrap_or(invoice_id)
        .to_string();
    let inv_date = inv
        .get("createdAt")
        .and_then(|v| v.as_str())
        .map(|s| s.chars().take(10).collect::<String>())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            inv.get("dueDate")
                .and_then(|v| v.as_str())
                .map(|s| s.chars().take(10).collect())
        })
        .unwrap_or_else(|| "—".into());

    let cur = inv
        .get("currency")
        .and_then(|v| v.as_str())
        .unwrap_or("USD")
        .to_ascii_uppercase();
    let items = inv
        .get("items")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut line_rows = Vec::new();
    let mut subtotal = 0.0_f64;
    let mut tax_sum = 0.0_f64;
    for (i, it) in items.iter().take(INVOICE_LINE_CAP).enumerate() {
        let (line, tax, cg, sg) = invoice_line_rollups(it);
        subtotal += line;
        tax_sum += tax;
        let tp = it
            .get("taxPercent")
            .or_else(|| it.get("tax_percent"))
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0);
        let (tax_a, tax_b) = if tax_mode == "igst" {
            (money_comma(tax), "—".into())
        } else {
            (money_comma(cg), money_comma(sg))
        };
        line_rows.push(LineRow {
            no: (i + 1).to_string(),
            name: truncate_text(it.get("name").and_then(|v| v.as_str()).unwrap_or(""), 120),
            sac: it
                .get("sac")
                .or_else(|| it.get("hsnSac"))
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "—".into()),
            qty: money_comma(it.get("quantity").and_then(|v| v.as_f64()).unwrap_or(0.0)),
            curr: cur.clone(),
            rate: money_comma(it.get("price").and_then(|v| v.as_f64()).unwrap_or(0.0)),
            taxable: money_comma(line),
            tax_pct: money_plain(tp),
            tax_a,
            tax_b,
            amount: money_comma(line + tax),
            is_spacer: false,
        });
    }
    while line_rows.len() < INVOICE_MIN_BODY_ROWS {
        line_rows.push(LineRow {
            no: String::new(),
            name: String::new(),
            sac: String::new(),
            qty: String::new(),
            curr: String::new(),
            rate: String::new(),
            taxable: String::new(),
            tax_pct: String::new(),
            tax_a: String::new(),
            tax_b: String::new(),
            amount: String::new(),
            is_spacer: true,
        });
    }
    let total = inv
        .get("totalAmount")
        .and_then(|v| v.as_f64())
        .filter(|n| *n > 0.0)
        .unwrap_or(subtotal + tax_sum);
    let half = tax_sum / 2.0;
    let (tax_total_a, tax_total_b) = if tax_mode == "igst" {
        (money_comma(tax_sum), "—".into())
    } else {
        (money_comma(half), money_comma(half))
    };
    let bank = bank_from_header;
    let has_bank = !bank.trim().is_empty();
    let mode = shipment_mode_label(&vkey);
    let signatory = letterhead_company_name(&raw_header);
    let header_text = if letterhead.is_empty() {
        raw_header.clone().if_empty(
            branding
                .application_name
                .clone()
                .unwrap_or_else(|| "Logistics CRM".into()),
        )
    } else {
        letterhead
    };
    let ctx = InvoiceHtmlCtx {
        logo_data_uri: logo_uri.unwrap_or_default(),
        header_text,
        variant_label: mode.clone(),
        tax_mode: tax_mode.into(),
        tax_regime_label,
        tax_h1,
        tax_h2,
        reverse_charge: "No".into(),
        e_invoice_ref: "—".into(),
        bill_to,
        shipper,
        consignee,
        invoice_no: inv_label.clone(),
        invoice_date: inv_date,
        payment: inv
            .get("paymentMethod")
            .and_then(|v| v.as_str())
            .unwrap_or("—")
            .to_string(),
        shipment_mode: mode,
        mawb,
        hawb: "—".into(),
        igm: "—".into(),
        ex_rate: "1".into(),
        be_sb: "—".into(),
        carrier: dash(&ctxmap.carrier),
        flight: dash(&ctxmap.flight),
        pol: dash(&ctxmap.pol),
        pod: dash(&ctxmap.pod),
        etd: "—".into(),
        weight: dash(&ctxmap.weight),
        pkgs: dash(&ctxmap.pkgs),
        line_rows,
        subtotal: money_comma(subtotal),
        tax_total_a,
        tax_total_b,
        total: money_comma(total),
        amount_words: amount_in_words(total, &cur),
        bank_details: bank,
        has_bank,
        signatory_line: signatory,
        footer_note: "Computer-generated document — Logistics CRM".into(),
        doc_chrome_id: css_content_escape(&inv_label),
    };
    Ok((ctx, inv_label))
}

pub async fn build_transport_ctx(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
    forced_kind: Option<DocKind>,
) -> anyhow::Result<(TransportHtmlCtx, String, DocKind)> {
    use crate::util::*;

    let (inv, enquiry, client, branding, shipment) =
        load_invoice_bundle(db, invoice_id, tenant_id).await?;
    let svc = enquiry
        .as_ref()
        .and_then(|e| e.get("serviceType").and_then(|v| v.as_str()))
        .or_else(|| {
            shipment
                .as_ref()
                .and_then(|s| s.service_type_code.as_deref())
        });
    let kind = forced_kind.unwrap_or_else(|| resolve_transport_doc_kind(svc));
    let (doc_title, doc_no_label, conveyance_label, pol_label, pod_label) =
        transport_meta(DocKind::Bl);

    let raw_header = branding.document_header.clone().unwrap_or_default();
    let (letterhead, _) = split_document_header(&raw_header);
    let logo_url = resolve_document_logo_url(
        branding.company_logo_url.as_deref(),
        branding.application_logo_url.as_deref(),
    );
    let logo_uri = fetch_logo_data_uri(logo_url.as_deref()).await;
    let ctxmap = enquiry_context_lines(enquiry.as_ref(), client.as_ref(), &inv, shipment.as_ref());
    let shipper = shipper_lines(enquiry.as_ref(), client.as_ref(), &inv).join("\n");
    let consignee = consignee_lines(enquiry.as_ref(), client.as_ref(), &inv).join("\n");
    let notify = consignee.clone();
    let inv_label = inv
        .get("invoiceId")
        .and_then(|v| v.as_str())
        .unwrap_or(invoice_id)
        .to_string();
    let bl_no = shipment
        .as_ref()
        .and_then(|s| s.bill_of_lading.as_deref())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("MTD-{inv_label}"));
    let vkey = resolve_invoice_variant(
        svc,
        enquiry
            .as_ref()
            .and_then(|e| e.get("shipmentType").and_then(|v| v.as_str())),
    );
    let goods_raw = {
        let mut parts = Vec::new();
        if !ctxmap.commodity.is_empty() {
            parts.push(ctxmap.commodity.clone());
        }
        if !ctxmap.pkgs.is_empty() {
            parts.push(ctxmap.pkgs.clone());
        }
        if !ctxmap.weight.is_empty() {
            parts.push(ctxmap.weight.clone());
        }
        if parts.is_empty() {
            "As per invoice".into()
        } else {
            parts.join("\n")
        }
    };
    let (goods_face, goods_continuation) = split_goods_pages(&goods_raw);
    let company = letterhead_company_name(&raw_header);
    let issue_place = letterhead
        .lines()
        .nth(1)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("—")
        .to_string();
    let ctx = TransportHtmlCtx {
        copy_labels: vec!["ORIGINAL".into(), "COPY NON-NEGOTIABLE".into()],
        logo_data_uri: logo_uri.unwrap_or_default(),
        header_text: if letterhead.is_empty() {
            branding
                .application_name
                .clone()
                .unwrap_or_else(|| "Logistics CRM".into())
        } else {
            letterhead
        },
        doc_title: doc_title.into(),
        doc_no_label: doc_no_label.into(),
        conveyance_label: conveyance_label.into(),
        pol_label: pol_label.into(),
        pod_label: pod_label.into(),
        bl_no: bl_no.clone(),
        legalese: BL_LEGALESE.into(),
        shipper,
        consignee,
        notify,
        place_of_receipt: dash(&ctxmap.place_of_receipt),
        place_of_delivery: dash(&ctxmap.place_of_delivery),
        pol: dash(&ctxmap.pol),
        pod: dash(&ctxmap.pod),
        mode: shipment_mode_label(&vkey),
        carrier: dash(&ctxmap.carrier),
        goods_face,
        goods_continuation,
        freight_payable: "AS ARRANGED".into(),
        issue_place,
        signatory_line: format!("For {company}"),
        include_terms: true,
        terms_body: crate::util::STANDARD_CONDITIONS_TEXT.into(),
        doc_chrome_id: css_content_escape(&bl_no),
    };
    Ok((ctx, inv_label, kind))
}

pub async fn build_awb_ctx(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
) -> anyhow::Result<(AwbHtmlCtx, String)> {
    use crate::util::*;

    let (inv, enquiry, client, branding, shipment) =
        load_invoice_bundle(db, invoice_id, tenant_id).await?;
    let raw_header = branding.document_header.clone().unwrap_or_default();
    let (letterhead, _) = split_document_header(&raw_header);
    let logo_url = resolve_document_logo_url(
        branding.company_logo_url.as_deref(),
        branding.application_logo_url.as_deref(),
    );
    let logo_uri = fetch_logo_data_uri(logo_url.as_deref()).await;
    let ctxmap = enquiry_context_lines(enquiry.as_ref(), client.as_ref(), &inv, shipment.as_ref());
    let shipper = shipper_lines(enquiry.as_ref(), client.as_ref(), &inv).join("\n");
    let consignee = consignee_lines(enquiry.as_ref(), client.as_ref(), &inv).join("\n");
    let inv_label = inv
        .get("invoiceId")
        .and_then(|v| v.as_str())
        .unwrap_or(invoice_id)
        .to_string();
    let company = letterhead_company_name(&raw_header);
    let header_text = if letterhead.is_empty() {
        branding
            .application_name
            .clone()
            .unwrap_or_else(|| "Logistics CRM".into())
    } else {
        letterhead.clone()
    };
    let awb_number = shipment
        .as_ref()
        .and_then(|s| s.awb_number.as_deref())
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("fwb pending"))
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("HAWB-{inv_label}"));
    let flight = shipment
        .as_ref()
        .and_then(|s| s.flight_iata.clone().or(s.flight_number.clone()))
        .filter(|s| !s.is_empty())
        .or_else(|| {
            enquiry
                .as_ref()
                .and_then(|e| e.get("airPreferredAirline").and_then(|v| v.as_str()))
                .map(|s| s.to_string())
        })
        .unwrap_or_else(|| "—".into());
    let dep = shipment
        .as_ref()
        .and_then(|s| s.dep_iata.clone())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| ctxmap.origin_port_code.clone())
        .if_empty(ctxmap.pol.clone());
    let arr = shipment
        .as_ref()
        .and_then(|s| s.arr_iata.clone())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| ctxmap.dest_port_code.clone())
        .if_empty(ctxmap.pod.clone());
    let currency = inv
        .get("currency")
        .and_then(|v| v.as_str())
        .unwrap_or("USD")
        .to_ascii_uppercase();
    let total = inv
        .get("totalAmount")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0);
    let issue_place = letterhead
        .lines()
        .nth(1)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("—")
        .to_string();
    let inv_date = inv
        .get("createdAt")
        .and_then(|v| v.as_str())
        .map(|s| s.chars().take(10).collect::<String>())
        .unwrap_or_else(|| "—".into());
    let ctx = AwbHtmlCtx {
        copy_labels: vec![
            "ORIGINAL 3 (FOR SHIPPER)".into(),
            "ORIGINAL 1 (FOR ISSUING CARRIER)".into(),
            "COPY 4 (DELIVERY RECEIPT)".into(),
        ],
        logo_data_uri: logo_uri.unwrap_or_default(),
        header_text,
        awb_number: awb_number.clone(),
        shipper,
        consignee,
        agent_name: format!("For {company}"),
        accounting_info: "AS ARRANGED".into(),
        airport_dep: dash(&dep),
        airport_dest: dash(&arr),
        to_by_routing: format!("{} → {}", dash(&dep), dash(&arr)),
        flight_date: dash(&flight),
        currency: currency.clone(),
        chgs_code: "PP".into(),
        wt_val_ppd: "X".into(),
        wt_val_coll: String::new(),
        other_ppd: String::new(),
        other_coll: String::new(),
        declared_carriage: dash(&ctxmap.declared_value),
        declared_customs: "NVD".into(),
        insurance: "NIL".into(),
        handling_info: enquiry
            .as_ref()
            .and_then(|e| e.get("specialHandling").and_then(|v| v.as_str()))
            .unwrap_or("—")
            .to_string(),
        sci: String::new(),
        pieces: dash(&ctxmap.pkgs),
        gross_weight: dash(&ctxmap.weight),
        chargeable_weight: dash(&ctxmap.chargeable_weight),
        rate_class: "Q".into(),
        rate_charge: "AS ARRANGED".into(),
        total_charge: if total > 0.0 {
            money_comma(total)
        } else {
            "AS ARRANGED".into()
        },
        nature_of_goods: dash(&ctxmap.commodity),
        volume: dash(&ctxmap.volume),
        hs_code: dash(&ctxmap.hs_code),
        executed_at: issue_place,
        executed_date: inv_date,
        signatory_shipper: "Shipper / Agent".into(),
        signatory_carrier: format!("For {company}"),
        montreal_notice: MONTREAL_NOTICE.into(),
        facsimile_disclaimer: AWB_FACSIMILE.into(),
        doc_chrome_id: css_content_escape(&awb_number),
    };
    Ok((ctx, inv_label))
}

pub async fn build_cmr_ctx(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
) -> anyhow::Result<(CmrHtmlCtx, String)> {
    use crate::util::*;

    let (inv, enquiry, client, branding, shipment) =
        load_invoice_bundle(db, invoice_id, tenant_id).await?;
    let raw_header = branding.document_header.clone().unwrap_or_default();
    let (letterhead, _) = split_document_header(&raw_header);
    let logo_url = resolve_document_logo_url(
        branding.company_logo_url.as_deref(),
        branding.application_logo_url.as_deref(),
    );
    let logo_uri = fetch_logo_data_uri(logo_url.as_deref()).await;
    let ctxmap = enquiry_context_lines(enquiry.as_ref(), client.as_ref(), &inv, shipment.as_ref());
    let sender = shipper_lines(enquiry.as_ref(), client.as_ref(), &inv).join("\n");
    let consignee = consignee_lines(enquiry.as_ref(), client.as_ref(), &inv).join("\n");
    let inv_label = inv
        .get("invoiceId")
        .and_then(|v| v.as_str())
        .unwrap_or(invoice_id)
        .to_string();
    let company = letterhead_company_name(&raw_header);
    let header_text = if letterhead.is_empty() {
        branding
            .application_name
            .clone()
            .unwrap_or_else(|| "Logistics CRM".into())
    } else {
        letterhead.clone()
    };
    let cmr_no = shipment
        .as_ref()
        .and_then(|s| s.tracking_number.as_deref())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("CMR-{inv_label}"));
    let issue_place = letterhead
        .lines()
        .nth(1)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("—")
        .to_string();
    let inv_date = inv
        .get("createdAt")
        .and_then(|v| v.as_str())
        .map(|s| s.chars().take(10).collect::<String>())
        .unwrap_or_else(|| "—".into());
    let packing = enquiry
        .as_ref()
        .and_then(|e| e.get("packagingType").and_then(|v| v.as_str()))
        .unwrap_or("—")
        .to_string();
    let vehicle = enquiry
        .as_ref()
        .and_then(|e| e.get("roadVehicleType").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();
    let carrier_line = if vehicle.is_empty() {
        company.clone()
    } else {
        format!("{company}\nVehicle: {vehicle}")
    };
    let ctx = CmrHtmlCtx {
        copy_labels: vec![
            "COPY FOR SENDER".into(),
            "COPY FOR CONSIGNEE".into(),
            "COPY FOR CARRIER".into(),
            "COPY — EXTRA".into(),
        ],
        logo_data_uri: logo_uri.unwrap_or_default(),
        header_text,
        cmr_no: cmr_no.clone(),
        sender,
        consignee,
        place_of_delivery: dash(&ctxmap.place_of_delivery),
        place_taking_over: dash(&ctxmap.place_of_receipt),
        documents_attached: "Commercial invoice / packing list as applicable".into(),
        marks_nos: "—".into(),
        num_packages: dash(&ctxmap.pkgs),
        packing_method: dash(&packing),
        nature_of_goods: dash(&ctxmap.commodity),
        statistical_no: dash(&ctxmap.hs_code),
        gross_weight: dash(&ctxmap.weight),
        volume: dash(&ctxmap.volume),
        sender_instructions: enquiry
            .as_ref()
            .and_then(|e| e.get("specialHandling").and_then(|v| v.as_str()))
            .unwrap_or("—")
            .to_string(),
        carrier_instructions: "—".into(),
        cash_on_delivery: "—".into(),
        carrier: carrier_line,
        successive_carriers: "—".into(),
        carrier_reservations: "—".into(),
        special_agreements: "—".into(),
        to_be_paid_by: "Sender".into(),
        established_in: issue_place,
        established_date: inv_date,
        signature_sender: "Sender / stamp".into(),
        signature_carrier: format!("For {company}"),
        goods_received: "—".into(),
        cmr_notice: CMR_NOTICE.into(),
        facsimile_disclaimer: CMR_FACSIMILE.into(),
        doc_chrome_id: css_content_escape(&cmr_no),
    };
    Ok((ctx, inv_label))
}

#[allow(dead_code)]
fn filename_for(kind: DocKind) -> &'static str {
    match kind {
        DocKind::Invoice => "invoice",
        DocKind::Bl => "bl",
        DocKind::Awb => "awb",
        DocKind::Cmr => "cmr",
    }
}

fn dash(s: &str) -> String {
    if s.trim().is_empty() {
        "—".into()
    } else {
        s.to_string()
    }
}

/// Safe string for CSS `content: "..."` (avoid HTML entity escaping of `/`).
pub fn css_content_escape(s: &str) -> String {
    s.replace('\\', "/").replace('"', "'").replace('\n', " ")
}

trait IfEmpty {
    fn if_empty(self, other: String) -> String;
}
impl IfEmpty for String {
    fn if_empty(self, other: String) -> String {
        if self.trim().is_empty() {
            other
        } else {
            self
        }
    }
}

#[derive(Default)]
pub struct EnquiryCtxMap {
    pub commodity: String,
    pub pol: String,
    pub pod: String,
    pub place_of_receipt: String,
    pub place_of_delivery: String,
    pub weight: String,
    pub pkgs: String,
    pub mawb: String,
    pub carrier: String,
    pub flight: String,
    pub origin_port_code: String,
    pub dest_port_code: String,
    pub chargeable_weight: String,
    pub volume: String,
    pub hs_code: String,
    pub declared_value: String,
}

pub fn enquiry_context_lines(
    enquiry: Option<&serde_json::Value>,
    client: Option<&ClientRow>,
    _inv: &serde_json::Value,
    shipment: Option<&ShipmentRow>,
) -> EnquiryCtxMap {
    use crate::util::{money_plain, truncate_text};
    let mut m = EnquiryCtxMap::default();
    if let Some(e) = enquiry {
        m.commodity = e
            .get("commodityDescription")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        m.origin_port_code = e
            .get("originPortCode")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        m.dest_port_code = e
            .get("destPortCode")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        m.pol = e
            .get("routePolText")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .unwrap_or_else(|| {
                [
                    e.get("originCity").and_then(|v| v.as_str()),
                    e.get("originCountry").and_then(|v| v.as_str()),
                ]
                .into_iter()
                .flatten()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(", ")
            });
        m.pod = e
            .get("routePodText")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .unwrap_or_else(|| {
                [
                    e.get("destCity").and_then(|v| v.as_str()),
                    e.get("destCountry").and_then(|v| v.as_str()),
                ]
                .into_iter()
                .flatten()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(", ")
            });
        let pa = e
            .get("pickupAddress")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        m.place_of_receipt = if !pa.is_empty() {
            truncate_text(pa.lines().next().unwrap_or(pa), 200)
        } else {
            m.pol.clone()
        };
        let da = e
            .get("deliveryAddress")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        m.place_of_delivery = if !da.is_empty() {
            truncate_text(da.lines().next().unwrap_or(da), 200)
        } else {
            m.pod.clone()
        };
        if let Some(w) = e.get("grossWeightKg").and_then(|v| v.as_f64()) {
            m.weight = format!("{} KGS", money_plain(w));
        }
        if let Some(cw) = e.get("airChargeableWeightKg").and_then(|v| v.as_f64()) {
            m.chargeable_weight = format!("{} KGS", money_plain(cw));
        }
        if let Some(v) = e.get("volumeCbm").and_then(|v| v.as_f64()) {
            m.volume = format!("{} CBM", money_plain(v));
        }
        m.hs_code = e
            .get("hsCode")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if let Some(dv) = e.get("declaredValueUsd").and_then(|v| v.as_f64()) {
            m.declared_value = format!("USD {}", money_plain(dv));
        }
        if let Some(p) = e
            .get("numPackages")
            .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|n| n as i64)))
        {
            m.pkgs = format!("{p} PKGS");
        }
        m.mawb = e
            .get("airIataCode")
            .and_then(|v| v.as_str())
            .or_else(|| e.get("linkedBookingId").and_then(|v| v.as_str()))
            .unwrap_or("")
            .to_string();
        m.carrier = e
            .get("airPreferredAirline")
            .and_then(|v| v.as_str())
            .or_else(|| e.get("seaShippingLinePreference").and_then(|v| v.as_str()))
            .unwrap_or("")
            .to_string();
    }
    if let Some(s) = shipment {
        if let Some(awb) = s.awb_number.as_deref().filter(|x| !x.is_empty()) {
            if !awb.eq_ignore_ascii_case("fwb pending") {
                m.mawb = awb.to_string();
            }
        }
        if let Some(f) = s
            .flight_iata
            .as_deref()
            .or(s.flight_number.as_deref())
            .filter(|x| !x.is_empty())
        {
            m.flight = f.to_string();
        }
        if let Some(c) = s.carrier_code.as_deref().filter(|x| !x.is_empty()) {
            if m.carrier.is_empty() {
                m.carrier = c.to_string();
            }
        }
        if let Some(d) = s.dep_iata.as_deref().filter(|x| !x.is_empty()) {
            m.origin_port_code = d.to_string();
        }
        if let Some(a) = s.arr_iata.as_deref().filter(|x| !x.is_empty()) {
            m.dest_port_code = a.to_string();
        }
    }
    let _ = client;
    m
}

pub fn shipper_lines(
    enquiry: Option<&serde_json::Value>,
    client: Option<&ClientRow>,
    inv: &serde_json::Value,
) -> Vec<String> {
    let mut lines = Vec::new();
    if let Some(c) = client {
        let name = c
            .company_name
            .as_deref()
            .or(c.client_name.as_deref())
            .unwrap_or("")
            .trim();
        if !name.is_empty() {
            lines.push(name.to_string());
        }
        if let Some(addr) = c.address.as_deref() {
            for x in addr
                .lines()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .take(4)
            {
                lines.push(x.to_string());
            }
        }
        if let Some(gst) = c
            .gst_tax_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            lines.push(format!("GSTIN: {gst}"));
        }
    }
    if lines.is_empty() {
        if let Some(e) = enquiry {
            if let Some(cc) = e.get("customerCompanyName").and_then(|v| v.as_str()) {
                if !cc.trim().is_empty() {
                    lines.push(cc.trim().to_string());
                }
            }
        }
    }
    if lines.is_empty() {
        if let Some(bill) = inv.get("billingAddress").and_then(|v| v.as_str()) {
            for x in bill
                .lines()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .take(5)
            {
                lines.push(x.to_string());
            }
        }
    }
    if lines.is_empty() {
        lines.push("—".into());
    }
    lines
}

pub fn bill_to_lines(client: Option<&ClientRow>, inv: &serde_json::Value) -> Vec<String> {
    let mut bill_lines: Vec<String> = inv
        .get("billingAddress")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect();
    if bill_lines.is_empty() {
        if let Some(c) = client {
            let name = c
                .company_name
                .as_deref()
                .or(c.client_name.as_deref())
                .unwrap_or("")
                .trim();
            if !name.is_empty() {
                bill_lines.push(name.to_string());
            }
            if let Some(addr) = c.address.as_deref() {
                for x in addr
                    .lines()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .take(4)
                {
                    bill_lines.push(x.to_string());
                }
            }
        }
    }
    if let Some(c) = client {
        if let Some(gst) = c
            .gst_tax_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if !bill_lines
                .iter()
                .any(|x| x.to_uppercase().contains("GSTIN"))
            {
                bill_lines.push(format!("GSTIN: {gst}"));
            }
        }
    }
    if bill_lines.is_empty() {
        bill_lines.push("—".into());
    }
    bill_lines
}

pub fn consignee_lines(
    enquiry: Option<&serde_json::Value>,
    client: Option<&ClientRow>,
    inv: &serde_json::Value,
) -> Vec<String> {
    use crate::util::truncate_text;
    let mut lines = Vec::new();
    if let Some(e) = enquiry {
        if let Some(name) = e.get("customerCompanyName").and_then(|v| v.as_str()) {
            if !name.trim().is_empty() {
                lines.push(name.trim().to_string());
            }
        }
        if let Some(cp) = e.get("contactPerson").and_then(|v| v.as_str()) {
            if !cp.trim().is_empty() {
                lines.push(format!("Attn: {}", cp.trim()));
            }
        }
        if let Some(da) = e.get("deliveryAddress").and_then(|v| v.as_str()) {
            for ln in da.lines().map(str::trim).filter(|s| !s.is_empty()) {
                lines.push(ln.to_string());
            }
        }
        let route = [
            e.get("destCity").and_then(|v| v.as_str()),
            e.get("destState").and_then(|v| v.as_str()),
            e.get("destCountry").and_then(|v| v.as_str()),
        ]
        .into_iter()
        .flatten()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(", ");
        if !route.is_empty() {
            let merged = lines.join(", ");
            if !merged.contains(&route) {
                lines.push(route);
            }
        }
    }
    if lines.is_empty() {
        if let Some(c) = client {
            let nm = c
                .company_name
                .as_deref()
                .or(c.client_name.as_deref())
                .unwrap_or("")
                .trim();
            if !nm.is_empty() {
                lines.push(nm.to_string());
            }
        }
    }
    if let Some(bill) = inv.get("billingAddress").and_then(|v| v.as_str()) {
        let existing = lines.join("\n").to_lowercase();
        for ln in bill.lines() {
            let t = ln.trim();
            if !t.is_empty() && !existing.contains(&t.to_lowercase()) {
                lines.push(t.to_string());
                if lines.len() >= 10 {
                    break;
                }
            }
        }
    }
    let trimmed: Vec<_> = lines
        .into_iter()
        .take(10)
        .map(|x| truncate_text(&x, 120))
        .collect();
    if trimmed.is_empty() {
        vec!["—".into()]
    } else {
        trimmed
    }
}
