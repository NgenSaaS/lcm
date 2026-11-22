//! TallyPrime XML for the NgenSaaS Tally agent.
//!
//! The CRM builds each import request (so a mapping fix ships with a CRM release, not a
//! reinstall); the Windows agent posts it to TallyPrime's XML port on the same PC and parses
//! the reply with [`parse_import_reply`]. Pure functions only: no I/O.

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

/// Ledger choices for one Tally company (Settings → Accounting connection → Tally).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TallyMapping {
    pub sales_ledger: String,
    pub cgst_ledger: String,
    pub sgst_ledger: String,
    pub igst_ledger: String,
    /// Empty = no rounding to the rupee.
    pub round_off_ledger: String,
    /// Group new customer ledgers are created under.
    pub customer_group: String,
    pub voucher_type: String,
    /// The company's GST state code (first two digits of its GSTIN), e.g. "33" for Tamil Nadu.
    pub state_code: String,
}

impl TallyMapping {
    /// Fill blanks with Tally's usual names.
    pub fn with_defaults(mut self) -> Self {
        let fill = |s: &mut String, d: &str| {
            if s.trim().is_empty() {
                *s = d.to_string();
            }
        };
        fill(&mut self.sales_ledger, "Sales");
        fill(&mut self.cgst_ledger, "CGST");
        fill(&mut self.sgst_ledger, "SGST");
        fill(&mut self.igst_ledger, "IGST");
        fill(&mut self.customer_group, "Sundry Debtors");
        fill(&mut self.voucher_type, "Sales");
        self
    }

    /// What is still missing before invoices can be posted.
    pub fn problems(&self) -> Vec<&'static str> {
        let mut out = Vec::new();
        if self.sales_ledger.trim().is_empty() {
            out.push("sales ledger");
        }
        if !valid_state_code(&self.state_code) {
            out.push("company GST state code");
        }
        out
    }
}

/// One CRM invoice as Tally needs it.
#[derive(Debug, Clone, PartialEq)]
pub struct TallyInvoice {
    /// Stable per tenant and invoice; Tally keeps it as the voucher's REMOTEID.
    pub remote_id: String,
    pub number: String,
    pub date: NaiveDate,
    pub party: String,
    pub party_gstin: Option<String>,
    pub subtotal: f64,
    pub tax: f64,
    pub narration: String,
}

fn valid_state_code(s: &str) -> bool {
    s.len() == 2 && s.chars().all(|c| c.is_ascii_digit()) && s != "00"
}

fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

/// GST ledgers and amounts for an invoice: CGST + SGST inside the company's state (or when the
/// customer has no GSTIN), IGST across states.
pub fn gst_entries(m: &TallyMapping, inv: &TallyInvoice) -> Vec<(String, f64)> {
    let tax = round2(inv.tax);
    if tax <= 0.0 {
        return Vec::new();
    }
    let party_state = inv
        .party_gstin
        .as_deref()
        .map(str::trim)
        .filter(|g| g.len() >= 2)
        .map(|g| &g[..2])
        .filter(|s| valid_state_code(s));
    match party_state {
        Some(ps) if ps != m.state_code => vec![(m.igst_ledger.clone(), tax)],
        _ => {
            let cgst = round2(tax / 2.0);
            vec![
                (m.cgst_ledger.clone(), cgst),
                (m.sgst_ledger.clone(), round2(tax - cgst)),
            ]
        }
    }
}

/// XML-escape text and attribute values.
pub fn esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c if (c as u32) < 0x20 && c != '\n' && c != '\t' => {}
            c => out.push(c),
        }
    }
    out
}

/// Import request for one invoice: the customer ledger (created or updated) and the sales
/// voucher, addressed to `company`.
pub fn voucher_import_xml(company: &str, m: &TallyMapping, inv: &TallyInvoice) -> String {
    let m = m.clone().with_defaults();
    let party = esc(&inv.party);
    let num = esc(&inv.number);
    let gst = gst_entries(&m, inv);
    let gross = round2(inv.subtotal + gst.iter().map(|(_, a)| a).sum::<f64>());
    let (total, round_off) = if m.round_off_ledger.trim().is_empty() {
        (gross, 0.0)
    } else {
        let t = gross.round();
        (t, round2(t - gross))
    };

    let mut entries = format!(
        "<ALLLEDGERENTRIES.LIST><LEDGERNAME>{party}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>\
         <AMOUNT>-{total:.2}</AMOUNT><BILLALLOCATIONS.LIST><NAME>{num}</NAME><BILLTYPE>New Ref</BILLTYPE>\
         <AMOUNT>-{total:.2}</AMOUNT></BILLALLOCATIONS.LIST></ALLLEDGERENTRIES.LIST>\
         <ALLLEDGERENTRIES.LIST><LEDGERNAME>{sales}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>\
         <AMOUNT>{sub:.2}</AMOUNT></ALLLEDGERENTRIES.LIST>",
        sales = esc(&m.sales_ledger),
        sub = round2(inv.subtotal),
    );
    for (ledger, amount) in &gst {
        entries.push_str(&format!(
            "<ALLLEDGERENTRIES.LIST><LEDGERNAME>{}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>\
             <AMOUNT>{amount:.2}</AMOUNT></ALLLEDGERENTRIES.LIST>",
            esc(ledger)
        ));
    }
    if round_off != 0.0 {
        // Credit is positive in Tally's sign convention; a negative round-off is a debit.
        let deemed = if round_off < 0.0 { "Yes" } else { "No" };
        entries.push_str(&format!(
            "<ALLLEDGERENTRIES.LIST><LEDGERNAME>{}</LEDGERNAME><ISDEEMEDPOSITIVE>{deemed}</ISDEEMEDPOSITIVE>\
             <AMOUNT>{round_off:.2}</AMOUNT></ALLLEDGERENTRIES.LIST>",
            esc(&m.round_off_ledger)
        ));
    }

    let gstin = inv
        .party_gstin
        .as_deref()
        .map(str::trim)
        .filter(|g| !g.is_empty())
        .map(|g| format!("<PARTYGSTIN>{}</PARTYGSTIN>", esc(g)))
        .unwrap_or_default();

    format!(
        "<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA>\
         <REQUESTDESC><REPORTNAME>All Masters</REPORTNAME><STATICVARIABLES>\
         <SVCURRENTCOMPANY>{company}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA>\
         <TALLYMESSAGE xmlns:UDF=\"TallyUDF\"><LEDGER NAME=\"{party}\"><NAME.LIST><NAME>{party}</NAME></NAME.LIST>\
         <PARENT>{group}</PARENT><ISBILLWISEON>Yes</ISBILLWISEON>{gstin}</LEDGER></TALLYMESSAGE>\
         <TALLYMESSAGE xmlns:UDF=\"TallyUDF\"><VOUCHER REMOTEID=\"{rid}\" VCHTYPE=\"{vt}\" ACTION=\"Create\">\
         <DATE>{date}</DATE><VOUCHERTYPENAME>{vt}</VOUCHERTYPENAME><VOUCHERNUMBER>{num}</VOUCHERNUMBER>\
         <REFERENCE>{num}</REFERENCE><PARTYLEDGERNAME>{party}</PARTYLEDGERNAME><NARRATION>{narr}</NARRATION>\
         <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>{entries}</VOUCHER></TALLYMESSAGE>\
         </REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>",
        company = esc(company),
        group = esc(&m.customer_group),
        rid = esc(&inv.remote_id),
        vt = esc(&m.voucher_type),
        date = inv.date.format("%Y%m%d"),
        narr = esc(&inv.narration),
    )
}

/// Request: the companies currently open in TallyPrime.
pub fn list_companies_request() -> String {
    "<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE>\
     <ID>NgenSaaS Companies</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>\
     </STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME=\"NgenSaaS Companies\" ISMODIFY=\"No\">\
     <TYPE>Company</TYPE><FETCH>Name</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>"
        .to_string()
}

/// Request: every ledger (name and parent group) of `company`.
pub fn list_ledgers_request(company: &str) -> String {
    format!(
        "<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE>\
         <ID>NgenSaaS Ledgers</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>\
         <SVCURRENTCOMPANY>{}</SVCURRENTCOMPANY></STATICVARIABLES><TDL><TDLMESSAGE>\
         <COLLECTION NAME=\"NgenSaaS Ledgers\" ISMODIFY=\"No\"><TYPE>Ledger</TYPE><FETCH>Name, Parent</FETCH>\
         </COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>",
        esc(company)
    )
}

/// Tally's answer to an import request.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReply {
    pub created: u32,
    pub altered: u32,
    pub errors: u32,
    pub exceptions: u32,
    pub last_voucher_id: Option<String>,
    pub messages: Vec<String>,
}

impl ImportReply {
    /// The voucher was accepted: nothing failed and at least one record was written.
    pub fn ok(&self) -> bool {
        self.errors == 0 && self.exceptions == 0 && (self.created + self.altered) > 0
    }
}

fn unesc(s: &str) -> String {
    s.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

/// Text of every `<tag>…</tag>` in `xml` (tags compared case-insensitively, no nesting).
pub fn tag_values(xml: &str, tag: &str) -> Vec<String> {
    let lower = xml.to_ascii_lowercase();
    let open = format!("<{}", tag.to_ascii_lowercase());
    let close = format!("</{}>", tag.to_ascii_lowercase());
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(i) = lower[from..].find(&open) {
        let start = from + i;
        let after = start + open.len();
        // `<NAME>` must not match `<NAME.LIST>`.
        match lower.as_bytes().get(after) {
            Some(b'>') | Some(b' ') => {}
            _ => {
                from = after;
                continue;
            }
        }
        let Some(gt) = lower[after..].find('>') else {
            break;
        };
        let body = after + gt + 1;
        let Some(end) = lower[body..].find(&close) else {
            break;
        };
        out.push(unesc(xml[body..body + end].trim()));
        from = body + end + close.len();
    }
    out
}

fn num(xml: &str, tag: &str) -> u32 {
    tag_values(xml, tag)
        .first()
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(0)
}

/// Parse the `<RESPONSE>` of an import request.
pub fn parse_import_reply(xml: &str) -> ImportReply {
    let mut messages = tag_values(xml, "LINEERROR");
    if messages.is_empty() && !xml.to_ascii_lowercase().contains("<response") {
        messages.push(format!(
            "Unexpected answer from Tally: {}",
            xml.chars().take(200).collect::<String>()
        ));
    }
    ImportReply {
        created: num(xml, "CREATED"),
        altered: num(xml, "ALTERED"),
        errors: num(xml, "ERRORS"),
        exceptions: num(xml, "EXCEPTIONS"),
        last_voucher_id: tag_values(xml, "LASTVCHID")
            .into_iter()
            .next()
            .filter(|v| !v.is_empty() && v != "0"),
        messages,
    }
}

/// Ledger as listed by [`list_ledgers_request`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TallyLedger {
    pub name: String,
    pub parent: String,
}

/// Names from a company collection reply.
pub fn parse_companies(xml: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for block in split_objects(xml, "COMPANY") {
        let name = attr(&block, "NAME").or_else(|| tag_values(&block, "NAME").into_iter().next());
        if let Some(n) = name.filter(|n| !n.is_empty()) {
            if !out.contains(&n) {
                out.push(n);
            }
        }
    }
    out
}

/// Ledgers from a ledger collection reply.
pub fn parse_ledgers(xml: &str) -> Vec<TallyLedger> {
    split_objects(xml, "LEDGER")
        .into_iter()
        .filter_map(|b| {
            let name = attr(&b, "NAME").or_else(|| tag_values(&b, "NAME").into_iter().next())?;
            let parent = tag_values(&b, "PARENT")
                .into_iter()
                .next()
                .unwrap_or_default();
            Some(TallyLedger { name, parent })
        })
        .collect()
}

fn split_objects(xml: &str, tag: &str) -> Vec<String> {
    let lower = xml.to_ascii_lowercase();
    let open = format!("<{}", tag.to_ascii_lowercase());
    let close = format!("</{}>", tag.to_ascii_lowercase());
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(i) = lower[from..].find(&open) {
        let start = from + i;
        let after = start + open.len();
        if !matches!(lower.as_bytes().get(after), Some(b'>') | Some(b' ')) {
            from = after;
            continue;
        }
        let Some(end) = lower[start..].find(&close) else {
            break;
        };
        out.push(xml[start..start + end + close.len()].to_string());
        from = start + end + close.len();
    }
    out
}

fn attr(block: &str, name: &str) -> Option<String> {
    let head_end = block.find('>')?;
    let head = &block[..head_end];
    let lower = head.to_ascii_lowercase();
    let key = format!("{}=\"", name.to_ascii_lowercase());
    let i = lower.find(&key)? + key.len();
    let j = head[i..].find('"')?;
    Some(unesc(&head[i..i + j]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mapping() -> TallyMapping {
        TallyMapping {
            state_code: "33".into(),
            ..Default::default()
        }
        .with_defaults()
    }

    fn inv(gstin: Option<&str>, tax: f64) -> TallyInvoice {
        TallyInvoice {
            remote_id: "ngensaas:t_1:inv_1".into(),
            number: "INV-000042".into(),
            date: NaiveDate::from_ymd_opt(2026, 11, 22).unwrap(),
            party: "Kaveri Exports & Co".into(),
            party_gstin: gstin.map(str::to_string),
            subtotal: 1000.0,
            tax,
            narration: "NgenSaaS invoice INV-000042".into(),
        }
    }

    #[test]
    fn intra_state_splits_cgst_sgst() {
        let e = gst_entries(&mapping(), &inv(Some("33ABCDE1234F1Z5"), 180.01));
        assert_eq!(e, vec![("CGST".into(), 90.01), ("SGST".into(), 90.0)]);
    }

    #[test]
    fn inter_state_uses_igst_and_unregistered_stays_local() {
        assert_eq!(
            gst_entries(&mapping(), &inv(Some("27ABCDE1234F1Z5"), 180.0)),
            vec![("IGST".into(), 180.0)]
        );
        assert_eq!(gst_entries(&mapping(), &inv(None, 180.0)).len(), 2);
        assert!(gst_entries(&mapping(), &inv(None, 0.0)).is_empty());
    }

    #[test]
    fn voucher_balances_and_escapes() {
        let x = voucher_import_xml("Kaveri <Main>", &mapping(), &inv(Some("27X"), 180.0));
        assert!(x.contains("<SVCURRENTCOMPANY>Kaveri &lt;Main&gt;</SVCURRENTCOMPANY>"));
        assert!(x.contains("Kaveri Exports &amp; Co"));
        assert!(x.contains("REMOTEID=\"ngensaas:t_1:inv_1\""));
        assert!(x.contains("<DATE>20261122</DATE>"));
        // Debits (negative) equal credits (positive).
        let amounts: Vec<f64> = tag_values(&x, "AMOUNT")
            .iter()
            .map(|a| a.parse().unwrap())
            .collect();
        // Bill allocation repeats the party amount; skip it.
        let sum: f64 = amounts
            .iter()
            .enumerate()
            .filter(|(i, _)| *i != 1)
            .map(|(_, a)| a)
            .sum();
        assert!(sum.abs() < 0.001, "unbalanced: {amounts:?}");
    }

    #[test]
    fn round_off_keeps_the_voucher_balanced() {
        let m = TallyMapping {
            round_off_ledger: "Round Off".into(),
            ..mapping()
        };
        let x = voucher_import_xml("C", &m, &inv(None, 180.4));
        assert!(x.contains("<AMOUNT>-1180.00</AMOUNT>"));
        assert!(x.contains("<LEDGERNAME>Round Off</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-0.40</AMOUNT>"));
    }

    #[test]
    fn parses_replies() {
        let ok = "<RESPONSE><CREATED>1</CREATED><ALTERED>1</ALTERED><DELETED>0</DELETED><LASTVCHID>4521</LASTVCHID>\
                  <LASTMID>0</LASTMID><COMBINED>0</COMBINED><IGNORED>0</IGNORED><ERRORS>0</ERRORS><CANCELLED>0</CANCELLED>\
                  <EXCEPTIONS>0</EXCEPTIONS></RESPONSE>";
        let r = parse_import_reply(ok);
        assert!(r.ok());
        assert_eq!(r.last_voucher_id.as_deref(), Some("4521"));

        let bad = "<RESPONSE><LINEERROR>Ledger &apos;CGST&apos; does not exist!</LINEERROR><CREATED>0</CREATED>\
                   <ALTERED>0</ALTERED><ERRORS>1</ERRORS><EXCEPTIONS>0</EXCEPTIONS></RESPONSE>";
        let r = parse_import_reply(bad);
        assert!(!r.ok());
        assert_eq!(
            r.messages,
            vec!["Ledger 'CGST' does not exist!".to_string()]
        );

        assert!(!parse_import_reply("<html>busy</html>").ok());
    }

    #[test]
    fn parses_collections() {
        let c = "<ENVELOPE><BODY><DATA><COLLECTION><COMPANY NAME=\"Kaveri Logistics\"><NAME.LIST><NAME>Kaveri Logistics</NAME></NAME.LIST></COMPANY>\
                 <COMPANY NAME=\"Kaveri Air\"></COMPANY></COLLECTION></DATA></BODY></ENVELOPE>";
        assert_eq!(parse_companies(c), vec!["Kaveri Logistics", "Kaveri Air"]);
        let l = "<COLLECTION><LEDGER NAME=\"CGST\"><PARENT>Duties &amp; Taxes</PARENT></LEDGER><LEDGER NAME=\"Sales\"><PARENT>Sales Accounts</PARENT></LEDGER></COLLECTION>";
        assert_eq!(
            parse_ledgers(l),
            vec![
                TallyLedger {
                    name: "CGST".into(),
                    parent: "Duties & Taxes".into()
                },
                TallyLedger {
                    name: "Sales".into(),
                    parent: "Sales Accounts".into()
                },
            ]
        );
    }
}
