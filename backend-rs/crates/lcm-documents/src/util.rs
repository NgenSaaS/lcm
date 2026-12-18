use std::io::Cursor;

pub const INVOICE_LINE_CAP: usize = 200;
pub const INVOICE_MIN_BODY_ROWS: usize = 12;
pub const GOODS_FACE_LINES: usize = 18;
pub const GOODS_CONT_LINES: usize = 40;

pub fn truncate_text(s: &str, max_len: usize) -> String {
    let t: String = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() <= max_len {
        return t;
    }
    let mut out: String = t.chars().take(max_len.saturating_sub(1)).collect();
    out.push('…');
    out
}

pub fn money_plain(n: f64) -> String {
    format!("{n:.2}")
}

pub fn money_comma(n: f64) -> String {
    let s = format!("{n:.2}");
    let (ip, fp) = s.split_once('.').unwrap_or((&s, "00"));
    let neg = ip.starts_with('-');
    let digits = ip.trim_start_matches('-');
    let mut groups = Vec::new();
    let chars: Vec<char> = digits.chars().collect();
    let mut i = chars.len();
    while i > 0 {
        let start = i.saturating_sub(3);
        groups.push(chars[start..i].iter().collect::<String>());
        i = start;
    }
    groups.reverse();
    let joined = groups.join(",");
    if neg {
        format!("-{joined}.{fp}")
    } else {
        format!("{joined}.{fp}")
    }
}

/// Prefer company document logo, then application logo.
pub fn resolve_document_logo_url(
    company_logo_url: Option<&str>,
    application_logo_url: Option<&str>,
) -> Option<String> {
    let company = company_logo_url.map(str::trim).filter(|s| !s.is_empty());
    if let Some(u) = company {
        return Some(u.to_string());
    }
    application_logo_url
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
}

pub fn extract_gstin(text: &str) -> Option<String> {
    let upper = text.to_ascii_uppercase();
    let bytes = upper.as_bytes();
    let n = bytes.len();
    let mut i = 0;
    while i + 15 <= n {
        if is_gstin_at(bytes, i) {
            let s = &upper[i..i + 15];
            let before_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
            let after_ok = i + 15 >= n || !bytes[i + 15].is_ascii_alphanumeric();
            if before_ok && after_ok {
                return Some(s.to_string());
            }
        }
        i += 1;
    }
    None
}

fn is_gstin_at(bytes: &[u8], i: usize) -> bool {
    // 2 digits + 5 letters + 4 digits + letter + [1-9A-Z] + Z + alnum
    if i + 15 > bytes.len() {
        return false;
    }
    let b = &bytes[i..i + 15];
    if !(b[0].is_ascii_digit() && b[1].is_ascii_digit()) {
        return false;
    }
    if !b[2..7].iter().all(|c| c.is_ascii_uppercase()) {
        return false;
    }
    if !b[7..11].iter().all(|c| c.is_ascii_digit()) {
        return false;
    }
    if !b[11].is_ascii_uppercase() {
        return false;
    }
    let c12 = b[12];
    if !((c12.is_ascii_uppercase()) || (c12.is_ascii_digit() && c12 != b'0')) {
        return false;
    }
    if b[13] != b'Z' {
        return false;
    }
    b[14].is_ascii_alphanumeric()
}

pub fn gstin_state_code(gstin: Option<&str>) -> Option<String> {
    let g = gstin
        .map(str::trim)
        .filter(|s| !s.is_empty())?
        .to_ascii_uppercase();
    if g.len() >= 2 && g.as_bytes()[0].is_ascii_digit() && g.as_bytes()[1].is_ascii_digit() {
        Some(g[..2].to_string())
    } else {
        None
    }
}

/// ``igst`` when seller/buyer state codes differ; else ``cgst_sgst``.
pub fn resolve_tax_mode(seller_gstin: Option<&str>, buyer_gstin: Option<&str>) -> &'static str {
    let ss = gstin_state_code(seller_gstin);
    let bs = gstin_state_code(buyer_gstin);
    match (ss, bs) {
        (Some(a), Some(b)) if a != b => "igst",
        _ => "cgst_sgst",
    }
}

pub fn invoice_line_rollups(item: &serde_json::Value) -> (f64, f64, f64, f64) {
    let qty = item.get("quantity").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let price = item.get("price").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let pct = item
        .get("taxPercent")
        .or_else(|| item.get("tax_percent"))
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0);
    let line = qty * price;
    let tax = line * (pct / 100.0);
    let half = tax / 2.0;
    (line, tax, half, half)
}

pub fn split_document_header(header: &str) -> (String, String) {
    let raw = header.trim();
    if raw.is_empty() {
        return (String::new(), String::new());
    }
    let lines: Vec<&str> = raw.lines().collect();
    let mut bank_idx = None;
    for (i, line) in lines.iter().enumerate() {
        let s = line.trim();
        let u = s.to_ascii_uppercase();
        if u == "BANK:" || u.starts_with("BANK:") {
            bank_idx = Some(i);
            break;
        }
    }
    let Some(idx) = bank_idx else {
        return (raw.to_string(), String::new());
    };
    let letter = lines[..idx].join("\n").trim().to_string();
    let mut bank_lines: Vec<String> = lines[idx..].iter().map(|s| (*s).to_string()).collect();
    if let Some(first) = bank_lines.first_mut() {
        let u = first.trim().to_ascii_uppercase();
        if u.starts_with("BANK:") {
            let rest = first.trim()[5..].trim().to_string();
            *first = rest;
        }
    }
    let bank = bank_lines
        .into_iter()
        .map(|x| x.trim().to_string())
        .filter(|x| !x.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    (letter, bank)
}

pub fn letterhead_company_name(header_text: &str) -> String {
    let (letter, _) = split_document_header(header_text);
    for line in letter.lines() {
        let t = line.trim();
        if !t.is_empty() && !t.to_ascii_uppercase().starts_with("GSTIN") {
            return t.to_string();
        }
    }
    "Authorised signatory".into()
}

pub fn amount_in_words(amount: f64, currency: &str) -> String {
    let cur = currency.trim().to_ascii_uppercase();
    let whole = amount.round() as i64;
    format!(
        "{cur} {} Only",
        number_to_words(whole.abs()).replace('-', " ")
    )
}

fn number_to_words(n: i64) -> String {
    if n == 0 {
        return "Zero".into();
    }
    const ONES: [&str; 20] = [
        "",
        "One",
        "Two",
        "Three",
        "Four",
        "Five",
        "Six",
        "Seven",
        "Eight",
        "Nine",
        "Ten",
        "Eleven",
        "Twelve",
        "Thirteen",
        "Fourteen",
        "Fifteen",
        "Sixteen",
        "Seventeen",
        "Eighteen",
        "Nineteen",
    ];
    const TENS: [&str; 10] = [
        "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety",
    ];
    fn under_thousand(n: i64) -> String {
        let mut parts = Vec::new();
        let h = n / 100;
        let r = n % 100;
        if h > 0 {
            parts.push(format!("{} Hundred", ONES[h as usize]));
        }
        if r > 0 {
            if r < 20 {
                parts.push(ONES[r as usize].to_string());
            } else {
                let t = r / 10;
                let o = r % 10;
                if o == 0 {
                    parts.push(TENS[t as usize].to_string());
                } else {
                    parts.push(format!("{} {}", TENS[t as usize], ONES[o as usize]));
                }
            }
        }
        parts.join(" ")
    }
    let mut n = n;
    let mut parts = Vec::new();
    let crore = n / 10_000_000;
    n %= 10_000_000;
    let lakh = n / 100_000;
    n %= 100_000;
    let thousand = n / 1000;
    n %= 1000;
    if crore > 0 {
        parts.push(format!("{} Crore", under_thousand(crore)));
    }
    if lakh > 0 {
        parts.push(format!("{} Lakh", under_thousand(lakh)));
    }
    if thousand > 0 {
        parts.push(format!("{} Thousand", under_thousand(thousand)));
    }
    if n > 0 {
        parts.push(under_thousand(n));
    }
    parts.join(" ")
}

pub async fn fetch_logo_data_uri(url: Option<&str>) -> Option<String> {
    let u = url.map(str::trim).filter(|s| !s.is_empty())?;
    if u.starts_with("data:") {
        return Some(u.to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .ok()?;
    let resp = client.get(u).send().await.ok()?.error_for_status().ok()?;
    let bytes = resp.bytes().await.ok()?;
    let mime = if bytes.starts_with(b"\x89PNG") {
        "image/png"
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        "image/jpeg"
    } else if bytes.starts_with(b"<svg") || bytes.starts_with(b"<?xml") {
        "image/svg+xml"
    } else {
        "image/png"
    };
    let b64 = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &bytes);
    Some(format!("data:{mime};base64,{b64}"))
}

/// Split multiline goods description into face + continuation chunks.
pub fn split_goods_pages(goods: &str) -> (String, Vec<String>) {
    let lines: Vec<&str> = goods
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    if lines.is_empty() {
        return ("As per invoice".into(), Vec::new());
    }
    let face = lines
        .iter()
        .take(GOODS_FACE_LINES)
        .copied()
        .collect::<Vec<_>>()
        .join("\n");
    let rest: Vec<&str> = lines.into_iter().skip(GOODS_FACE_LINES).collect();
    if rest.is_empty() {
        return (face, Vec::new());
    }
    let mut chunks = Vec::new();
    for chunk in rest.chunks(GOODS_CONT_LINES) {
        chunks.push(chunk.join("\n"));
    }
    (face, chunks)
}

fn cell(text: &str, bold: bool) -> docx_rs::TableCell {
    use docx_rs::*;
    let run = if bold {
        Run::new().add_text(text).bold().size(16)
    } else {
        Run::new().add_text(text).size(16)
    };
    TableCell::new().add_paragraph(Paragraph::new().add_run(run))
}

pub fn write_invoice_docx_structured(
    ctx: &crate::context::InvoiceHtmlCtx,
) -> anyhow::Result<Vec<u8>> {
    use docx_rs::*;
    let mut doc = Docx::new()
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("TAX INVOICE — {}", ctx.invoice_no))
                    .bold()
                    .size(28),
            ),
        )
        .add_paragraph(Paragraph::new().add_run(Run::new().add_text(&ctx.header_text).size(18)))
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!(
                        "Tax: {} | Reverse charge: {} | e-Invoice: {}",
                        ctx.tax_regime_label, ctx.reverse_charge, ctx.e_invoice_ref
                    ))
                    .size(16),
            ),
        )
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("Bill to:\n{}", ctx.bill_to))
                    .size(16),
            ),
        )
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("Shipper:\n{}", ctx.shipper))
                    .size(16),
            ),
        )
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("Consignee:\n{}", ctx.consignee))
                    .size(16),
            ),
        );

    let mut rows = vec![TableRow::new(vec![
        cell("S.No", true),
        cell("Description", true),
        cell("SAC", true),
        cell("Qty", true),
        cell("Curr", true),
        cell("Rate", true),
        cell("Taxable", true),
        cell("Tax%", true),
        cell(&ctx.tax_h1, true),
        cell(&ctx.tax_h2, true),
        cell("Amount", true),
    ])];
    for row in &ctx.line_rows {
        if row.is_spacer {
            continue;
        }
        rows.push(TableRow::new(vec![
            cell(&row.no, false),
            cell(&row.name, false),
            cell(&row.sac, false),
            cell(&row.qty, false),
            cell(&row.curr, false),
            cell(&row.rate, false),
            cell(&row.taxable, false),
            cell(&row.tax_pct, false),
            cell(&row.tax_a, false),
            cell(&row.tax_b, false),
            cell(&row.amount, false),
        ]));
    }
    rows.push(TableRow::new(vec![
        cell("", true),
        cell("Totals", true),
        cell("", false),
        cell("", false),
        cell("", false),
        cell("", false),
        cell(&ctx.subtotal, true),
        cell("", false),
        cell(&ctx.tax_total_a, true),
        cell(&ctx.tax_total_b, true),
        cell(&ctx.total, true),
    ]));
    doc = doc.add_table(Table::new(rows));
    doc = doc
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("Amount in words: {}", ctx.amount_words))
                    .size(18),
            ),
        )
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("BANK DETAILS\n{}", ctx.bank_details))
                    .size(16),
            ),
        )
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("For {}\nAuthorised signatory", ctx.signatory_line))
                    .bold()
                    .size(18),
            ),
        );

    let mut buf = Cursor::new(Vec::new());
    doc.build().pack(&mut buf)?;
    Ok(buf.into_inner())
}

pub fn write_transport_docx_structured(
    ctx: &crate::context::TransportHtmlCtx,
) -> anyhow::Result<Vec<u8>> {
    use docx_rs::*;
    let copies = ctx.copy_labels.join(" / ");
    let mut doc = Docx::new()
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("{} — {}", ctx.doc_title, ctx.bl_no))
                    .bold()
                    .size(28),
            ),
        )
        .add_paragraph(
            Paragraph::new().add_run(Run::new().add_text(format!("Copies: {copies}")).size(16)),
        )
        .add_paragraph(Paragraph::new().add_run(Run::new().add_text(&ctx.header_text).size(18)))
        .add_paragraph(Paragraph::new().add_run(Run::new().add_text(&ctx.legalese).size(14)));

    let party_rows = vec![
        TableRow::new(vec![cell("Shipper", true), cell(&ctx.shipper, false)]),
        TableRow::new(vec![cell("Consignee", true), cell(&ctx.consignee, false)]),
        TableRow::new(vec![cell("Notify", true), cell(&ctx.notify, false)]),
        TableRow::new(vec![
            cell("Place of receipt", true),
            cell(&ctx.place_of_receipt, false),
        ]),
        TableRow::new(vec![cell(&ctx.pol_label, true), cell(&ctx.pol, false)]),
        TableRow::new(vec![cell(&ctx.pod_label, true), cell(&ctx.pod, false)]),
        TableRow::new(vec![
            cell(&ctx.conveyance_label, true),
            cell(&ctx.carrier, false),
        ]),
        TableRow::new(vec![
            cell("Place of delivery", true),
            cell(&ctx.place_of_delivery, false),
        ]),
        TableRow::new(vec![cell("Mode", true), cell(&ctx.mode, false)]),
        TableRow::new(vec![
            cell("Freight payable", true),
            cell(&ctx.freight_payable, false),
        ]),
        TableRow::new(vec![
            cell("Place / date of issue", true),
            cell(&ctx.issue_place, false),
        ]),
        TableRow::new(vec![
            cell("Goods (face)", true),
            cell(&ctx.goods_face, false),
        ]),
    ];
    doc = doc.add_table(Table::new(party_rows));
    for (i, chunk) in ctx.goods_continuation.iter().enumerate() {
        doc = doc.add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("GOODS (continued {})\n{}", i + 1, chunk))
                    .size(16),
            ),
        );
    }
    doc = doc.add_paragraph(
        Paragraph::new().add_run(
            Run::new()
                .add_text(format!("{}\nSignature / stamp", ctx.signatory_line))
                .bold()
                .size(18),
        ),
    );
    if ctx.include_terms {
        doc = doc
            .add_paragraph(
                Paragraph::new().add_run(
                    Run::new()
                        .add_text("STANDARD CONDITIONS OF CARRIAGE")
                        .bold()
                        .size(22),
                ),
            )
            .add_paragraph(
                Paragraph::new().add_run(Run::new().add_text(STANDARD_CONDITIONS_TEXT).size(14)),
            );
    }

    let mut buf = Cursor::new(Vec::new());
    doc.build().pack(&mut buf)?;
    Ok(buf.into_inner())
}

pub fn write_awb_docx_structured(ctx: &crate::context::AwbHtmlCtx) -> anyhow::Result<Vec<u8>> {
    use docx_rs::*;
    let mut doc = Docx::new()
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("AIR WAYBILL (Neutral) — {}", ctx.awb_number))
                    .bold()
                    .size(28),
            ),
        )
        .add_paragraph(
            Paragraph::new().add_run(Run::new().add_text(&ctx.facsimile_disclaimer).size(14)),
        );
    let rows = vec![
        TableRow::new(vec![cell("Shipper", true), cell(&ctx.shipper, false)]),
        TableRow::new(vec![cell("Consignee", true), cell(&ctx.consignee, false)]),
        TableRow::new(vec![cell("Agent", true), cell(&ctx.agent_name, false)]),
        TableRow::new(vec![
            cell("Airport dep", true),
            cell(&ctx.airport_dep, false),
        ]),
        TableRow::new(vec![
            cell("Airport dest", true),
            cell(&ctx.airport_dest, false),
        ]),
        TableRow::new(vec![
            cell("Flight / date", true),
            cell(&ctx.flight_date, false),
        ]),
        TableRow::new(vec![cell("Pieces", true), cell(&ctx.pieces, false)]),
        TableRow::new(vec![
            cell("Gross weight", true),
            cell(&ctx.gross_weight, false),
        ]),
        TableRow::new(vec![
            cell("Chargeable weight", true),
            cell(&ctx.chargeable_weight, false),
        ]),
        TableRow::new(vec![
            cell("Nature of goods", true),
            cell(&ctx.nature_of_goods, false),
        ]),
        TableRow::new(vec![
            cell("Total charge", true),
            cell(&ctx.total_charge, false),
        ]),
        TableRow::new(vec![
            cell("Executed", true),
            cell(
                &format!("{} — {}", ctx.executed_date, ctx.executed_at),
                false,
            ),
        ]),
    ];
    doc = doc.add_table(Table::new(rows));
    doc = doc.add_paragraph(
        Paragraph::new().add_run(Run::new().add_text(&ctx.montreal_notice).size(14)),
    );
    let mut buf = Cursor::new(Vec::new());
    doc.build().pack(&mut buf)?;
    Ok(buf.into_inner())
}

pub fn write_cmr_docx_structured(ctx: &crate::context::CmrHtmlCtx) -> anyhow::Result<Vec<u8>> {
    use docx_rs::*;
    let mut doc = Docx::new()
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("CMR — {}", ctx.cmr_no))
                    .bold()
                    .size(28),
            ),
        )
        .add_paragraph(
            Paragraph::new().add_run(Run::new().add_text(&ctx.facsimile_disclaimer).size(14)),
        );
    let rows = vec![
        TableRow::new(vec![cell("1 Sender", true), cell(&ctx.sender, false)]),
        TableRow::new(vec![cell("2 Consignee", true), cell(&ctx.consignee, false)]),
        TableRow::new(vec![
            cell("3 Place of delivery", true),
            cell(&ctx.place_of_delivery, false),
        ]),
        TableRow::new(vec![
            cell("4 Taking over", true),
            cell(&ctx.place_taking_over, false),
        ]),
        TableRow::new(vec![
            cell("7 Packages", true),
            cell(&ctx.num_packages, false),
        ]),
        TableRow::new(vec![
            cell("9 Nature", true),
            cell(&ctx.nature_of_goods, false),
        ]),
        TableRow::new(vec![
            cell("11 Gross weight", true),
            cell(&ctx.gross_weight, false),
        ]),
        TableRow::new(vec![cell("16 Carrier", true), cell(&ctx.carrier, false)]),
        TableRow::new(vec![
            cell("21 Established", true),
            cell(
                &format!("{} / {}", ctx.established_in, ctx.established_date),
                false,
            ),
        ]),
    ];
    doc = doc.add_table(Table::new(rows));
    doc =
        doc.add_paragraph(Paragraph::new().add_run(Run::new().add_text(&ctx.cmr_notice).size(14)));
    let mut buf = Cursor::new(Vec::new());
    doc.build().pack(&mut buf)?;
    Ok(buf.into_inner())
}

pub const STANDARD_CONDITIONS_TEXT: &str = "\
1. Definitions. \"Carrier\" means the multimodal transport operator / freight forwarder named on the face of this document. \
\"Merchant\" includes the shipper, consignee, holder of this document, and owner of the goods.

2. Acceptance. By accepting this document the Merchant agrees to these conditions. Goods are received in apparent good order \
and condition unless otherwise noted.

3. Carrier's responsibility. The Carrier undertakes to perform or procure performance of the transport from the place of receipt \
to the place of delivery and is responsible for loss of or damage to the goods occurring while the goods are in its charge, \
subject to the defences and limitations in these conditions and applicable law.

4. Liberties. The Carrier may use any means of transport, route, or place of storage, and may subcontract carriage without notice.

5. Dangerous goods. Merchant warrants goods are not dangerous unless declared in writing; undeclared dangerous goods may be landed, \
destroyed, or rendered harmless without compensation.

6. Delivery. Delivery against one original duly endorsed discharges the Carrier. If originals are issued, surrender of one original \
is required for delivery unless the Carrier agrees otherwise in writing.

7. Lien. The Carrier has a lien on the goods and documents for all sums due, including freight, demurrage, detention, and expenses.

8. Claims. Notice of loss or damage must be given in writing at or within the time prescribed by applicable conventions or law; \
suit must be brought within the applicable limitation period.

9. Limitation. Where conventions apply (e.g. Hague-Visby, CMR, Montreal), those limits apply. Otherwise the Carrier's liability \
shall not exceed the package / weight limits customary for the mode used, or as stated on the face of this document.

10. Law and jurisdiction. Disputes are subject to the law and courts of the place of business of the Carrier named herein, \
unless mandatory law provides otherwise.

These house standard conditions are appended for operational use and do not replace mandatory statutory forms (full IATA AWB / CMR Convention).";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn logo_prefers_company_then_app() {
        assert_eq!(
            resolve_document_logo_url(Some("https://co/logo.png"), Some("https://app/logo.png")),
            Some("https://co/logo.png".into())
        );
        assert_eq!(
            resolve_document_logo_url(Some("  "), Some("https://app/logo.png")),
            Some("https://app/logo.png".into())
        );
        assert_eq!(resolve_document_logo_url(None, None), None);
    }

    #[test]
    fn tax_mode_igst_when_states_differ() {
        assert_eq!(
            resolve_tax_mode(Some("27AAAAA0000A1Z5"), Some("29BBBBB0000B1Z5")),
            "igst"
        );
        assert_eq!(
            resolve_tax_mode(Some("27AAAAA0000A1Z5"), Some("27CCCCC0000C1Z5")),
            "cgst_sgst"
        );
        assert_eq!(resolve_tax_mode(Some("27AAAAA0000A1Z5"), None), "cgst_sgst");
    }

    #[test]
    fn extract_gstin_from_letterhead() {
        let h = "Acme FF\nGSTIN: 27AAAAA0000A1Z5\nBANK:\nHDFC";
        assert_eq!(extract_gstin(h).as_deref(), Some("27AAAAA0000A1Z5"));
    }

    #[test]
    fn goods_split_face_and_continuation() {
        let lines: Vec<String> = (1..=25).map(|i| format!("PKG {i}")).collect();
        let body = lines.join("\n");
        let (face, cont) = split_goods_pages(&body);
        assert_eq!(face.lines().count(), GOODS_FACE_LINES);
        assert!(!cont.is_empty());
        assert_eq!(cont[0].lines().count(), 7);
    }
}
