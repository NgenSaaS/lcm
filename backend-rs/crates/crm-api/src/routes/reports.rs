//! Management reports bundle — camelCase shape expected by ReportsPage.

use crate::routes::json_util::empty_reports_bundle;
use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Query, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde::Deserialize;
use serde_json::{json, Value};

pub fn router() -> Router<AppState> {
    Router::new().route("/api/analytics/reports", get(analytics_reports))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportsQuery {
    pub preset: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
    pub sales_user_id: Option<String>,
}

#[utoipa::path(get, path = "/api/analytics/reports", tag = "reports", responses((status = 200)))]
pub async fn analytics_reports(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ReportsQuery>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let preset = q.preset.as_deref().unwrap_or("ytd");
    let mut bundle = empty_reports_bundle(preset);

    let tid = &user.tenant_id;
    // Every read runs in one tenant transaction (RLS enforced, ADR-0002) as well as the explicit
    // tenant_id filters.
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    // Fill KPIs from live tables (works without mv_rpt_*).
    let new_clients: i64 = count(
        &mut rls,
        "SELECT COUNT(*)::bigint FROM clients WHERE tenant_id = $1",
        tid,
    )
    .await;
    let enquiries: i64 = count(
        &mut rls,
        "SELECT COUNT(*)::bigint FROM enquiries WHERE tenant_id = $1",
        tid,
    )
    .await;
    let quotations: i64 = count(
        &mut rls,
        "SELECT COUNT(*)::bigint FROM quotations WHERE tenant_id = $1",
        tid,
    )
    .await;
    let invoices: i64 = count(
        &mut rls,
        "SELECT COUNT(*)::bigint FROM invoices WHERE tenant_id = $1",
        tid,
    )
    .await;

    let billed: f64 = scalar_f64(
        &mut rls,
        "SELECT COALESCE(SUM(total_amount),0)::float8 FROM invoices WHERE tenant_id = $1",
        tid,
    )
    .await;
    let collected: f64 = scalar_f64(
        &mut rls,
        "SELECT COALESCE(SUM(paid_amount),0)::float8 FROM invoices WHERE tenant_id = $1 AND payment_status_code = 'Paid'",
        tid,
    )
    .await;
    let outstanding: f64 = scalar_f64(
        &mut rls,
        "SELECT COALESCE(SUM(due_amount),0)::float8 FROM invoices WHERE tenant_id = $1 AND COALESCE(payment_status_code,'') <> 'Paid'",
        tid,
    )
    .await;
    let quoted_value: f64 = scalar_f64(
        &mut rls,
        "SELECT COALESCE(SUM(final_amount),0)::float8 FROM quotations WHERE tenant_id = $1",
        tid,
    )
    .await;
    let pipeline: f64 = scalar_f64(
        &mut rls,
        "SELECT COALESCE(SUM(target_budget),0)::float8 FROM enquiries WHERE tenant_id = $1 AND COALESCE(status_code,'') <> 'Closed'",
        tid,
    )
    .await;
    let quoted_enquiries: i64 = count(
        &mut rls,
        "SELECT COUNT(DISTINCT enquiry_id)::bigint FROM quotations WHERE tenant_id = $1 AND enquiry_id IS NOT NULL",
        tid,
    )
    .await;
    let conversion = if enquiries > 0 {
        ((quoted_enquiries as f64 / enquiries as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    if let Some(kpis) = bundle.get_mut("kpis") {
        *kpis = json!({
            "newClients": new_clients,
            "enquiries": enquiries,
            "quotations": quotations,
            "invoices": invoices,
            "pipelineValue": pipeline,
            "quotedValue": quoted_value,
            "wonQuoteValue": 0,
            "billed": billed,
            "collected": collected,
            "outstanding": outstanding,
            "quotedEnquiries": quoted_enquiries,
            "conversionRate": conversion
        });
    }
    if let Some(funnel) = bundle.get_mut("funnel") {
        *funnel = json!({
            "enquiries": enquiries,
            "enquiriesWithQuote": quoted_enquiries,
            "quotations": quotations,
            "quotationsAccepted": 0,
            "quotationsRejected": 0,
            "invoices": invoices
        });
    }

    let by_status = group_counts(
        &mut rls,
        "SELECT COALESCE(NULLIF(TRIM(status_code), ''), '—') AS name, COUNT(*)::int AS count FROM enquiries WHERE tenant_id = $1 GROUP BY 1 ORDER BY count DESC",
        tid,
    )
    .await;
    let by_service = group_counts(
        &mut rls,
        "SELECT COALESCE(NULLIF(TRIM(service_type_code), ''), '—') AS name, COUNT(*)::int AS count FROM enquiries WHERE tenant_id = $1 GROUP BY 1 ORDER BY count DESC",
        tid,
    )
    .await;
    let quote_status = group_value(
        &mut rls,
        "SELECT COALESCE(NULLIF(TRIM(status_code), ''), '—') AS name, COUNT(*)::int AS count, COALESCE(SUM(final_amount),0)::float8 AS value FROM quotations WHERE tenant_id = $1 GROUP BY 1 ORDER BY count DESC",
        tid,
    )
    .await;
    let inv_pay = group_amount(
        &mut rls,
        "SELECT COALESCE(NULLIF(TRIM(payment_status_code), ''), '—') AS name, COUNT(*)::int AS count, COALESCE(SUM(total_amount),0)::float8 AS amount FROM invoices WHERE tenant_id = $1 GROUP BY 1 ORDER BY count DESC",
        tid,
    )
    .await;

    if let Some(o) = bundle.as_object_mut() {
        o.insert("byStatus".into(), json!(by_status));
        o.insert("byService".into(), json!(by_service));
        o.insert("quoteStatus".into(), json!(quote_status));
        o.insert("quoteOutcomes".into(), json!(quote_status));
        o.insert("invPay".into(), json!(inv_pay));
    }

    let overdue = sqlx::query_as::<_, (i64, f64, i64)>(
        r#"SELECT
            COUNT(*) FILTER (WHERE due_date IS NOT NULL AND due_date::date < CURRENT_DATE)::bigint,
            COALESCE(SUM(due_amount) FILTER (WHERE due_date IS NOT NULL AND due_date::date < CURRENT_DATE), 0)::float8,
            COUNT(*)::bigint
           FROM invoices
           WHERE tenant_id = $1 AND COALESCE(payment_status_code,'') <> 'Paid'"#,
    )
    .bind(tid)
    .fetch_optional(&mut *rls)
    .await
    .ok()
    .flatten()
    .unwrap_or((0, 0.0, 0));
    if let Some(o) = bundle.get_mut("overdue") {
        *o = json!({
            "overdueCount": overdue.0,
            "overdueAmount": overdue.1,
            "openCount": overdue.2
        });
    }

    let _ = q.sales_user_id;
    let _ = q.from;
    let _ = q.to;
    Json(bundle).into_response()
}

async fn count(db: &mut sqlx::PgConnection, sql: &str, tid: &str) -> i64 {
    sqlx::query_scalar::<_, i64>(sql)
        .bind(tid)
        .fetch_one(&mut *db)
        .await
        .unwrap_or(0)
}

async fn scalar_f64(db: &mut sqlx::PgConnection, sql: &str, tid: &str) -> f64 {
    sqlx::query_scalar::<_, f64>(sql)
        .bind(tid)
        .fetch_one(&mut *db)
        .await
        .unwrap_or(0.0)
}

async fn group_counts(db: &mut sqlx::PgConnection, sql: &str, tid: &str) -> Vec<Value> {
    let rows: Vec<(String, i32)> = sqlx::query_as(sql)
        .bind(tid)
        .fetch_all(&mut *db)
        .await
        .unwrap_or_default();
    rows.into_iter()
        .map(|(name, count)| json!({"name": name, "count": count}))
        .collect()
}

async fn group_value(db: &mut sqlx::PgConnection, sql: &str, tid: &str) -> Vec<Value> {
    let rows: Vec<(String, i32, f64)> = sqlx::query_as(sql)
        .bind(tid)
        .fetch_all(&mut *db)
        .await
        .unwrap_or_default();
    rows.into_iter()
        .map(|(name, count, value)| json!({"name": name, "count": count, "value": value}))
        .collect()
}

async fn group_amount(db: &mut sqlx::PgConnection, sql: &str, tid: &str) -> Vec<Value> {
    let rows: Vec<(String, i32, f64)> = sqlx::query_as(sql)
        .bind(tid)
        .fetch_all(&mut *db)
        .await
        .unwrap_or_default();
    rows.into_iter()
        .map(|(name, count, amount)| json!({"name": name, "count": count, "amount": amount}))
        .collect()
}
