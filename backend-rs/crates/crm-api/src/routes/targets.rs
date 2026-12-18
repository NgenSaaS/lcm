//! Monthly targets (UX-14). Managers (admin, boss) set targets per month for the whole team and
//! for each salesperson; everyone sees progress. Metrics match the dashboard tiles: enquiries
//! created, quotations created and paid revenue in the month.
//!
//! A salesperson's figures follow the same chain as the Reports page: enquiries they own
//! (`assigned_sales_user_id`), quotations on those enquiries, and paid invoices on those
//! quotations (`invoices.quote_id_text` = the quotation's id or number).

use axum::{
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use axum_extra::extract::CookieJar;
use chrono::{Datelike, NaiveDate, Utc};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::{routes::staff::require_staff, AppState};

/// (API field, stored metric name)
const METRICS: [(&str, &str); 3] = [
    ("enquiries", "enquiries"),
    ("quotations", "quotations"),
    ("revenuePaid", "revenue_paid"),
];

pub fn router() -> Router<AppState> {
    Router::new().route("/api/targets", get(get_targets).put(put_targets))
}

#[derive(Deserialize)]
pub struct MonthQuery {
    pub month: Option<String>,
}

/// "2026-11" → first day of that month. Defaults to the current month.
fn parse_month(raw: Option<&str>) -> Option<NaiveDate> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        None => {
            let now = Utc::now().date_naive();
            NaiveDate::from_ymd_opt(now.year(), now.month(), 1)
        }
        Some(s) => {
            let (y, m) = s.split_once('-')?;
            let (y, m): (i32, u32) = (y.parse().ok()?, m.get(..2).unwrap_or(m).parse().ok()?);
            if !(2000..=2100).contains(&y) {
                return None;
            }
            NaiveDate::from_ymd_opt(y, m, 1)
        }
    }
}

fn is_manager(role: &str, is_super: bool) -> bool {
    is_super || role == "admin" || role == "boss"
}

fn bad(msg: &str) -> axum::response::Response {
    (StatusCode::BAD_REQUEST, Json(json!({"detail": msg}))).into_response()
}

/// Team actuals ($2 user NULL) or one person's ($2 user id) for the month starting $1.
async fn actuals(
    tx: &mut PgConnection,
    tenant: &str,
    month: NaiveDate,
    user: Option<&str>,
) -> Result<Value, sqlx::Error> {
    let row: (i64, i64, f64) = sqlx::query_as(
        r#"WITH m AS (SELECT $1::date AS s, ($1::date + interval '1 month') AS e)
           SELECT
             (SELECT COUNT(*) FROM enquiries en, m
               WHERE en.tenant_id = $3 AND en.created_at >= m.s AND en.created_at < m.e
                 AND ($2::text IS NULL OR en.assigned_sales_user_id = $2))::bigint,
             (SELECT COUNT(*) FROM quotations q LEFT JOIN enquiries en ON en.id = q.enquiry_id, m
               WHERE q.tenant_id = $3 AND q.created_at >= m.s AND q.created_at < m.e
                 AND ($2::text IS NULL OR en.assigned_sales_user_id = $2))::bigint,
             (SELECT COALESCE(SUM(i.paid_amount), 0)::float8 FROM invoices i, m
               WHERE i.tenant_id = $3 AND i.payment_status_code = 'Paid'
                 AND i.created_at >= m.s AND i.created_at < m.e
                 AND ($2::text IS NULL OR EXISTS (
                       SELECT 1 FROM quotations q JOIN enquiries en ON en.id = q.enquiry_id
                       WHERE q.tenant_id = i.tenant_id
                         AND (q.id = i.quote_id_text OR q.quote_id = i.quote_id_text)
                         AND en.assigned_sales_user_id = $2)))"#,
    )
    .bind(month)
    .bind(user)
    .bind(tenant)
    .fetch_one(&mut *tx)
    .await?;
    Ok(json!({"enquiries": row.0, "quotations": row.1, "revenuePaid": row.2}))
}

/// Stored targets for the month: (user id or None for the team) → {enquiries, quotations, revenuePaid}.
async fn stored(
    tx: &mut PgConnection,
    tenant: &str,
    month: NaiveDate,
) -> Result<Vec<(Option<String>, Value)>, sqlx::Error> {
    let rows: Vec<(Option<String>, String, f64)> = sqlx::query_as(
        "SELECT user_id, metric, target::float8 FROM sales_targets WHERE tenant_id = $1 AND month = $2",
    )
    .bind(tenant)
    .bind(month)
    .fetch_all(&mut *tx)
    .await?;
    let mut out: Vec<(Option<String>, Value)> = Vec::new();
    for (uid, metric, value) in rows {
        let field = METRICS
            .iter()
            .find(|(_, m)| *m == metric)
            .map(|(f, _)| *f)
            .unwrap_or("other");
        let pos = out.iter().position(|(u, _)| *u == uid);
        let entry = match pos {
            Some(i) => &mut out[i].1,
            None => {
                out.push((uid, empty_targets()));
                &mut out.last_mut().unwrap().1
            }
        };
        entry[field] = json!(value);
    }
    Ok(out)
}

fn empty_targets() -> Value {
    json!({"enquiries": null, "quotations": null, "revenuePaid": null})
}

/// Team targets for the month, for the dashboard tiles (`null` fields when not set).
pub async fn team_targets(
    tx: &mut PgConnection,
    tenant: &str,
    month: NaiveDate,
) -> Result<Value, sqlx::Error> {
    Ok(stored(tx, tenant, month)
        .await?
        .into_iter()
        .find(|(u, _)| u.is_none())
        .map(|(_, v)| v)
        .unwrap_or_else(empty_targets))
}

pub async fn get_targets(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<MonthQuery>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let Some(month) = parse_month(q.month.as_deref()) else {
        return bad("month must look like 2026-11");
    };
    let manager = is_manager(&user.role, user.is_super_user);
    let mut tx = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let result: Result<Value, sqlx::Error> = async {
        let targets = stored(&mut tx, &user.tenant_id, month).await?;
        let team_t = targets
            .iter()
            .find(|(u, _)| u.is_none())
            .map(|(_, v)| v.clone())
            .unwrap_or_else(empty_targets);
        let team_a = actuals(&mut tx, &user.tenant_id, month, None).await?;
        // Salespeople, plus anyone who has a target this month.
        let people: Vec<(String, String, String)> = sqlx::query_as(
            r#"SELECT u.id, COALESCE(NULLIF(u.name, ''), u.email), u.role FROM users u
               WHERE u.tenant_id = $1 AND COALESCE(u.client_id, '') = ''
                 AND (u.role = 'sales' OR EXISTS (SELECT 1 FROM sales_targets t
                        WHERE t.tenant_id = $1 AND t.month = $2 AND t.user_id = u.id))
                 AND ($3::boolean OR u.id = $4)
               ORDER BY 2"#,
        )
        .bind(&user.tenant_id)
        .bind(month)
        .bind(manager)
        .bind(&user.id)
        .fetch_all(&mut *tx)
        .await?;
        let mut rows = Vec::new();
        for (uid, name, role) in people {
            let t = targets
                .iter()
                .find(|(u, _)| u.as_deref() == Some(uid.as_str()))
                .map(|(_, v)| v.clone())
                .unwrap_or_else(empty_targets);
            let a = actuals(&mut tx, &user.tenant_id, month, Some(&uid)).await?;
            rows.push(
                json!({"userId": uid, "name": name, "role": role, "targets": t, "actual": a}),
            );
        }
        Ok(json!({
            "month": month.format("%Y-%m").to_string(),
            "label": month.format("%b %Y").to_string(),
            "canEdit": manager,
            "team": {"targets": team_t, "actual": team_a},
            "people": rows,
        }))
    }
    .await;
    match result {
        Ok(v) => {
            let _ = tx.commit().await;
            Json(v).into_response()
        }
        Err(e) => crate::routes::staff::rls_error(&e).into_response(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonTargets {
    pub user_id: String,
    pub targets: Map<String, Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PutTargets {
    pub month: String,
    #[serde(default)]
    pub team: Option<Map<String, Value>>,
    #[serde(default)]
    pub people: Vec<PersonTargets>,
}

/// A target value: a non-negative number, or null / "" to clear it.
fn target_value(v: Option<&Value>) -> Result<Option<f64>, &'static str> {
    match v {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if s.trim().is_empty() => Ok(None),
        Some(Value::Number(n)) => n
            .as_f64()
            .filter(|x| x.is_finite() && *x >= 0.0 && *x < 1e12)
            .map(Some)
            .ok_or("Targets must be zero or more"),
        Some(Value::String(s)) => s
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|x| x.is_finite() && *x >= 0.0 && *x < 1e12)
            .map(Some)
            .ok_or("Targets must be numbers"),
        _ => Err("Targets must be numbers"),
    }
}

async fn save_one(
    tx: &mut PgConnection,
    tenant: &str,
    month: NaiveDate,
    user_id: Option<&str>,
    targets: &Map<String, Value>,
    by: &str,
) -> Result<(), sqlx::Error> {
    for (field, metric) in METRICS {
        if !targets.contains_key(field) {
            continue; // untouched
        }
        // Validated by the caller.
        let value = target_value(targets.get(field)).unwrap_or(None);
        match value {
            None => {
                sqlx::query(
                    "DELETE FROM sales_targets WHERE tenant_id = $1 AND month = $2
                       AND COALESCE(user_id, '') = COALESCE($3, '') AND metric = $4",
                )
                .bind(tenant)
                .bind(month)
                .bind(user_id)
                .bind(metric)
                .execute(&mut *tx)
                .await?;
            }
            Some(v) => {
                sqlx::query(
                    r#"INSERT INTO sales_targets (id, tenant_id, month, user_id, metric, target, updated_by, updated_at)
                       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
                       ON CONFLICT (tenant_id, month, COALESCE(user_id, ''), metric)
                       DO UPDATE SET target = EXCLUDED.target, updated_by = EXCLUDED.updated_by, updated_at = NOW()"#,
                )
                .bind(format!("tgt_{}", Uuid::new_v4().simple()))
                .bind(tenant)
                .bind(month)
                .bind(user_id)
                .bind(metric)
                .bind(v)
                .bind(by)
                .execute(&mut *tx)
                .await?;
            }
        }
    }
    Ok(())
}

pub async fn put_targets(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<PutTargets>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if !is_manager(&user.role, user.is_super_user) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Only managers can set targets"})),
        )
            .into_response();
    }
    let Some(month) = parse_month(Some(&body.month)) else {
        return bad("month must look like 2026-11");
    };
    // Validate everything before writing anything.
    let all = body
        .team
        .iter()
        .chain(body.people.iter().map(|p| &p.targets));
    for t in all {
        for (field, _) in METRICS {
            if let Err(msg) = target_value(t.get(field)) {
                return bad(msg);
            }
        }
    }
    let mut tx = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    for p in &body.people {
        // Only staff of this workspace (RLS also hides other workspaces' users).
        let ok: Option<String> = match sqlx::query_scalar(
            "SELECT id FROM users WHERE id = $1 AND tenant_id = $2 AND COALESCE(client_id, '') = ''",
        )
        .bind(&p.user_id)
        .bind(&user.tenant_id)
        .fetch_optional(&mut *tx)
        .await
        {
            Ok(v) => v,
            Err(e) => return crate::routes::staff::rls_error(&e).into_response(),
        };
        if ok.is_none() {
            return bad("Unknown team member");
        }
    }
    let saved: Result<(), sqlx::Error> = async {
        if let Some(team) = &body.team {
            save_one(&mut tx, &user.tenant_id, month, None, team, &user.id).await?;
        }
        for p in &body.people {
            save_one(
                &mut tx,
                &user.tenant_id,
                month,
                Some(&p.user_id),
                &p.targets,
                &user.id,
            )
            .await?;
        }
        Ok(())
    }
    .await;
    if let Err(e) = saved {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    if let Err(e) = tx.commit().await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    get_targets(
        State(state),
        jar,
        headers,
        Query(MonthQuery {
            month: Some(month.format("%Y-%m").to_string()),
        }),
    )
    .await
    .into_response()
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn months_parse() {
        assert_eq!(
            parse_month(Some("2026-11")),
            NaiveDate::from_ymd_opt(2026, 11, 1)
        );
        assert_eq!(
            parse_month(Some("2026-02-15")),
            NaiveDate::from_ymd_opt(2026, 2, 1)
        );
        assert!(parse_month(Some("2026-13")).is_none());
        assert!(parse_month(Some("nope")).is_none());
        assert!(parse_month(None).is_some());
    }

    #[test]
    fn values_validate() {
        assert_eq!(target_value(Some(&json!(12))), Ok(Some(12.0)));
        assert_eq!(target_value(Some(&json!("2500.5"))), Ok(Some(2500.5)));
        assert_eq!(target_value(Some(&json!(""))), Ok(None));
        assert_eq!(target_value(None), Ok(None));
        assert!(target_value(Some(&json!(-1))).is_err());
        assert!(target_value(Some(&json!("ten"))).is_err());
        assert!(target_value(Some(&json!([1]))).is_err());
    }
}
