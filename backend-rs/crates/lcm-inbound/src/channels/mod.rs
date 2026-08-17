//! Channel-specific payload parsers (Brevo email, Exotel WhatsApp/SMS).

mod email;
mod sms;
mod whatsapp;

pub use email::parse_email_payload;
pub use sms::parse_sms_payload;
pub use whatsapp::parse_whatsapp_payload;

use serde_json::Value;

pub(crate) fn json_str(v: &Value, keys: &[&str]) -> Option<String> {
    for k in keys {
        if let Some(s) = v.get(*k).and_then(|x| {
            if x.is_string() {
                x.as_str().map(|s| s.to_string())
            } else if x.is_number() {
                Some(x.to_string())
            } else {
                None
            }
        }) {
            let t = s.trim();
            if !t.is_empty() {
                return Some(t.to_string());
            }
        }
        // Nested From.Address style
        if let Some((a, b)) = k.split_once('.') {
            if let Some(s) = v
                .get(a)
                .and_then(|o| o.get(b))
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                return Some(s.to_string());
            }
        }
    }
    None
}

pub(crate) fn first_item(payload: &Value) -> &Value {
    if let Some(arr) = payload.get("items").and_then(|v| v.as_array()) {
        if let Some(first) = arr.first() {
            return first;
        }
    }
    if let Some(arr) = payload.as_array() {
        if let Some(first) = arr.first() {
            return first;
        }
    }
    payload
}

/// Parse `application/x-www-form-urlencoded` body into a JSON object.
pub fn form_body_to_json(body: &str) -> Value {
    let mut map = serde_json::Map::new();
    for pair in body.split('&') {
        if pair.is_empty() {
            continue;
        }
        let mut it = pair.splitn(2, '=');
        let k = it.next().unwrap_or("");
        let v = it.next().unwrap_or("");
        let key = urlencoding::decode(k)
            .unwrap_or_else(|_| k.into())
            .into_owned();
        let val = urlencoding::decode(v)
            .unwrap_or_else(|_| v.into())
            .into_owned();
        // Concatenate duplicate keys (Exotel multi-segment SMS sometimes repeats Body).
        if let Some(existing) = map.get_mut(&key) {
            if let Some(s) = existing.as_str() {
                *existing = Value::String(format!("{s}{val}"));
            }
        } else {
            map.insert(key, Value::String(val));
        }
    }
    Value::Object(map)
}

/// Normalize phone to include a leading + when digits-only with country code length.
pub fn normalize_phone(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    // Strip whatsapp: / tel: prefixes
    let s = trimmed
        .trim_start_matches("whatsapp:")
        .trim_start_matches("tel:")
        .trim();
    let digits: String = s
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '+')
        .collect();
    if digits.starts_with('+') {
        return digits;
    }
    if digits.len() >= 10 {
        return format!("+{digits}");
    }
    digits
}
