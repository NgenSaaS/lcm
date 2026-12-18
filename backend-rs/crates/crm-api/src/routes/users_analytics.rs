use crate::routes::staff::{require_staff, user_out};
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde::Deserialize;
use serde_json::{json, Value};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/users", get(list_users).post(create_user))
        .route(
            "/api/users/{id}",
            get(get_user).put(update_user).delete(delete_user),
        )
        .route("/api/analytics/dashboard", get(dashboard))
        .route("/api/analytics/my-day", get(my_day))
}

fn require_admin_like(user: &lcm_auth::UserRow) -> Result<(), (StatusCode, Json<Value>)> {
    let ok =
        user.role == "admin" || user.role == "boss" || user.is_super_user || user.is_platform_admin;
    if ok {
        Ok(())
    } else {
        Err((StatusCode::FORBIDDEN, Json(json!({"detail": "Admin only"}))))
    }
}

/// Staff roles that can be created or assigned through the users API.
pub const STAFF_ROLES: &[&str] = &["sales", "pricing", "boss", "admin"];

fn bad(detail: impl Into<String>) -> (StatusCode, Json<Value>) {
    (
        StatusCode::BAD_REQUEST,
        Json(json!({"detail": detail.into()})),
    )
}

fn forbidden(detail: &str) -> (StatusCode, Json<Value>) {
    (StatusCode::FORBIDDEN, Json(json!({"detail": detail})))
}

fn can_manage_admins(actor: &lcm_auth::UserRow) -> bool {
    actor.role == "admin" || actor.is_super_user || actor.is_platform_admin
}

/// Who may create/change which staff account. `current_role` is None when creating.
/// - role must be one of [`STAFF_ROLES`];
/// - only admins / super admins may create admins or change an existing admin;
/// - only a super admin (or platform admin) may grant or remove super-admin;
/// - nobody can take admin or super-admin away from themselves (prevents lock-out).
pub fn check_staff_write(
    actor: &lcm_auth::UserRow,
    target_id: Option<&str>,
    current_role: Option<&str>,
    new_role: Option<&str>,
    super_requested: Option<bool>,
) -> Result<(), (StatusCode, Json<Value>)> {
    if let Some(r) = new_role {
        if !STAFF_ROLES.contains(&r) {
            return Err(bad("Role must be one of: sales, pricing, boss, admin"));
        }
    }
    let touches_admin = new_role == Some("admin") || current_role == Some("admin");
    if touches_admin && !can_manage_admins(actor) {
        return Err(forbidden(
            "Only an admin can create or change admin accounts",
        ));
    }
    if super_requested.is_some() && !(actor.is_super_user || actor.is_platform_admin) {
        // Ignore an unchanged `false` sent by forms; refuse any attempt to grant.
        if super_requested == Some(true) {
            return Err(forbidden("Only a super admin can grant super-admin access"));
        }
    }
    if target_id == Some(actor.id.as_str()) {
        if new_role.is_some_and(|r| r != actor.role && actor.role == "admin") {
            return Err(bad("You cannot change your own role"));
        }
        if super_requested == Some(false) && actor.is_super_user {
            return Err(bad("You cannot remove your own super-admin access"));
        }
    }
    Ok(())
}

/// Super admins are protected: only another super admin (or a platform admin) may change or
/// delete one, and a workspace always keeps at least one super admin. `removes_super` is true when
/// the change would take super-admin away (demotion, flag cleared, or deletion).
async fn guard_super_admin_target(
    db: &sqlx::PgPool,
    actor: &lcm_auth::UserRow,
    target_id: &str,
    removes_super: bool,
) -> Result<(), (StatusCode, Json<Value>)> {
    let target_super: bool = sqlx::query_scalar(
        "SELECT COALESCE(is_super_user, false) FROM users WHERE id = $1 AND tenant_id = $2",
    )
    .bind(target_id)
    .bind(&actor.tenant_id)
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .unwrap_or(false);
    if !target_super {
        return Ok(());
    }
    if !(actor.is_super_user || actor.is_platform_admin) {
        return Err(forbidden(
            "Only a super admin can change or remove a super admin",
        ));
    }
    if removes_super {
        let others: i64 = sqlx::query_scalar(
            r#"SELECT COUNT(*) FROM users
               WHERE tenant_id = $1 AND id <> $2 AND role = 'admin' AND COALESCE(is_super_user, false)"#,
        )
        .bind(&actor.tenant_id)
        .bind(target_id)
        .fetch_one(db)
        .await
        .unwrap_or(0);
        if others == 0 {
            return Err(bad(
                "A workspace must keep at least one super admin. Make another admin a super admin first.",
            ));
        }
    }
    Ok(())
}

/// A new password (when one is given) must meet the platform password policy.
pub fn check_new_password(pw: Option<&str>) -> Result<Option<String>, (StatusCode, Json<Value>)> {
    let Some(pw) = pw.filter(|p| !p.is_empty()) else {
        return Ok(None);
    };
    if pw.trim().is_empty() {
        return Err(bad("Password cannot be blank"));
    }
    lcm_auth::password_policy_ok(pw).map_err(|e| bad(e.join(". ")))?;
    lcm_auth::hash_password(pw).map(Some).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": format!("password hash failed: {e}")})),
        )
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserWriteBody {
    pub id: Option<String>,
    pub email: Option<String>,
    pub name: Option<String>,
    pub role: Option<String>,
    pub password: Option<String>,
    pub avatar_url: Option<String>,
    #[allow(dead_code)]
    pub client_id: Option<String>,
    pub is_super_user: Option<bool>,
}

pub async fn list_users(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let rows: Vec<lcm_auth::UserRow> = sqlx::query_as(
        r#"
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user,false) AS is_super_user,
               COALESCE(is_platform_admin,false) AS is_platform_admin,
               client_id, COALESCE(must_change_password,false) AS must_change_password
        FROM users WHERE tenant_id = $1 ORDER BY email LIMIT 200
        "#,
    )
    .bind(&user.tenant_id)
    .fetch_all(&mut *rls)
    .await
    .unwrap_or_default();
    Json(json!({
        "items": rows.iter().map(user_out).collect::<Vec<_>>(),
        "hasMore": false
    }))
    .into_response()
}

pub async fn get_user(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = require_admin_like(&actor) {
        return e.into_response();
    }
    let row: Option<lcm_auth::UserRow> = sqlx::query_as(
        r#"
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user,false) AS is_super_user,
               COALESCE(is_platform_admin,false) AS is_platform_admin,
               client_id, COALESCE(must_change_password,false) AS must_change_password
        FROM users WHERE id = $1 AND tenant_id = $2
        "#,
    )
    .bind(&id)
    .bind(&actor.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    match row {
        Some(u) => Json(user_out(&u)).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response(),
    }
}

pub async fn create_user(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<UserWriteBody>,
) -> impl IntoResponse {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = require_admin_like(&actor) {
        return e.into_response();
    }
    let role = body.role.as_deref().unwrap_or("sales").trim().to_string();
    if role.eq_ignore_ascii_case("client_portal") {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "detail": "Client portal accounts are created automatically when a client is added"
            })),
        )
            .into_response();
    }
    let email = body.email.as_deref().unwrap_or("").trim().to_lowercase();
    let name = body.name.as_deref().unwrap_or("").trim().to_string();
    if email.is_empty() || name.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "email and name are required"})),
        )
            .into_response();
    }
    let role = role.to_lowercase();
    if let Err(e) = check_staff_write(&actor, None, None, Some(&role), body.is_super_user) {
        return e.into_response();
    }
    let hash = match check_new_password(body.password.as_deref()) {
        Ok(Some(h)) => h,
        Ok(None) => return bad("Password is required").into_response(),
        Err(e) => return e.into_response(),
    };
    let id = body
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("u_{}", uuid::Uuid::new_v4().simple()));
    let is_super = body.is_super_user.unwrap_or(false) && role == "admin";
    let role = role.as_str();
    let avatar = body
        .avatar_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let res = sqlx::query(
        r#"INSERT INTO users (
            id, tenant_id, email, name, role, hashed_password, client_id,
            must_change_password, is_super_user, is_platform_admin, avatar_url, created_at
        ) VALUES (
            $1, $2, $3, $4, $5, $6, NULL,
            false, $7, false, $8, NOW()
        )"#,
    )
    .bind(&id)
    .bind(&actor.tenant_id)
    .bind(&email)
    .bind(&name)
    .bind(role)
    .bind(&hash)
    .bind(is_super)
    .bind(avatar)
    .execute(&state.db)
    .await;

    match res {
        Ok(_) => {
            let row: Option<lcm_auth::UserRow> = sqlx::query_as(
                r#"
                SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
                       COALESCE(is_super_user,false) AS is_super_user,
                       COALESCE(is_platform_admin,false) AS is_platform_admin,
                       client_id, COALESCE(must_change_password,false) AS must_change_password
                FROM users WHERE id = $1 AND tenant_id = $2
                "#,
            )
            .bind(&id)
            .bind(&actor.tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
            (
                StatusCode::CREATED,
                Json(row.as_ref().map(user_out).unwrap_or_else(|| {
                    json!({
                        "id": id,
                        "email": email,
                        "name": name,
                        "role": role,
                        "isSuperUser": is_super,
                    })
                })),
            )
                .into_response()
        }
        Err(e) => {
            let msg = e.to_string();
            let code = if msg.contains("duplicate") || msg.contains("unique") {
                StatusCode::CONFLICT
            } else {
                StatusCode::BAD_REQUEST
            };
            (code, Json(json!({"detail": msg}))).into_response()
        }
    }
}

pub async fn update_user(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<UserWriteBody>,
) -> impl IntoResponse {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = require_admin_like(&actor) {
        return e.into_response();
    }

    let existing: Option<(String, String)> =
        sqlx::query_as("SELECT role, email FROM users WHERE id = $1 AND tenant_id = $2")
            .bind(&id)
            .bind(&actor.tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    let Some((cur_role, _)) = existing else {
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
    };

    if cur_role == "client_portal" {
        // Portal: name + optional password only
        let hash = match check_new_password(body.password.as_deref()) {
            Ok(h) => h,
            Err(e) => return e.into_response(),
        };
        let n = sqlx::query(
            r#"UPDATE users SET
                name = COALESCE($3, name),
                avatar_url = COALESCE($4, avatar_url),
                hashed_password = COALESCE($5, hashed_password)
               WHERE id = $1 AND tenant_id = $2"#,
        )
        .bind(&id)
        .bind(&actor.tenant_id)
        .bind(
            body.name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(
            body.avatar_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(&hash)
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
        if n == 0 {
            return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
        }
    } else {
        let role = body
            .role
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if role
            .map(|r| r.eq_ignore_ascii_case("client_portal"))
            .unwrap_or(false)
        {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({
                    "detail": "Client portal accounts are created automatically when a client is added"
                })),
            )
                .into_response();
        }
        let role_lc = role.map(str::to_lowercase);
        let role = role_lc.as_deref();
        if let Err(e) =
            check_staff_write(&actor, Some(&id), Some(&cur_role), role, body.is_super_user)
        {
            return e.into_response();
        }
        if actor.impersonated_by.is_some()
            && (body.password.as_deref().is_some_and(|p| !p.is_empty())
                || body.is_super_user.is_some())
        {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({"detail": "Passwords and super-admin access cannot be changed while impersonating"})),
            )
                .into_response();
        }
        let removes_super = role.is_some_and(|r| r != "admin") || body.is_super_user == Some(false);
        if let Err(e) = guard_super_admin_target(&state.db, &actor, &id, removes_super).await {
            return e.into_response();
        }
        let hash = match check_new_password(body.password.as_deref()) {
            Ok(h) => h,
            Err(e) => return e.into_response(),
        };
        let email = body
            .email
            .as_deref()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());
        let is_super = if role.unwrap_or(&cur_role) == "admin" {
            body.is_super_user
        } else {
            Some(false)
        };
        let n = sqlx::query(
            r#"UPDATE users SET
                email = COALESCE($3, email),
                name = COALESCE($4, name),
                role = COALESCE($5, role),
                hashed_password = COALESCE($6, hashed_password),
                is_super_user = COALESCE($7, is_super_user),
                avatar_url = COALESCE($8, avatar_url)
               WHERE id = $1 AND tenant_id = $2"#,
        )
        .bind(&id)
        .bind(&actor.tenant_id)
        .bind(&email)
        .bind(
            body.name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(role)
        .bind(&hash)
        .bind(is_super)
        .bind(
            body.avatar_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
        if n == 0 {
            return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
        }
    }

    let row: Option<lcm_auth::UserRow> = sqlx::query_as(
        r#"
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user,false) AS is_super_user,
               COALESCE(is_platform_admin,false) AS is_platform_admin,
               client_id, COALESCE(must_change_password,false) AS must_change_password
        FROM users WHERE id = $1 AND tenant_id = $2
        "#,
    )
    .bind(&id)
    .bind(&actor.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    match row {
        Some(u) => Json(user_out(&u)).into_response(),
        None => Json(json!({"id": id, "ok": true})).into_response(),
    }
}

pub async fn delete_user(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = require_admin_like(&actor) {
        return e.into_response();
    }
    if id == actor.id {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Cannot delete yourself"})),
        )
            .into_response();
    }
    if let Err(e) = guard_super_admin_target(&state.db, &actor, &id, true).await {
        return e.into_response();
    }
    let n = sqlx::query("DELETE FROM users WHERE id = $1 AND tenant_id = $2")
        .bind(&id)
        .bind(&actor.tenant_id)
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
    if n == 0 {
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
    }
    StatusCode::NO_CONTENT.into_response()
}

/// Dashboard summary for the signed-in staff member's workspace.
///
/// Same rules as the web app's offline calculations (`src/utils/metrics.js`):
/// - `enquiryByStatus`: counts per status. Admin, sales and boss see every enquiry; a
///   pricing user sees only enquiries assigned to them (enquiry level or any line item),
///   matching `canSeeEnquiry`.
/// - `revenuePaid`: sum of `paid_amount` on invoices whose payment status is `Paid`.
/// - `revenueTrend`: the same, per calendar month of `created_at`, for the last six
///   months including the current one, oldest first, as `{ name: "Nov", revenue }`.
///   Amounts are summed as stored (no currency conversion), as the web app does.
///
/// Revenue fields are omitted for pricing users, who do not see sales KPIs.
/// Everything runs inside the workspace's RLS transaction.
pub async fn dashboard(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let tid = user.tenant_id.clone();
    let mut rls = match crate::routes::staff::tenant_tx(&state, &tid).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let pricing_only = user.role == "pricing";

    let counts: Result<(i64, i64, i64, i64), sqlx::Error> = sqlx::query_as(
        r#"SELECT (SELECT COUNT(*) FROM clients WHERE tenant_id = $1)::bigint,
                  (SELECT COUNT(*) FROM enquiries WHERE tenant_id = $1)::bigint,
                  (SELECT COUNT(*) FROM quotations WHERE tenant_id = $1)::bigint,
                  (SELECT COUNT(*) FROM invoices WHERE tenant_id = $1)::bigint"#,
    )
    .bind(&tid)
    .fetch_one(&mut *rls)
    .await;
    let (clients, enquiries, quotations, invoices) = match counts {
        Ok(c) => c,
        Err(e) => return crate::routes::staff::rls_error(&e).into_response(),
    };

    // Status counts; pricing users only count enquiries assigned to them.
    let status_rows: Result<Vec<(String, i64)>, sqlx::Error> = sqlx::query_as(
        r#"SELECT COALESCE(e.status_code, ''), COUNT(*)::bigint
           FROM enquiries e
           WHERE e.tenant_id = $1
             AND (NOT $2::boolean
                  OR EXISTS (SELECT 1 FROM enquiry_pricing_users p
                             WHERE p.enquiry_id = e.id AND p.user_id = $3)
                  OR EXISTS (SELECT 1 FROM enquiry_line_items li
                             JOIN enquiry_line_item_pricing_users lp ON lp.line_item_id = li.id
                             WHERE li.enquiry_id = e.id AND lp.user_id = $3))
           GROUP BY 1"#,
    )
    .bind(&tid)
    .bind(pricing_only)
    .bind(&user.id)
    .fetch_all(&mut *rls)
    .await;
    let mut by_status = serde_json::Map::new();
    for label in ["New", "In Progress", "Quoted", "Closed"] {
        by_status.insert(label.to_string(), json!(0));
    }
    match status_rows {
        Ok(rows) => {
            for (status, n) in rows {
                if by_status.contains_key(&status) {
                    by_status.insert(status, json!(n));
                }
            }
        }
        Err(e) => return crate::routes::staff::rls_error(&e).into_response(),
    }

    let mut body = json!({
        "counts": {
            "clients": clients,
            "enquiries": enquiries,
            "quotations": quotations,
            "invoices": invoices
        },
        "enquiryByStatus": serde_json::Value::Object(by_status),
        "recent": []
    });

    // This month vs last month, so KPI tiles can say whether things are going up or down
    // (UX-06). Pricing users only get their assigned enquiries, as above.
    let periods: Result<Vec<(String, i64, i64, i64, f64)>, sqlx::Error> = sqlx::query_as(
        r#"SELECT to_char(m.start, 'Mon YYYY'),
                  (SELECT COUNT(*) FROM enquiries e
                    WHERE e.tenant_id = $1
                      AND e.created_at >= m.start AND e.created_at < m.start + interval '1 month'
                      AND (NOT $2::boolean
                           OR EXISTS (SELECT 1 FROM enquiry_pricing_users p
                                      WHERE p.enquiry_id = e.id AND p.user_id = $3)
                           OR EXISTS (SELECT 1 FROM enquiry_line_items li
                                      JOIN enquiry_line_item_pricing_users lp ON lp.line_item_id = li.id
                                      WHERE li.enquiry_id = e.id AND lp.user_id = $3)))::bigint,
                  (SELECT COUNT(*) FROM quotations q
                    WHERE q.tenant_id = $1
                      AND q.created_at >= m.start AND q.created_at < m.start + interval '1 month')::bigint,
                  (SELECT COUNT(*) FROM clients c
                    WHERE c.tenant_id = $1
                      AND c.created_at >= m.start AND c.created_at < m.start + interval '1 month')::bigint,
                  (SELECT COALESCE(SUM(i.paid_amount), 0)::float8 FROM invoices i
                    WHERE i.tenant_id = $1 AND i.payment_status_code = 'Paid'
                      AND i.created_at >= m.start AND i.created_at < m.start + interval '1 month')
           FROM (VALUES (date_trunc('month', now())),
                        (date_trunc('month', now()) - interval '1 month')) AS m(start)
           ORDER BY m.start DESC"#,
    )
    .bind(&tid)
    .bind(pricing_only)
    .bind(&user.id)
    .fetch_all(&mut *rls)
    .await;
    match periods {
        Ok(rows) => {
            let to_json = |r: &(String, i64, i64, i64, f64)| {
                if pricing_only {
                    json!({"label": r.0, "enquiries": r.1})
                } else {
                    json!({"label": r.0, "enquiries": r.1, "quotations": r.2,
                           "newClients": r.3, "revenuePaid": r.4})
                }
            };
            if rows.len() == 2 {
                body["periods"] = json!({
                    "thisMonth": to_json(&rows[0]),
                    "lastMonth": to_json(&rows[1]),
                });
                // UX-14: the team's targets for this month (fields null when not set).
                if !pricing_only {
                    let today = chrono::Utc::now().date_naive();
                    let month = chrono::NaiveDate::from_ymd_opt(
                        chrono::Datelike::year(&today),
                        chrono::Datelike::month(&today),
                        1,
                    )
                    .unwrap_or(today);
                    match crate::routes::targets::team_targets(&mut rls, &tid, month).await {
                        Ok(t) => body["periods"]["thisMonth"]["targets"] = t,
                        Err(e) => return crate::routes::staff::rls_error(&e).into_response(),
                    }
                }
            }
        }
        Err(e) => return crate::routes::staff::rls_error(&e).into_response(),
    }

    if !pricing_only {
        let paid: Result<f64, sqlx::Error> = sqlx::query_scalar(
            r#"SELECT COALESCE(SUM(paid_amount), 0)::float8 FROM invoices
               WHERE tenant_id = $1 AND payment_status_code = 'Paid'"#,
        )
        .bind(&tid)
        .fetch_one(&mut *rls)
        .await;
        let trend: Result<Vec<(String, f64)>, sqlx::Error> = sqlx::query_as(
            r#"SELECT to_char(m.month, 'Mon'),
                      COALESCE(SUM(i.paid_amount), 0)::float8
               FROM generate_series(date_trunc('month', now()) - interval '5 months',
                                    date_trunc('month', now()), interval '1 month') AS m(month)
               LEFT JOIN invoices i
                 ON i.tenant_id = $1
                AND i.payment_status_code = 'Paid'
                AND date_trunc('month', i.created_at) = m.month
               GROUP BY m.month
               ORDER BY m.month"#,
        )
        .bind(&tid)
        .fetch_all(&mut *rls)
        .await;
        match (paid, trend) {
            (Ok(p), Ok(t)) => {
                body["revenuePaid"] = json!(p);
                body["revenueTrend"] = json!(t
                    .into_iter()
                    .map(|(name, revenue)| json!({"name": name, "revenue": revenue}))
                    .collect::<Vec<_>>());
            }
            (Err(e), _) | (_, Err(e)) => {
                return crate::routes::staff::rls_error(&e).into_response()
            }
        }
    }
    if let Err(e) = rls.commit().await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    Json(body).into_response()
}

/// Rows in "My day" lists are capped; the counts are not.
const MY_DAY_LIMIT: i64 = 10;

/// Enquiries a person should act on today (UX-05). Sales people see enquiries assigned to
/// them or not yet assigned; managers see the whole team. Read-only; nothing is changed.
pub async fn my_day(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if user.role == "pricing" {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "My day is for sales and management roles"})),
        )
            .into_response();
    }
    let team =
        user.role == "admin" || user.role == "boss" || user.is_super_user || user.is_platform_admin;
    let tid = user.tenant_id.clone();
    let mut rls = match crate::routes::staff::tenant_tx(&state, &tid).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };

    // Shared filter: $1 tenant, $2 team flag, $3 user id.
    const MINE: &str =
        "($2::boolean OR e.assigned_sales_user_id = $3 OR e.assigned_sales_user_id IS NULL)";
    // follow_up_date and enquiry_valid_until are free text; only ISO dates are considered.
    const ISO: &str = r"'^\d{4}-\d{2}-\d{2}'";

    type EnqRow = (
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        i64,
        i64,
    );
    async fn enquiry_list(
        tx: &mut sqlx::PgConnection,
        cond: &str,
        due: &str,
        order: &str,
        tid: &str,
        team: bool,
        uid: &str,
    ) -> Result<(Vec<Value>, i64), sqlx::Error> {
        let sql = format!(
            r#"SELECT e.id, e.enquiry_id,
                      COALESCE(NULLIF(c.company_name, ''), NULLIF(c.client_name, ''), e.customer_company_name),
                      e.status_code, e.origin_city, e.dest_city,
                      {due},
                      GREATEST(0, (current_date - e.created_at::date))::bigint,
                      COUNT(*) OVER ()::bigint
               FROM enquiries e
               LEFT JOIN clients c ON c.id = e.client_id
               WHERE e.tenant_id = $1 AND {MINE} AND ({cond})
               ORDER BY {order}
               LIMIT {MY_DAY_LIMIT}"#
        );
        let rows: Vec<EnqRow> = sqlx::query_as(&sql)
            .bind(tid)
            .bind(team)
            .bind(uid)
            .fetch_all(&mut *tx)
            .await?;
        let total = rows.first().map(|r| r.8).unwrap_or(0);
        let items = rows
            .into_iter()
            .map(|r| {
                json!({"id": r.0, "enquiryId": r.1, "clientName": r.2, "status": r.3,
                       "originCity": r.4, "destCity": r.5, "dueDate": r.6, "ageDays": r.7})
            })
            .collect();
        Ok((items, total))
    }

    let follow_ups = enquiry_list(
        &mut rls,
        &format!(
            "COALESCE(e.status_code, '') <> 'Closed' AND e.follow_up_date ~ {ISO} \
             AND left(e.follow_up_date, 10)::date <= current_date"
        ),
        "left(e.follow_up_date, 10)",
        "left(e.follow_up_date, 10) ASC, e.created_at ASC",
        &tid,
        team,
        &user.id,
    )
    .await;
    let new_enquiries = enquiry_list(
        &mut rls,
        "e.status_code = 'New'",
        "NULL::text",
        "e.created_at ASC",
        &tid,
        team,
        &user.id,
    )
    .await;
    let expiring = enquiry_list(
        &mut rls,
        &format!(
            "COALESCE(e.status_code, '') <> 'Closed' AND e.enquiry_valid_until ~ {ISO} \
             AND left(e.enquiry_valid_until, 10)::date BETWEEN current_date AND current_date + 7"
        ),
        "left(e.enquiry_valid_until, 10)",
        "left(e.enquiry_valid_until, 10) ASC",
        &tid,
        team,
        &user.id,
    )
    .await;

    type QuoteRow = (
        String,
        Option<String>,
        Option<String>,
        Option<f64>,
        i64,
        i64,
    );
    let quotes: Result<Vec<QuoteRow>, sqlx::Error> = sqlx::query_as(&format!(
        r#"SELECT q.id, q.quote_id,
                  COALESCE(NULLIF(c.company_name, ''), NULLIF(c.client_name, ''), e.customer_company_name),
                  q.final_amount::float8,
                  (current_date - q.updated_at::date)::bigint,
                  COUNT(*) OVER ()::bigint
           FROM quotations q
           LEFT JOIN enquiries e ON e.id = q.enquiry_id
           LEFT JOIN clients c ON c.id = q.client_id
           WHERE q.tenant_id = $1 AND q.status_code = 'Sent' AND q.client_responded_at IS NULL
             AND q.updated_at < now() - interval '3 days'
             AND ($2::boolean OR e.id IS NULL OR e.assigned_sales_user_id = $3 OR e.assigned_sales_user_id IS NULL)
           ORDER BY q.updated_at ASC
           LIMIT {MY_DAY_LIMIT}"#
    ))
    .bind(&tid)
    .bind(team)
    .bind(&user.id)
    .fetch_all(&mut *rls)
    .await;

    let (follow_ups, new_enquiries, expiring, quotes) =
        match (follow_ups, new_enquiries, expiring, quotes) {
            (Ok(a), Ok(b), Ok(c), Ok(d)) => (a, b, c, d),
            (Err(e), ..) | (_, Err(e), ..) | (_, _, Err(e), _) | (.., Err(e)) => {
                return crate::routes::staff::rls_error(&e).into_response()
            }
        };
    if let Err(e) = rls.commit().await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    let quotes_total = quotes.first().map(|r| r.5).unwrap_or(0);
    let quote_items: Vec<Value> = quotes
        .into_iter()
        .map(|r| json!({"id": r.0, "quoteId": r.1, "clientName": r.2, "finalAmount": r.3, "daysWaiting": r.4}))
        .collect();
    Json(json!({
        "scope": if team { "team" } else { "mine" },
        "followUpsDue": {"count": follow_ups.1, "items": follow_ups.0},
        "newEnquiries": {"count": new_enquiries.1, "items": new_enquiries.0},
        "quotesAwaitingReply": {"count": quotes_total, "items": quote_items},
        "enquiriesExpiring": {"count": expiring.1, "items": expiring.0},
    }))
    .into_response()
}

#[cfg(test)]
mod staff_rule_tests {
    use super::*;

    fn u(id: &str, role: &str, sup: bool) -> lcm_auth::UserRow {
        lcm_auth::UserRow {
            id: id.into(),
            tenant_id: "t".into(),
            email: format!("{id}@x.test"),
            name: None,
            role: role.into(),
            hashed_password: None,
            is_super_user: sup,
            is_platform_admin: false,
            client_id: None,
            must_change_password: false,
            impersonated_by: None,
            impersonation_id: None,
        }
    }

    #[test]
    fn roles_are_validated() {
        let admin = u("a", "admin", false);
        assert!(check_staff_write(&admin, None, None, Some("sales"), None).is_ok());
        assert!(check_staff_write(&admin, None, None, Some("owner"), None).is_err());
        assert!(check_staff_write(&admin, None, None, Some("client_portal"), None).is_err());
    }

    #[test]
    fn boss_cannot_manage_admins_or_grant_super() {
        let boss = u("b", "boss", false);
        assert!(check_staff_write(&boss, None, None, Some("admin"), None).is_err());
        assert!(check_staff_write(&boss, Some("x"), Some("admin"), Some("sales"), None).is_err());
        assert!(check_staff_write(&boss, None, None, Some("sales"), None).is_ok());
        let admin = u("a", "admin", false);
        assert!(check_staff_write(&admin, None, None, Some("admin"), Some(true)).is_err());
        assert!(check_staff_write(&admin, None, None, Some("admin"), Some(false)).is_ok());
        let sup = u("s", "admin", true);
        assert!(check_staff_write(&sup, None, None, Some("admin"), Some(true)).is_ok());
    }

    #[test]
    fn no_self_lockout() {
        let sup = u("s", "admin", true);
        assert!(check_staff_write(&sup, Some("s"), Some("admin"), Some("sales"), None).is_err());
        assert!(check_staff_write(&sup, Some("s"), Some("admin"), None, Some(false)).is_err());
        assert!(
            check_staff_write(&sup, Some("s"), Some("admin"), Some("admin"), Some(true)).is_ok()
        );
    }

    #[test]
    fn passwords_follow_policy() {
        assert!(check_new_password(Some("short")).is_err());
        assert!(check_new_password(Some("            ")).is_err());
        assert!(check_new_password(None).unwrap().is_none());
        assert!(check_new_password(Some("")).unwrap().is_none());
        assert!(check_new_password(Some("Strong!Pass#2026"))
            .unwrap()
            .is_some());
    }
}
