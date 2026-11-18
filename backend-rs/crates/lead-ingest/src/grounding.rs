//! Hallucination guard: every extracted value must be traceable to the message text.
//!
//! The model is instructed to return null for unstated values; this module enforces it. Values
//! with no textual evidence are removed (set to `None`) and reported as `ungrounded_fields`, so a
//! draft never shows a port, weight or Incoterm the client did not write.

use lcm_enquiry::automation::ExtractedEnquiry;
use std::collections::HashSet;

struct Source {
    lower: String,
    words: HashSet<String>,
    numbers: Vec<f64>,
    digits: String,
}

impl Source {
    fn new(text: &str) -> Self {
        let lower = text.to_lowercase();
        let words = lower
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(str::to_string)
            .collect();
        let mut numbers = Vec::new();
        let mut cur = String::new();
        for c in lower.chars().chain(std::iter::once(' ')) {
            if c.is_ascii_digit() || ((c == '.' || c == ',') && !cur.is_empty()) {
                cur.push(c);
            } else if !cur.is_empty() {
                let t = cur.trim_end_matches(['.', ',']);
                // "1,200" → 1200 ; "1,5" → 1.5 ; "1.200,50" is rare in freight mail, ignored.
                let n = if t.matches(',').count() >= 1
                    && t.rsplit(',').next().is_some_and(|d| d.len() == 3)
                {
                    t.replace(',', "").parse().ok()
                } else {
                    t.replace(',', ".").parse().ok()
                };
                if let Some(n) = n {
                    numbers.push(n);
                }
                cur.clear();
            }
        }
        let digits = lower.chars().filter(|c| c.is_ascii_digit()).collect();
        Self {
            lower,
            words,
            numbers,
            digits,
        }
    }

    fn has_word(&self, w: &str) -> bool {
        self.words.contains(&w.to_lowercase())
    }

    fn has_number(&self, n: f64) -> bool {
        self.numbers.iter().any(|x| (x - n).abs() < 1e-6)
    }

    /// Dates: an ISO date is grounded when its day number and its month (name or number) both
    /// appear; free-text dates ("next Monday", "end of month") fall back to `mentions`.
    fn mentions_date(&self, value: &str) -> bool {
        const MONTHS: [&str; 12] = [
            "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
        ];
        let parts: Vec<&str> = value.trim().split('-').collect();
        if parts.len() == 3 && parts.iter().all(|p| p.chars().all(|c| c.is_ascii_digit())) {
            let month: usize = parts[1].parse().unwrap_or(0);
            let day = parts[2].trim_start_matches('0');
            let month_ok = (1..=12).contains(&month)
                && (self.lower.contains(MONTHS[month - 1])
                    || self.words.contains(parts[1])
                    || self.words.contains(parts[1].trim_start_matches('0')));
            let day_ok = self.words.contains(day)
                || self.words.contains(parts[2])
                || self
                    .words
                    .iter()
                    .any(|w| w.trim_end_matches(|c: char| c.is_alphabetic()) == day);
            return month_ok && day_ok;
        }
        self.mentions(value)
    }

    /// At least half of the value's significant tokens (and at least one) occur in the message.
    fn mentions(&self, value: &str) -> bool {
        let toks: Vec<String> = value
            .to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|t| t.len() >= 3 || t.chars().all(|c| c.is_ascii_digit()) && !t.is_empty())
            .map(str::to_string)
            .collect();
        if toks.is_empty() {
            return self.lower.contains(&value.to_lowercase());
        }
        let hits = toks
            .iter()
            .filter(|t| {
                self.words.contains(*t) || (t.len() >= 5 && self.lower.contains(t.as_str()))
            })
            .count();
        hits >= 1 && hits * 2 >= toks.len()
    }
}

const MODE_WORDS: &[(&str, &[&str])] = &[
    (
        "sea",
        &[
            "sea",
            "ocean",
            "vessel",
            "fcl",
            "lcl",
            "container",
            "containers",
            "shipping",
            "port",
            "bl",
            "teu",
            "20gp",
            "40gp",
            "40hc",
            "20ft",
            "40ft",
        ],
    ),
    (
        "air",
        &["air", "airfreight", "awb", "flight", "airport", "airline"],
    ),
    (
        "road",
        &[
            "road", "truck", "trucking", "ftl", "ltl", "lorry", "trailer",
        ],
    ),
    ("multimodal", &["multimodal", "intermodal", "rail"]),
];

const COUNTRY_NAMES: &[(&str, &[&str])] = &[
    ("IN", &["india"]),
    ("US", &["usa", "united states", "america"]),
    ("GB", &["uk", "united kingdom", "england"]),
    ("AE", &["uae", "emirates"]),
    ("SG", &["singapore"]),
    ("CN", &["china"]),
    ("DE", &["germany"]),
    ("NL", &["netherlands", "holland"]),
    ("FR", &["france"]),
    ("BE", &["belgium"]),
    ("IT", &["italy"]),
    ("ES", &["spain"]),
    ("SA", &["saudi"]),
    ("LK", &["sri lanka"]),
    ("BD", &["bangladesh"]),
    ("VN", &["vietnam"]),
    ("TH", &["thailand"]),
    ("MY", &["malaysia"]),
    ("JP", &["japan"]),
    ("AU", &["australia"]),
    ("HK", &["hong kong"]),
    ("TW", &["taiwan"]),
    ("KR", &["korea"]),
    ("CA", &["canada"]),
    ("ZA", &["south africa"]),
];

fn keep_str(
    field: &str,
    v: &mut Option<String>,
    ok: impl Fn(&str) -> bool,
    dropped: &mut Vec<String>,
) {
    if let Some(s) = v.as_deref() {
        if s.trim().is_empty() {
            *v = None;
        } else if !ok(s) {
            *v = None;
            dropped.push(field.to_string());
        }
    }
}

fn keep_num<T: Copy + Into<f64>>(
    field: &str,
    v: &mut Option<T>,
    ok: impl Fn(f64) -> bool,
    dropped: &mut Vec<String>,
) {
    if let Some(n) = *v {
        if !ok(n.into()) {
            *v = None;
            dropped.push(field.to_string());
        }
    }
}

/// Remove values not evidenced by `text`. Returns the names of removed fields (camelCase).
pub fn ground(x: &mut ExtractedEnquiry, text: &str) -> Vec<String> {
    let src = Source::new(text);
    let mut d = Vec::new();

    for (name, field) in [
        ("companyName", &mut x.company_name),
        ("contactName", &mut x.contact_name),
        ("origin", &mut x.origin),
        ("destination", &mut x.destination),
        ("pol", &mut x.pol),
        ("pod", &mut x.pod),
        ("commodity", &mut x.commodity),
        ("dimensions", &mut x.dimensions),
        ("specialInstructions", &mut x.special_instructions),
    ] {
        keep_str(name, field, |s| src.mentions(s), &mut d);
    }
    for (name, field) in [
        ("cargoReadyDate", &mut x.cargo_ready_date),
        ("shipmentDate", &mut x.shipment_date),
        ("quotationDeadline", &mut x.quotation_deadline),
    ] {
        keep_str(name, field, |s| src.mentions_date(s), &mut d);
    }
    keep_str(
        "contactEmail",
        &mut x.contact_email,
        |s| src.lower.contains(&s.to_lowercase()),
        &mut d,
    );
    keep_str(
        "contactPhone",
        &mut x.contact_phone,
        |s| {
            let digits: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
            digits.len() >= 7 && src.digits.contains(&digits[digits.len() - 7..])
        },
        &mut d,
    );
    keep_str(
        "direction",
        &mut x.direction,
        |s| src.lower.contains(&s.trim().to_lowercase()),
        &mut d,
    );
    keep_str(
        "loadType",
        &mut x.load_type,
        |s| {
            let k = s.trim().to_lowercase().replace(['-', ' '], "");
            src.lower.replace(['-', ' '], "").contains(&k)
        },
        &mut d,
    );
    keep_str(
        "containerType",
        &mut x.container_type,
        |s| {
            let size: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
            !size.is_empty() && src.lower.contains(&size)
        },
        &mut d,
    );
    // A grounded container type ("40' HC") or a sea-only Incoterm implies ocean freight.
    let implies_sea =
        x.container_type.is_some() || ["fob", "fas", "cfr", "cif"].iter().any(|w| src.has_word(w));
    keep_str(
        "transportMode",
        &mut x.transport_mode,
        |s| {
            MODE_WORDS
                .iter()
                .find(|(m, _)| m.eq_ignore_ascii_case(s.trim()))
                .is_some_and(|(m, words)| {
                    (*m == "sea" && implies_sea)
                        || words
                            .iter()
                            .any(|w| src.has_word(w) || src.lower.contains(w))
                })
        },
        &mut d,
    );
    keep_str(
        "incoterms",
        &mut x.incoterms,
        |s| src.has_word(s.trim()),
        &mut d,
    );
    keep_str(
        "currency",
        &mut x.currency,
        |s| {
            let c = s.trim().to_lowercase();
            src.has_word(&c)
                || (c == "usd" && (src.lower.contains('$') || src.has_word("dollars")))
                || (c == "inr"
                    && (src.lower.contains('₹') || src.has_word("rs") || src.has_word("rupees")))
                || (c == "eur"
                    && (src.lower.contains('€') || src.has_word("euro") || src.has_word("euros")))
        },
        &mut d,
    );
    for (name, field) in [
        ("originCountry", &mut x.origin_country),
        ("destinationCountry", &mut x.destination_country),
    ] {
        keep_str(
            name,
            field,
            |s| {
                let code = s.trim().to_uppercase();
                text.split(|c: char| !c.is_alphanumeric())
                    .any(|w| w == code)
                    || COUNTRY_NAMES
                        .iter()
                        .find(|(c, _)| *c == code)
                        .is_some_and(|(_, names)| names.iter().any(|n| src.lower.contains(n)))
            },
            &mut d,
        );
    }
    keep_num(
        "grossWeightKg",
        &mut x.gross_weight_kg,
        |n| src.has_number(n) || src.has_number(n / 1000.0),
        &mut d,
    );
    keep_num(
        "volumeCbm",
        &mut x.volume_cbm,
        |n| src.has_number(n),
        &mut d,
    );
    keep_num(
        "targetRate",
        &mut x.target_rate,
        |n| src.has_number(n),
        &mut d,
    );
    keep_num(
        "containerQuantity",
        &mut x.container_quantity,
        |n| src.has_number(n),
        &mut d,
    );
    keep_num("packages", &mut x.packages, |n| src.has_number(n), &mut d);

    let before = x.required_services.len();
    x.required_services.retain(|s| src.mentions(s));
    if x.required_services.len() != before {
        d.push("requiredServices".into());
    }
    if let Some(s) = x.summary.as_mut() {
        *s = s.chars().take(120).collect();
    }
    d
}

#[cfg(test)]
mod tests {
    use super::*;

    fn x() -> ExtractedEnquiry {
        ExtractedEnquiry {
            origin: Some("Chennai".into()),
            destination: Some("Hamburg".into()),
            pol: Some("Nhava Sheva".into()), // not in text → dropped
            transport_mode: Some("sea".into()),
            container_type: Some("40HC".into()),
            container_quantity: Some(2),
            commodity: Some("cotton yarn".into()),
            gross_weight_kg: Some(18000.0), // "18 MT" in text → kept
            incoterms: Some("CIF".into()),  // text says FOB → dropped
            currency: Some("USD".into()),   // "$" in text → kept
            origin_country: Some("IN".into()), // "India" in text → kept
            destination_country: Some("DE".into()), // not stated → dropped
            cargo_ready_date: Some("2026-11-25".into()), // "25 Nov" → kept (25)
            target_rate: Some(1500.0),      // not in text → dropped
            ..Default::default()
        }
    }

    #[test]
    fn drops_values_without_evidence() {
        let text = "Please quote 2 x 40' HC cotton yarn from Chennai, India to Hamburg. 18 MT, FOB, ready 25 Nov, budget $1,200.";
        let mut e = x();
        let dropped = ground(&mut e, text);
        assert_eq!(e.origin.as_deref(), Some("Chennai"));
        assert_eq!(e.gross_weight_kg, Some(18000.0));
        assert_eq!(e.currency.as_deref(), Some("USD"));
        assert_eq!(e.origin_country.as_deref(), Some("IN"));
        assert_eq!(e.cargo_ready_date.as_deref(), Some("2026-11-25"));
        assert!(
            e.pol.is_none()
                && e.incoterms.is_none()
                && e.destination_country.is_none()
                && e.target_rate.is_none()
        );
        for f in ["pol", "incoterms", "destinationCountry", "targetRate"] {
            assert!(dropped.contains(&f.to_string()), "{f} should be reported");
        }
        assert_eq!(e.container_type.as_deref(), Some("40HC"));
        assert_eq!(e.transport_mode.as_deref(), Some("sea"));
    }

    #[test]
    fn number_parsing_handles_thousands_separators() {
        let s = Source::new("budget 1,200 usd and 2.5 cbm");
        assert!(s.has_number(1200.0));
        assert!(s.has_number(2.5));
    }
}
