//! Deterministic template / label-value regex extraction.

use crate::schema::ParsedEnquiryFields;
use once_cell::sync::Lazy;
use regex::Regex;

static RE_LABELED: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"(?im)^\s*(?:customer\s*)?name\s*[:=\-|]\s*(.+)$|^\s*(?:requirement|intent|service|need|enquiry)\s*[:=\-|]\s*(.+)$|^\s*(?:location|destination|port|to|place|city)\s*[:=\-|]\s*(.+)$|^\s*(?:quantity|qty|volume|containers?)\s*[:=\-|]\s*(.+)$|^\s*(?:urgency|priority|timeline)\s*[:=\-|]\s*(.+)$|^\s*(?:email|e-mail)\s*[:=\-|]\s*(.+)$|^\s*(?:phone|mobile|whatsapp)\s*[:=\-|]\s*(.+)$",
    )
    .unwrap()
});

static RE_INLINE: Lazy<Vec<(Regex, &'static str)>> = Lazy::new(|| {
    vec![
        (
            Regex::new(r"(?i)\bname\s*[:=\-]\s*([^\n,;]+)").unwrap(),
            "customer_name",
        ),
        (
            Regex::new(r"(?i)\b(?:requirement|intent|need)\s*[:=\-]\s*([^\n,;]+)").unwrap(),
            "requirement_intent",
        ),
        (
            Regex::new(r"(?i)\b(?:location|destination|port|to)\s*[:=\-]\s*([^\n,;]+)").unwrap(),
            "target_location",
        ),
        (
            Regex::new(r"(?i)\b(?:quantity|qty|volume)\s*[:=\-]\s*([^\n,;]+)").unwrap(),
            "quantity",
        ),
        (
            Regex::new(r"(?i)\b(?:urgency|priority)\s*[:=\-]\s*([^\n,;]+)").unwrap(),
            "urgency",
        ),
    ]
});

pub fn extract_with_regex(text: &str) -> ParsedEnquiryFields {
    let mut fields = ParsedEnquiryFields::empty("regex");
    let mut hits = 0u32;

    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(c) = RE_LABELED.captures(line) {
            if let Some(m) = c.get(1) {
                fields.customer_name = Some(clean(m.as_str()));
                hits += 1;
            } else if let Some(m) = c.get(2) {
                fields.requirement_intent = Some(clean(m.as_str()));
                hits += 1;
            } else if let Some(m) = c.get(3) {
                fields.target_location = Some(clean(m.as_str()));
                hits += 1;
            } else if let Some(m) = c.get(4) {
                fields.quantity = Some(clean(m.as_str()));
                hits += 1;
            } else if let Some(m) = c.get(5) {
                fields.urgency = Some(clean(m.as_str()));
                hits += 1;
            } else if let Some(m) = c.get(6) {
                fields.contact_email = Some(clean(m.as_str()));
                hits += 1;
            } else if let Some(m) = c.get(7) {
                fields.contact_phone = Some(clean(m.as_str()));
                hits += 1;
            }
        }
    }

    // Inline fallbacks for single-line contact forms.
    for (re, key) in RE_INLINE.iter() {
        if let Some(c) = re.captures(text) {
            let val = clean(&c[1]);
            match *key {
                "customer_name" if fields.customer_name.is_none() => {
                    fields.customer_name = Some(val);
                    hits += 1;
                }
                "requirement_intent" if fields.requirement_intent.is_none() => {
                    fields.requirement_intent = Some(val);
                    hits += 1;
                }
                "target_location" if fields.target_location.is_none() => {
                    fields.target_location = Some(val);
                    hits += 1;
                }
                "quantity" if fields.quantity.is_none() => {
                    fields.quantity = Some(val);
                    hits += 1;
                }
                "urgency" if fields.urgency.is_none() => {
                    fields.urgency = Some(val);
                    hits += 1;
                }
                _ => {}
            }
        }
    }

    fields.confidence = match hits {
        0 => 0.0,
        1 => 0.35,
        2 => 0.55,
        3 => 0.72,
        4 => 0.85,
        _ => 0.92,
    };
    fields.needs_human_review = fields.confidence < 0.85;
    fields
}

fn clean(s: &str) -> String {
    s.trim()
        .trim_matches(|c: char| c == '"' || c == '\'' || c == '*')
        .trim()
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_labeled_contact_form() {
        let text = "Name: Anita\nRequirement: Import clearance\nLocation: JNPT\nQuantity: 5 CBM\nUrgency: Normal\n";
        let f = extract_with_regex(text);
        assert_eq!(f.customer_name.as_deref(), Some("Anita"));
        assert_eq!(f.requirement_intent.as_deref(), Some("Import clearance"));
        assert_eq!(f.target_location.as_deref(), Some("JNPT"));
        assert_eq!(f.quantity.as_deref(), Some("5 CBM"));
        assert!(f.confidence >= 0.85);
    }
}
