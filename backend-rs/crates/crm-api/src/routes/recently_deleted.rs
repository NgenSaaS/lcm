//! Undo after delete. Deleting a client, enquiry, quotation or invoice removes the rows exactly as
//! before; in the same transaction we keep a snapshot of everything the delete removes (the record
//! and the rows that cascade with it) and of the links it clears (`ON DELETE SET NULL`). The record
//! can be put back for [`KEEP_DAYS`] days. Everything runs inside the workspace's row-level-security
//! transaction, so snapshots and restores never see another workspace's rows.

use axum::{
    extract::{Path, State},
    http::{HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use axum_extra::extract::CookieJar;
use serde_json::{json, Value};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::{routes::staff::require_staff, AppState};

/// How long a deleted record can be restored.
pub const KEEP_DAYS: i32 = 30;
/// Response header carrying the id to pass to the restore endpoint.
pub const UNDO_HEADER: &str = "x-undo-id";

/// What a delete removes and unlinks. `$1` is the record id in every filter. Parent tables come
/// before the tables that reference them, which is the order rows are put back in.
struct Spec {
    entity: &'static str,
    table: &'static str,
    /// SQL for a human label, from alias `r` (the root row).
    label: &'static str,
    rows: &'static [(&'static str, &'static str)],
    /// (table, column, filter): rows whose `column` the delete sets to NULL.
    links: &'static [(&'static str, &'static str, &'static str)],
}

static SPECS: &[Spec] = &[
    Spec {
        entity: "enquiry",
        table: "enquiries",
        label: "COALESCE(NULLIF(r.enquiry_id, ''), r.id) || COALESCE(' · ' || NULLIF(r.customer_company_name, ''), '')",
        rows: &[
            ("enquiries", "id = $1"),
            ("enquiry_line_items", "enquiry_id = $1"),
            ("enquiry_cargo_lines", "enquiry_id = $1"),
            ("enquiry_pricing_users", "enquiry_id = $1"),
            ("enquiry_service_tags", "enquiry_id = $1"),
            ("enquiry_activities", "enquiry_id = $1"),
            (
                "enquiry_line_item_pricing_users",
                "line_item_id IN (SELECT id FROM enquiry_line_items WHERE enquiry_id = $1)",
            ),
            (
                "enquiry_pricing_quotes",
                "enquiry_id = $1 OR line_item_id IN (SELECT id FROM enquiry_line_items WHERE enquiry_id = $1)",
            ),
        ],
        links: &[
            ("quotations", "enquiry_id", "enquiry_id = $1"),
            ("customs_jobs", "enquiry_id", "enquiry_id = $1"),
            ("doc_extract_files", "enquiry_id", "enquiry_id = $1"),
            ("enquiry_drafts", "linked_enquiry_id", "linked_enquiry_id = $1"),
            ("external_bookings", "enquiry_id", "enquiry_id = $1"),
            ("rate_quote_cache", "enquiry_id", "enquiry_id = $1"),
        ],
    },
    Spec {
        entity: "client",
        table: "clients",
        label: "COALESCE(NULLIF(r.company_name, ''), NULLIF(r.client_name, ''), r.id)",
        rows: &[
            ("clients", "id = $1"),
            ("client_contact_identifiers", "client_id = $1"),
        ],
        links: &[
            ("customs_jobs", "client_id", "client_id = $1"),
            ("enquiry_drafts", "client_id", "client_id = $1"),
            ("users", "client_id", "client_id = $1"),
            (
                "enquiry_drafts",
                "contact_identifier_id",
                "contact_identifier_id IN (SELECT id FROM client_contact_identifiers WHERE client_id = $1)",
            ),
        ],
    },
    Spec {
        entity: "quotation",
        table: "quotations",
        label: "COALESCE(NULLIF(r.quote_id, ''), r.id)",
        rows: &[
            ("quotations", "id = $1"),
            ("quotation_items", "quotation_id = $1"),
        ],
        links: &[
            ("external_bookings", "quotation_id", "quotation_id = $1"),
            ("rate_quote_cache", "quotation_id", "quotation_id = $1"),
        ],
    },
    Spec {
        entity: "invoice",
        table: "invoices",
        label: "COALESCE(NULLIF(r.invoice_id, ''), r.id)",
        rows: &[
            ("invoices", "id = $1"),
            ("invoice_items", "invoice_id = $1"),
            ("freight_payment_intents", "invoice_id = $1"),
            ("shipments", "invoice_id = $1"),
            (
                "carrier_tracking_subscriptions",
                "shipment_id IN (SELECT id FROM shipments WHERE invoice_id = $1)",
            ),
        ],
        links: &[
            (
                "customs_jobs",
                "shipment_id",
                "shipment_id IN (SELECT id FROM shipments WHERE invoice_id = $1)",
            ),
            (
                "external_bookings",
                "shipment_id",
                "shipment_id IN (SELECT id FROM shipments WHERE invoice_id = $1)",
            ),
        ],
    },
];

fn spec(entity: &str) -> Option<&'static Spec> {
    SPECS.iter().find(|s| s.entity == entity)
}

/// Outcome of [`delete_with_undo`].
pub enum Deleted {
    /// Removed; the value is the id to restore it with.
    Done(String),
    NotFound,
    /// Other records still depend on it (`ON DELETE RESTRICT`).
    InUse,
}

/// Snapshot, then delete, in the caller's tenant transaction. The DELETE statement is the same one
/// the endpoints ran before this feature.
pub async fn delete_with_undo(
    tx: &mut PgConnection,
    entity: &str,
    tenant_id: &str,
    user_id: &str,
    id: &str,
) -> Result<Deleted, sqlx::Error> {
    let s = spec(entity).expect("known entity");
    let label: Option<Option<String>> = sqlx::query_scalar(&format!(
        "SELECT {} FROM {} r WHERE r.id = $1 AND r.tenant_id = $2",
        s.label, s.table
    ))
    .bind(id)
    .bind(tenant_id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(label) = label else {
        return Ok(Deleted::NotFound);
    };

    let mut rows = Vec::new();
    for (table, filter) in s.rows {
        let v: Value = sqlx::query_scalar(&format!(
            "SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM {table} t WHERE {filter}"
        ))
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
        if v.as_array().is_some_and(|a| !a.is_empty()) {
            rows.push(json!({"table": table, "rows": v}));
        }
    }
    let mut links = Vec::new();
    for (table, column, filter) in s.links {
        let v: Value = sqlx::query_scalar(&format!(
            "SELECT COALESCE(jsonb_agg(jsonb_build_array(t.id, t.{column})), '[]'::jsonb) FROM {table} t WHERE {filter}"
        ))
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
        if v.as_array().is_some_and(|a| !a.is_empty()) {
            links.push(json!({"table": table, "column": column, "pairs": v}));
        }
    }

    // Savepoint so a refused delete (still referenced) leaves the transaction usable.
    sqlx::query("SAVEPOINT lcm_delete")
        .execute(&mut *tx)
        .await?;
    let res = sqlx::query(&format!(
        "DELETE FROM {} WHERE id = $1 AND tenant_id = $2",
        s.table
    ))
    .bind(id)
    .bind(tenant_id)
    .execute(&mut *tx)
    .await;
    match res {
        Ok(r) if r.rows_affected() == 0 => return Ok(Deleted::NotFound),
        Ok(_) => {}
        Err(sqlx::Error::Database(db)) if db.code().as_deref() == Some("23503") => {
            sqlx::query("ROLLBACK TO SAVEPOINT lcm_delete")
                .execute(&mut *tx)
                .await?;
            return Ok(Deleted::InUse);
        }
        Err(e) => return Err(e),
    }

    let undo_id = format!("del_{}", Uuid::new_v4().simple());
    sqlx::query(
        "INSERT INTO deleted_records (id, tenant_id, entity_type, entity_id, label, snapshot, deleted_by)
         VALUES ($1, $2, $3, $4, left($5, 255), $6, $7)",
    )
    .bind(&undo_id)
    .bind(tenant_id)
    .bind(s.entity)
    .bind(id)
    .bind(label)
    .bind(json!({"rows": rows, "links": links}))
    .bind(user_id)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "DELETE FROM deleted_records WHERE tenant_id = $1 AND deleted_at < NOW() - make_interval(days => $2)",
    )
    .bind(tenant_id)
    .bind(KEEP_DAYS)
    .execute(&mut *tx)
    .await?;
    Ok(Deleted::Done(undo_id))
}

/// Standard response for the four delete endpoints: 204 as before, plus the undo id header.
pub fn deleted_response(
    result: Result<Deleted, sqlx::Error>,
    not_found: &str,
    in_use: &str,
) -> Response {
    match result {
        Ok(Deleted::Done(undo)) => {
            let mut resp = StatusCode::NO_CONTENT.into_response();
            if let Ok(v) = HeaderValue::from_str(&undo) {
                resp.headers_mut().insert(UNDO_HEADER, v);
            }
            resp
        }
        Ok(Deleted::NotFound) => {
            (StatusCode::NOT_FOUND, Json(json!({"detail": not_found}))).into_response()
        }
        Ok(Deleted::InUse) => {
            (StatusCode::CONFLICT, Json(json!({"detail": in_use}))).into_response()
        }
        Err(e) => crate::routes::staff::rls_error(&e).into_response(),
    }
}

fn allowed_table(name: &str) -> bool {
    SPECS.iter().any(|s| {
        s.rows.iter().any(|(t, _)| *t == name) || s.links.iter().any(|(t, _, _)| *t == name)
    })
}

fn allowed_link(table: &str, column: &str) -> bool {
    SPECS
        .iter()
        .any(|s| s.links.iter().any(|(t, c, _)| *t == table && *c == column))
}

fn is_manager(role: &str, is_super: bool) -> bool {
    is_super || role == "admin" || role == "boss"
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/recently-deleted", get(list))
        .route("/api/recently-deleted/{id}/restore", post(restore))
}

/// Records deleted in the last 30 days and not yet restored. Managers see everyone's; other staff
/// see what they deleted themselves.
pub async fn list(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut tx = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let everyone = is_manager(&user.role, user.is_super_user);
    type Row = (
        String,
        String,
        String,
        Option<String>,
        String,
        Option<String>,
        Option<String>,
    );
    let rows: Result<Vec<Row>, sqlx::Error> = sqlx::query_as(
        r#"SELECT d.id, d.entity_type, d.entity_id, d.label,
                  to_char(d.deleted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                  d.deleted_by, u.name
           FROM deleted_records d
           LEFT JOIN users u ON u.id = d.deleted_by
           WHERE d.tenant_id = $1 AND d.restored_at IS NULL
             AND d.deleted_at >= NOW() - make_interval(days => $2)
             AND ($3::boolean OR d.deleted_by = $4)
           ORDER BY d.deleted_at DESC
           LIMIT 200"#,
    )
    .bind(&user.tenant_id)
    .bind(KEEP_DAYS)
    .bind(everyone)
    .bind(&user.id)
    .fetch_all(&mut *tx)
    .await;
    let rows = match rows {
        Ok(r) => r,
        Err(e) => return crate::routes::staff::rls_error(&e).into_response(),
    };
    let _ = tx.commit().await;
    let items: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            json!({"id": r.0, "entityType": r.1, "entityId": r.2, "label": r.3,
                   "deletedAt": r.4, "deletedBy": r.5, "deletedByName": r.6})
        })
        .collect();
    Json(json!({"items": items, "keepDays": KEEP_DAYS})).into_response()
}

fn conflict(msg: &str) -> Response {
    (StatusCode::CONFLICT, Json(json!({"detail": msg}))).into_response()
}

/// Put a deleted record back, with everything that was removed with it and the links it cleared.
/// Allowed for the person who deleted it, and for managers.
pub async fn restore(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut tx = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    type Rec = (String, String, Option<String>, Value, bool, Option<String>);
    let rec: Option<Rec> = match sqlx::query_as(
        r#"SELECT entity_type, entity_id, deleted_by, snapshot,
                  (restored_at IS NULL AND deleted_at >= NOW() - make_interval(days => $3)),
                  label
           FROM deleted_records WHERE id = $1 AND tenant_id = $2 FOR UPDATE"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(KEEP_DAYS)
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return crate::routes::staff::rls_error(&e).into_response(),
    };
    let Some((entity, entity_id, deleted_by, snapshot, open, _label)) = rec else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Nothing to restore"})),
        )
            .into_response();
    };
    if !is_manager(&user.role, user.is_super_user)
        && deleted_by.as_deref() != Some(user.id.as_str())
    {
        return (
            StatusCode::FORBIDDEN,
            Json(
                json!({"detail": "Only the person who deleted this, or a manager, can restore it"}),
            ),
        )
            .into_response();
    }
    if !open {
        return conflict(
            "This can no longer be restored (already restored, or deleted more than 30 days ago)",
        );
    }

    let empty = Vec::new();
    for group in snapshot["rows"].as_array().unwrap_or(&empty) {
        let table = group["table"].as_str().unwrap_or_default();
        if !allowed_table(table) {
            return conflict("This snapshot cannot be restored");
        }
        let res = sqlx::query(&format!(
            "INSERT INTO {table} SELECT * FROM jsonb_populate_recordset(NULL::{table}, $1)"
        ))
        .bind(&group["rows"])
        .execute(&mut *tx)
        .await;
        if let Err(e) = res {
            return match &e {
                sqlx::Error::Database(db) if db.code().as_deref() == Some("23505") => conflict(
                    "A record with the same number was created after this one was deleted, so it can't be put back.",
                ),
                sqlx::Error::Database(db) if db.code().as_deref() == Some("23503") => conflict(
                    "Something this record belongs to has been deleted too. Restore that first (for example the client).",
                ),
                _ => crate::routes::staff::rls_error(&e).into_response(),
            };
        }
    }
    for link in snapshot["links"].as_array().unwrap_or(&empty) {
        let table = link["table"].as_str().unwrap_or_default();
        let column = link["column"].as_str().unwrap_or_default();
        if !allowed_link(table, column) {
            return conflict("This snapshot cannot be restored");
        }
        for pair in link["pairs"].as_array().unwrap_or(&empty) {
            let (Some(row_id), Some(value)) = (pair[0].as_str(), pair[1].as_str()) else {
                continue;
            };
            // Only re-link rows that are still unlinked; anything changed since is left alone.
            if let Err(e) = sqlx::query(&format!(
                "UPDATE {table} SET {column} = $2 WHERE id = $1 AND {column} IS NULL"
            ))
            .bind(row_id)
            .bind(value)
            .execute(&mut *tx)
            .await
            {
                return crate::routes::staff::rls_error(&e).into_response();
            }
        }
    }
    if let Err(e) = sqlx::query(
        "UPDATE deleted_records SET restored_at = NOW(), restored_by = $2 WHERE id = $1",
    )
    .bind(&id)
    .bind(&user.id)
    .execute(&mut *tx)
    .await
    {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    if let Err(e) = tx.commit().await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    Json(json!({"ok": true, "entityType": entity, "entityId": entity_id})).into_response()
}
