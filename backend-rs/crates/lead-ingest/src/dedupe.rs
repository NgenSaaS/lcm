//! Duplicate detection helpers (shipment fingerprint + follow-up reference matching).

use crate::crm::{EnquiryCandidate, RecentDraft};
use lcm_enquiry::automation::ExtractedEnquiry;
use sha2::{Digest, Sha256};

fn norm(s: &Option<String>) -> String {
    s.as_deref()
        .unwrap_or("")
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}

/// Stable fingerprint of the shipment request (route + what moves).
pub fn shipment_fingerprint(client_id: &str, x: &ExtractedEnquiry) -> Option<String> {
    let pick = |a: String, b: String| if a.is_empty() { b } else { a };
    let origin = pick(norm(&x.origin), norm(&x.pol));
    let dest = pick(norm(&x.destination), norm(&x.pod));
    if origin.is_empty() || dest.is_empty() {
        return None;
    }
    let what = format!(
        "{}|{}|{}|{}",
        norm(&x.transport_mode),
        norm(&x.container_type),
        x.container_quantity.unwrap_or_default(),
        norm(&x.commodity)
    );
    let raw = format!("{client_id}|{origin}|{dest}|{what}");
    Some(hex::encode(&Sha256::digest(raw.as_bytes())[..16]))
}

/// Score how likely a recent draft for the same client is the same request (0..1).
pub fn similarity(a: &ExtractedEnquiry, b: &ExtractedEnquiry) -> f64 {
    let same = |x: &Option<String>, y: &Option<String>| {
        let (x, y) = (norm(x), norm(y));
        !x.is_empty() && x == y
    };
    let route = (same(&a.origin, &b.origin) || same(&a.pol, &b.pol))
        && (same(&a.destination, &b.destination) || same(&a.pod, &b.pod));
    if !route {
        return 0.0;
    }
    let mut score: f64 = 0.6;
    if same(&a.commodity, &b.commodity) {
        score += 0.2;
    }
    if same(&a.container_type, &b.container_type) && a.container_quantity == b.container_quantity {
        score += 0.2;
    } else if same(&a.transport_mode, &b.transport_mode) {
        score += 0.1;
    }
    score.min(1.0)
}

/// Best open draft that looks like the same shipment request (score ≥ 0.8).
pub fn matching_draft<'a>(
    x: &ExtractedEnquiry,
    recent: &'a [RecentDraft],
) -> Option<(&'a RecentDraft, f64)> {
    recent
        .iter()
        .filter(|d| {
            matches!(
                d.status.as_str(),
                "PENDING_REVIEW" | "NEEDS_CLARIFICATION" | "APPROVED" | "AUTO_APPROVED"
            )
        })
        .filter_map(|d| {
            let other: ExtractedEnquiry = d
                .extracted
                .clone()
                .and_then(|v| serde_json::from_value(v).ok())?;
            let s = similarity(x, &other);
            (s >= 0.8).then_some((d, s))
        })
        .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
}

/// Find the enquiry a follow-up refers to: an explicit reference quoted in the message wins;
/// otherwise a single open enquiry whose route matches the extracted route.
pub fn link_followup<'a>(
    text: &str,
    refs: &[String],
    x: &ExtractedEnquiry,
    candidates: &'a [EnquiryCandidate],
) -> Option<&'a EnquiryCandidate> {
    let lower = text.to_lowercase();
    let squash = |s: &str| -> String {
        s.to_lowercase()
            .chars()
            .filter(|c| c.is_alphanumeric())
            .collect()
    };
    let lower_squashed = squash(&lower);
    for c in candidates {
        for key in [c.reference.as_deref(), Some(c.id.as_str())]
            .into_iter()
            .flatten()
        {
            let k = squash(key);
            if k.len() >= 4 && (lower_squashed.contains(&k) || refs.iter().any(|r| squash(r) == k))
            {
                return Some(c);
            }
        }
    }
    let route_known = x.origin.is_some() && x.destination.is_some();
    let matches: Vec<&EnquiryCandidate> = candidates
        .iter()
        .filter(|c| {
            !route_known
                || (norm(&c.origin) == norm(&x.origin)
                    && norm(&c.destination) == norm(&x.destination))
        })
        .collect();
    if matches.len() == 1 && (route_known || candidates.len() == 1) {
        return Some(matches[0]);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn x(o: &str, d: &str, c: &str) -> ExtractedEnquiry {
        ExtractedEnquiry {
            origin: Some(o.into()),
            destination: Some(d.into()),
            commodity: Some(c.into()),
            container_type: Some("40HC".into()),
            container_quantity: Some(2),
            ..Default::default()
        }
    }

    #[test]
    fn similar_requests_match_and_different_routes_do_not() {
        assert!(
            similarity(
                &x("Chennai", "Hamburg", "yarn"),
                &x("chennai", "HAMBURG", "Yarn")
            ) >= 0.99
        );
        assert_eq!(
            similarity(
                &x("Chennai", "Hamburg", "yarn"),
                &x("Chennai", "Antwerp", "yarn")
            ),
            0.0
        );
        let recent = vec![RecentDraft {
            id: "d1".into(),
            status: "PENDING_REVIEW".into(),
            extracted: Some(serde_json::to_value(x("Chennai", "Hamburg", "yarn")).unwrap()),
            conversation_key: None,
        }];
        assert_eq!(
            matching_draft(&x("Chennai", "Hamburg", "yarn"), &recent)
                .unwrap()
                .0
                .id,
            "d1"
        );
        assert!(shipment_fingerprint("c", &x("Chennai", "Hamburg", "yarn")).is_some());
        let _ = json!({});
    }

    #[test]
    fn followup_links_by_reference_then_unique_route() {
        let cands = vec![
            EnquiryCandidate {
                id: "e1".into(),
                reference: Some("ENQ-1042".into()),
                origin: Some("Chennai".into()),
                destination: Some("Hamburg".into()),
                commodity: None,
            },
            EnquiryCandidate {
                id: "e2".into(),
                reference: Some("ENQ-2001".into()),
                origin: Some("Mumbai".into()),
                destination: Some("Dubai".into()),
                commodity: None,
            },
        ];
        let none = ExtractedEnquiry::default();
        assert_eq!(
            link_followup("any update on enq 2001?", &[], &none, &cands)
                .unwrap()
                .id,
            "e2"
        );
        let route = ExtractedEnquiry {
            origin: Some("Chennai".into()),
            destination: Some("Hamburg".into()),
            ..Default::default()
        };
        assert_eq!(
            link_followup("rate too high", &[], &route, &cands)
                .unwrap()
                .id,
            "e1"
        );
        assert!(
            link_followup("rate too high", &[], &none, &cands).is_none(),
            "ambiguous → no link"
        );
    }
}
