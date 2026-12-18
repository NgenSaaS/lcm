//! Server-side document numbers (enquiry, quotation, invoice).
//!
//! Numbers look like `ENQ-000123-11/2026`: prefix, zero-padded sequence, optional date segment,
//! optional suffix, joined by a separator — the format set in Settings → Document numbering, the
//! same one the SPA used when it numbered documents in the browser (`businessCodeGenerator.js`).
//!
//! One `document_numbering` row per workspace and document type holds the format and the last
//! number issued. [`next_code`] increments it inside the caller's transaction, so the row stays
//! locked until that transaction ends: two saves cannot receive the same number, and a rolled-back
//! save does not use one up. A workspace's first number continues after the highest number found in
//! its existing records, and a number that already exists (e.g. typed by hand, or issued by an older
//! browser counter) is skipped.

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use sqlx::{Postgres, Transaction};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocKind {
    Enquiry,
    Quotation,
    Invoice,
}

impl DocKind {
    pub const ALL: [DocKind; 3] = [DocKind::Enquiry, DocKind::Quotation, DocKind::Invoice];

    pub fn key(self) -> &'static str {
        match self {
            DocKind::Enquiry => "enquiry",
            DocKind::Quotation => "quotation",
            DocKind::Invoice => "invoice",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|k| k.key() == s)
    }

    /// Table and column holding the human-facing number (fixed identifiers, never user input).
    fn column(self) -> (&'static str, &'static str) {
        match self {
            DocKind::Enquiry => ("enquiries", "enquiry_id"),
            DocKind::Quotation => ("quotations", "quote_id"),
            DocKind::Invoice => ("invoices", "invoice_id"),
        }
    }

    fn default_prefix(self) -> &'static str {
        match self {
            DocKind::Enquiry => "ENQ",
            DocKind::Quotation => "Q",
            DocKind::Invoice => "INV",
        }
    }
}

pub const DATE_PATTERNS: [&str; 5] = ["MM/YYYY", "DD/YYYY", "DD/MM/YYYY", "YYYY-MM", "YYYY"];
pub const DEFAULT_TIME_ZONE: &str = "Asia/Kolkata";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Convention {
    pub prefix: String,
    pub suffix: String,
    pub digits: i16,
    pub append_date: bool,
    pub date_pattern: String,
    pub separator: String,
    pub time_zone: String,
}

impl Convention {
    pub fn default_for(kind: DocKind) -> Self {
        Self {
            prefix: kind.default_prefix().into(),
            suffix: String::new(),
            digits: 6,
            append_date: true,
            date_pattern: "MM/YYYY".into(),
            separator: "-".into(),
            time_zone: DEFAULT_TIME_ZONE.into(),
        }
    }

    /// Shape checks (the time zone is checked against Postgres by the settings endpoint).
    pub fn validate(&self) -> std::result::Result<(), String> {
        let clean = |s: &str| !s.chars().any(|c| c.is_control());
        if self.prefix.chars().count() > 24 || self.suffix.chars().count() > 24 {
            return Err("Prefix and suffix can be up to 24 characters.".into());
        }
        if !clean(&self.prefix) || !clean(&self.suffix) || !clean(&self.separator) {
            return Err("Prefix, suffix and separator cannot contain control characters.".into());
        }
        if !(1..=12).contains(&self.digits) {
            return Err("Digits must be between 1 and 12.".into());
        }
        if !DATE_PATTERNS.contains(&self.date_pattern.as_str()) {
            return Err("Unknown date pattern.".into());
        }
        if self.separator.chars().count() > 3 {
            return Err("Separator can be up to 3 characters.".into());
        }
        if self.time_zone.trim().is_empty() || self.time_zone.len() > 64 {
            return Err("Choose a time zone.".into());
        }
        Ok(())
    }
}

/// Calendar parts of "today" in the convention's time zone.
#[derive(Debug, Clone, Copy)]
pub struct Day {
    pub dd: u32,
    pub mm: u32,
    pub yyyy: i32,
}

fn date_segment(day: Day, pattern: &str) -> String {
    let (dd, mm, y) = (format!("{:02}", day.dd), format!("{:02}", day.mm), day.yyyy);
    match pattern {
        "DD/MM/YYYY" => format!("{dd}/{mm}/{y}"),
        "DD/YYYY" => format!("{dd}/{y}"),
        "YYYY-MM" => format!("{y}-{mm}"),
        "YYYY" => format!("{y}"),
        _ => format!("{mm}/{y}"),
    }
}

/// Same output as `formatBusinessCode` in the SPA.
pub fn format_code(conv: &Convention, sequence: i64, day: Day) -> String {
    let width = conv.digits.clamp(1, 12) as usize;
    let padded = format!("{:0width$}", sequence.max(1), width = width);
    let sep = if conv.separator.is_empty() {
        "-"
    } else {
        conv.separator.as_str()
    };
    let mut parts: Vec<String> = Vec::with_capacity(4);
    if !conv.prefix.trim().is_empty() {
        parts.push(conv.prefix.trim().to_string());
    }
    parts.push(padded);
    if conv.append_date {
        parts.push(date_segment(day, &conv.date_pattern));
    }
    if !conv.suffix.trim().is_empty() {
        parts.push(conv.suffix.trim().to_string());
    }
    parts.join(sep)
}

/// Highest sequence already used by this workspace's records (first digit run of each number).
pub async fn existing_max(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    kind: DocKind,
) -> Result<i64> {
    let (table, col) = kind.column();
    let sql = format!(
        "SELECT COALESCE(MAX((substring({col} from '[0-9]{{1,15}}'))::bigint), 0)
           FROM {table} WHERE tenant_id = $1 AND {col} ~ '[0-9]'"
    );
    let v: i64 = sqlx::query_scalar(&sql)
        .bind(tenant_id)
        .fetch_one(&mut **tx)
        .await
        .with_context(|| format!("existing {} numbers", kind.key()))?;
    Ok(v)
}

/// Saved settings for one document type, or `None` when the workspace never saved or used any.
/// One `document_numbering` row as selected by `load`.
type ConventionRow = (String, String, i16, bool, String, String, String, i64);

pub async fn load(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    kind: DocKind,
) -> Result<Option<(Convention, i64)>> {
    let row: Option<ConventionRow> = sqlx::query_as(
        "SELECT prefix, suffix, digits, append_date, date_pattern, separator, time_zone, last_value
           FROM document_numbering WHERE tenant_id = $1 AND module = $2",
    )
    .bind(tenant_id)
    .bind(kind.key())
    .fetch_optional(&mut **tx)
    .await
    .context("load document numbering")?;
    Ok(row.map(
        |(prefix, suffix, digits, append_date, date_pattern, separator, time_zone, last)| {
            (
                Convention {
                    prefix,
                    suffix,
                    digits,
                    append_date,
                    date_pattern,
                    separator,
                    time_zone,
                },
                last,
            )
        },
    ))
}

/// Create the row with defaults, continuing after the highest existing number (no-op if present).
async fn ensure_row(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    kind: DocKind,
) -> Result<()> {
    let exists: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM document_numbering WHERE tenant_id = $1 AND module = $2)",
    )
    .bind(tenant_id)
    .bind(kind.key())
    .fetch_one(&mut **tx)
    .await?;
    if exists {
        return Ok(());
    }
    let seed = existing_max(tx, tenant_id, kind).await?;
    let d = Convention::default_for(kind);
    sqlx::query(
        "INSERT INTO document_numbering
            (tenant_id, module, prefix, suffix, digits, append_date, date_pattern, separator, time_zone, last_value)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (tenant_id, module) DO NOTHING",
    )
    .bind(tenant_id)
    .bind(kind.key())
    .bind(&d.prefix)
    .bind(&d.suffix)
    .bind(d.digits)
    .bind(d.append_date)
    .bind(&d.date_pattern)
    .bind(&d.separator)
    .bind(&d.time_zone)
    .bind(seed)
    .execute(&mut **tx)
    .await
    .context("create document numbering")?;
    Ok(())
}

/// Save the format (and optionally the next number) for one document type.
pub async fn save(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    kind: DocKind,
    conv: &Convention,
    next_number: Option<i64>,
    user_id: &str,
) -> Result<()> {
    ensure_row(tx, tenant_id, kind).await?;
    sqlx::query(
        "UPDATE document_numbering
            SET prefix = $3, suffix = $4, digits = $5, append_date = $6, date_pattern = $7,
                separator = $8, time_zone = $9,
                last_value = COALESCE($10, last_value), updated_by = $11, updated_at = NOW()
          WHERE tenant_id = $1 AND module = $2",
    )
    .bind(tenant_id)
    .bind(kind.key())
    .bind(conv.prefix.trim())
    .bind(conv.suffix.trim())
    .bind(conv.digits)
    .bind(conv.append_date)
    .bind(&conv.date_pattern)
    .bind(&conv.separator)
    .bind(&conv.time_zone)
    .bind(next_number.map(|n| (n - 1).max(0)))
    .bind(user_id)
    .execute(&mut **tx)
    .await
    .context("save document numbering")?;
    Ok(())
}

/// Today in a time zone, as Postgres sees it.
pub async fn today_in(tx: &mut Transaction<'_, Postgres>, time_zone: &str) -> Result<Day> {
    let (dd, mm, yyyy): (i32, i32, i32) = sqlx::query_as(
        "SELECT EXTRACT(DAY FROM t)::int, EXTRACT(MONTH FROM t)::int, EXTRACT(YEAR FROM t)::int
           FROM (SELECT NOW() AT TIME ZONE $1 AS t) x",
    )
    .bind(time_zone)
    .fetch_one(&mut **tx)
    .await
    .context("today in time zone")?;
    Ok(Day {
        dd: dd as u32,
        mm: mm as u32,
        yyyy,
    })
}

/// True when Postgres knows the IANA time zone name.
pub async fn is_known_time_zone(tx: &mut Transaction<'_, Postgres>, tz: &str) -> Result<bool> {
    Ok(
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = $1)")
            .bind(tz)
            .fetch_one(&mut **tx)
            .await?,
    )
}

/// Take the next number for a new document. Call inside the transaction that inserts it.
pub async fn next_code(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    kind: DocKind,
) -> Result<String> {
    ensure_row(tx, tenant_id, kind).await?;
    let (table, col) = kind.column();
    let exists_sql =
        format!("SELECT EXISTS (SELECT 1 FROM {table} WHERE tenant_id = $1 AND {col} = $2)");
    for _ in 0..200 {
        let (prefix, suffix, digits, append_date, date_pattern, separator, time_zone, seq): (
            String,
            String,
            i16,
            bool,
            String,
            String,
            String,
            i64,
        ) = sqlx::query_as(
            "UPDATE document_numbering SET last_value = last_value + 1, updated_at = NOW()
              WHERE tenant_id = $1 AND module = $2
          RETURNING prefix, suffix, digits, append_date, date_pattern, separator, time_zone, last_value",
        )
        .bind(tenant_id)
        .bind(kind.key())
        .fetch_one(&mut **tx)
        .await
        .context("take next document number")?;
        let conv = Convention {
            prefix,
            suffix,
            digits,
            append_date,
            date_pattern,
            separator,
            time_zone,
        };
        let day = today_in(tx, &conv.time_zone).await?;
        let code = format_code(&conv, seq, day);
        let taken: bool = sqlx::query_scalar(&exists_sql)
            .bind(tenant_id)
            .bind(&code)
            .fetch_one(&mut **tx)
            .await?;
        if !taken {
            return Ok(code);
        }
    }
    bail!("could not find a free {} number", kind.key())
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: Day = Day {
        dd: 5,
        mm: 12,
        yyyy: 2026,
    };

    #[test]
    fn formats_like_the_spa() {
        let c = Convention::default_for(DocKind::Enquiry);
        assert_eq!(format_code(&c, 123, DAY), "ENQ-000123-12/2026");
        assert_eq!(
            format_code(&Convention::default_for(DocKind::Invoice), 1, DAY),
            "INV-000001-12/2026"
        );
        let mut c2 = c.clone();
        c2.append_date = false;
        c2.suffix = " CHN ".into();
        c2.separator = "/".into();
        c2.digits = 4;
        assert_eq!(format_code(&c2, 7, DAY), "ENQ/0007/CHN");
        c2.prefix = String::new();
        c2.separator = String::new();
        assert_eq!(format_code(&c2, 0, DAY), "0001-CHN");
        for (p, want) in [
            ("DD/MM/YYYY", "05/12/2026"),
            ("DD/YYYY", "05/2026"),
            ("YYYY-MM", "2026-12"),
            ("YYYY", "2026"),
        ] {
            let mut c3 = Convention::default_for(DocKind::Quotation);
            c3.date_pattern = p.into();
            assert_eq!(format_code(&c3, 2, DAY), format!("Q-000002-{want}"));
        }
    }

    #[test]
    fn validates_settings() {
        let mut c = Convention::default_for(DocKind::Enquiry);
        assert!(c.validate().is_ok());
        c.digits = 13;
        assert!(c.validate().is_err());
        c.digits = 6;
        c.date_pattern = "YY".into();
        assert!(c.validate().is_err());
        c.date_pattern = "YYYY".into();
        c.prefix = "A\nB".into();
        assert!(c.validate().is_err());
        assert_eq!(DocKind::parse("invoice"), Some(DocKind::Invoice));
        assert_eq!(DocKind::parse("shipment"), None);
    }
}
