use crate::routes::json_util::flatten_view;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{decode_token, extract_access_token, UserRow};
use lcm_tenant::RequestTenant;
use serde::Deserialize;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/clients", get(list_clients).post(create_client))
        .route(
            "/api/clients/{id}",
            get(get_client).put(update_client).delete(delete_client),
        )
}

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub limit: Option<i64>,
    #[allow(dead_code)]
    pub cursor: Option<String>,
}

async fn require_staff(
    state: &AppState,
    headers: &HeaderMap,
    jar: &CookieJar,
) -> Result<UserRow, (StatusCode, Json<serde_json::Value>)> {
    let token = extract_access_token(headers, jar).ok_or((
        StatusCode::UNAUTHORIZED,
        Json(json!({"detail": "Not authenticated"})),
    ))?;
    let claims = decode_token(&state.auth, &token).map_err(|_| {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid token"})),
        )
    })?;
    if claims.typ != "access" {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid token"})),
        ));
    }
    let user: UserRow = sqlx::query_as(
        r#"
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user, false) AS is_super_user,
               COALESCE(is_platform_admin, false) AS is_platform_admin,
               client_id, COALESCE(must_change_password, false) AS must_change_password
        FROM users WHERE id = $1
        "#,
    )
    .bind(&claims.sub)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
    .ok_or((
        StatusCode::UNAUTHORIZED,
        Json(json!({"detail": "User not found"})),
    ))?;
    if user.role == "client_portal" {
        return Err((StatusCode::FORBIDDEN, Json(json!({"detail": "Staff only"}))));
    }
    Ok(user)
}

async fn resolve_tenant_id(state: &AppState, slug: &str) -> Option<String> {
    let row: Option<(String,)> =
        sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1) LIMIT 1")
            .bind(slug)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    row.map(|(id,)| id)
}

#[utoipa::path(get, path = "/api/clients", tag = "clients", responses((status = 200)))]
pub async fn list_clients(
    State(state): State<AppState>,
    tenant: RequestTenant,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ListQuery>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let tid = resolve_tenant_id(&state, &tenant.slug)
        .await
        .unwrap_or(user.tenant_id.clone());
    let limit = q.limit.unwrap_or(50).clamp(1, 200);

    // Prefer JSON document view when present; fall back to base table.
    let rows = sqlx::query_as::<_, (String, serde_json::Value)>(
        r#"
        SELECT id, data FROM v_clients
        WHERE (data->>'tenantId') = $1 OR id IN (SELECT id FROM clients WHERE tenant_id = $1)
        ORDER BY id DESC
        LIMIT $2
        "#,
    )
    .bind(&tid)
    .bind(limit)
    .fetch_all(&state.db)
    .await;

    match rows {
        Ok(list) => {
            let items: Vec<_> = list
                .into_iter()
                .map(|(id, data)| flatten_view(&id, data))
                .collect();
            Json(json!({"items": items, "hasMore": items.len() as i64 >= limit, "total": null}))
                .into_response()
        }
        Err(_) => {
            // Fallback without view — build flat camelCase from base table
            let fallback = sqlx::query_as::<
                _,
                (
                    String,
                    Option<String>,
                    Option<String>,
                    Option<String>,
                    Option<String>,
                    Option<String>,
                ),
            >(
                r#"SELECT id, client_name, company_name, email, phone, status
                   FROM clients WHERE tenant_id = $1
                   ORDER BY created_at DESC NULLS LAST LIMIT $2"#,
            )
            .bind(&tid)
            .bind(limit)
            .fetch_all(&state.db)
            .await
            .unwrap_or_default();
            let items: Vec<_> = fallback
                .into_iter()
                .map(|(id, name, company, email, phone, status)| {
                    json!({
                        "id": id,
                        "clientName": name,
                        "companyName": company,
                        "email": email,
                        "phone": phone,
                        "status": status.unwrap_or_else(|| "Active".into()),
                    })
                })
                .collect();
            Json(json!({"items": items, "hasMore": false})).into_response()
        }
    }
}

#[utoipa::path(get, path = "/api/clients/{id}", tag = "clients", responses((status = 200)))]
pub async fn get_client(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let row = sqlx::query_as::<_, (String, serde_json::Value)>(
        "SELECT id, data FROM v_clients WHERE id = $1 LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    if let Some((id, data)) = row {
        return Json(flatten_view(&id, data)).into_response();
    }
    let exists: Option<(
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    )> = sqlx::query_as(
        r#"SELECT id, client_name, company_name, email, phone, status
           FROM clients WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    if let Some((id, name, company, email, phone, status)) = exists {
        return Json(json!({
            "id": id,
            "clientName": name,
            "companyName": company,
            "email": email,
            "phone": phone,
            "status": status.unwrap_or_else(|| "Active".into()),
        }))
        .into_response();
    }
    (
        StatusCode::NOT_FOUND,
        Json(json!({"detail": "Client not found"})),
    )
        .into_response()
}

/// SPA `ClientWrite` shape (flat camelCase) plus legacy `{ name, data }` wrapper.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateClientBody {
    pub id: Option<String>,
    pub name: Option<String>,
    pub client_name: Option<String>,
    pub company_name: Option<String>,
    pub logo_url: Option<String>,
    pub logo_alt: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub alternate_phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub state: Option<String>,
    pub country: Option<String>,
    pub gst_tax_id: Option<String>,
    pub iec_code: Option<String>,
    pub industry: Option<String>,
    pub contact_person_name: Option<String>,
    pub contact_person_role: Option<String>,
    pub contact_person_email: Option<String>,
    pub notes: Option<String>,
    pub status: Option<String>,
    pub data: Option<serde_json::Value>,
}

fn str_from_data(data: &Option<serde_json::Value>, key: &str) -> Option<String> {
    data.as_ref()
        .and_then(|d| d.get(key))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

#[utoipa::path(post, path = "/api/clients", tag = "clients", responses((status = 201)))]
pub async fn create_client(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<CreateClientBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let id = body
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("c_{}", uuid::Uuid::new_v4().simple()));
    let name = body
        .client_name
        .clone()
        .or(body.name.clone())
        .or_else(|| str_from_data(&body.data, "clientName"))
        .or_else(|| str_from_data(&body.data, "name"))
        .unwrap_or_else(|| "New client".into());
    let company = body
        .company_name
        .clone()
        .or_else(|| str_from_data(&body.data, "companyName"));
    let email = body
        .email
        .clone()
        .or_else(|| str_from_data(&body.data, "email"))
        .unwrap_or_else(|| "unknown@example.com".into());
    let phone = body
        .phone
        .clone()
        .or_else(|| str_from_data(&body.data, "phone"))
        .unwrap_or_else(|| "-".into());
    let status = body
        .status
        .clone()
        .or_else(|| str_from_data(&body.data, "status"))
        .unwrap_or_else(|| "Active".into());
    let logo_url = body
        .logo_url
        .clone()
        .or_else(|| str_from_data(&body.data, "logoUrl"));
    let logo_alt = body
        .logo_alt
        .clone()
        .or_else(|| str_from_data(&body.data, "logoAlt"));
    let alternate_phone = body
        .alternate_phone
        .clone()
        .or_else(|| str_from_data(&body.data, "alternatePhone"));
    let address = body
        .address
        .clone()
        .or_else(|| str_from_data(&body.data, "address"));
    let city = body
        .city
        .clone()
        .or_else(|| str_from_data(&body.data, "city"));
    let state_name = body
        .state
        .clone()
        .or_else(|| str_from_data(&body.data, "state"));
    let country = body
        .country
        .clone()
        .or_else(|| str_from_data(&body.data, "country"));
    let gst_tax_id = body
        .gst_tax_id
        .clone()
        .or_else(|| str_from_data(&body.data, "gstTaxId"));
    let iec_code = body
        .iec_code
        .clone()
        .or_else(|| str_from_data(&body.data, "iecCode"));
    let industry = body
        .industry
        .clone()
        .or_else(|| str_from_data(&body.data, "industry"));
    let contact_person_name = body
        .contact_person_name
        .clone()
        .or_else(|| str_from_data(&body.data, "contactPersonName"));
    let contact_person_role = body
        .contact_person_role
        .clone()
        .or_else(|| str_from_data(&body.data, "contactPersonRole"));
    let contact_person_email = body
        .contact_person_email
        .clone()
        .or_else(|| str_from_data(&body.data, "contactPersonEmail"));
    let notes = body
        .notes
        .clone()
        .or_else(|| str_from_data(&body.data, "notes"));

    let mut tx = match state.db.begin().await {
        Ok(tx) => tx,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    };
    if let Err(e) = lcm_db::apply_rls_session(&mut tx, &user.tenant_id).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    let res = sqlx::query(
        r#"INSERT INTO clients (
            id, tenant_id, client_name, company_name, logo_url, logo_alt,
            email, phone, alternate_phone, address, city, state, country_code,
            gst_tax_id, iec_code, industry,
            contact_person_name, contact_person_role, contact_person_email,
            notes, status, created_at, updated_at
        ) VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10, $11, $12, $13,
            $14, $15, $16,
            $17, $18, $19,
            $20, $21, NOW(), NOW()
        )"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&name)
    .bind(&company)
    .bind(&logo_url)
    .bind(&logo_alt)
    .bind(&email)
    .bind(&phone)
    .bind(&alternate_phone)
    .bind(&address)
    .bind(&city)
    .bind(&state_name)
    .bind(&country)
    .bind(&gst_tax_id)
    .bind(&iec_code)
    .bind(&industry)
    .bind(&contact_person_name)
    .bind(&contact_person_role)
    .bind(&contact_person_email)
    .bind(&notes)
    .bind(&status)
    .execute(&mut *tx)
    .await;

    let portal_plain = format!(
        "P{}!{}",
        &uuid::Uuid::new_v4().simple().to_string()[..10],
        &uuid::Uuid::new_v4().simple().to_string()[..6]
    );
    let portal_hash = match lcm_auth::hash_password(&portal_plain) {
        Ok(h) => h,
        Err(e) => {
            let _ = tx.rollback().await;
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": format!("password hash failed: {e}")})),
            )
                .into_response();
        }
    };
    let portal_user_id = format!("u_portal_{}", uuid::Uuid::new_v4().simple());
    match res {
        Ok(_) => {
            if let Err(e) = tx.commit().await {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({"detail": e.to_string()})),
                )
                    .into_response();
            }
            metrics::counter!("http_requests_total", "route" => "clients_create").increment(1);
            if let Some(mut redis) = state.redis.clone() {
                let key = format!("list:clients:{}", user.tenant_id);
                let _: Result<(), _> = redis::cmd("DEL").arg(&key).query_async(&mut redis).await;
            }

            let mut portal_ok = false;
            let portal_res = sqlx::query(
                r#"INSERT INTO users (
                    id, tenant_id, email, name, role, hashed_password, client_id,
                    must_change_password, is_super_user, is_platform_admin, created_at
                ) VALUES ($1, $2, $3, $4, 'client_portal', $5, $6, true, false, false, NOW())"#,
            )
            .bind(&portal_user_id)
            .bind(&user.tenant_id)
            .bind(email.to_lowercase())
            .bind(&name)
            .bind(&portal_hash)
            .bind(&id)
            .execute(&state.db)
            .await;
            match portal_res {
                Ok(_) => portal_ok = true,
                Err(e) => tracing::warn!(error = %e, "portal user provision skipped"),
            }

            let mut out = json!({
                "id": id,
                "clientName": name,
                "companyName": company,
                "logoUrl": logo_url,
                "logoAlt": logo_alt,
                "email": email,
                "phone": phone,
                "alternatePhone": alternate_phone,
                "address": address,
                "city": city,
                "state": state_name,
                "country": country,
                "gstTaxId": gst_tax_id,
                "iecCode": iec_code,
                "industry": industry,
                "contactPersonName": contact_person_name,
                "contactPersonRole": contact_person_role,
                "contactPersonEmail": contact_person_email,
                "notes": notes,
                "status": status,
            });
            if portal_ok {
                out["portalInitialPassword"] = json!(portal_plain);
            }
            if let Some(data) = body.data {
                if let (Some(obj), Some(extra)) = (out.as_object_mut(), data.as_object()) {
                    for (k, v) in extra {
                        obj.entry(k.clone()).or_insert(v.clone());
                    }
                }
            }
            (StatusCode::CREATED, Json(out)).into_response()
        }
        Err(e) => {
            let _ = tx.rollback().await;
            (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response()
        }
    }
}

pub async fn update_client(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<CreateClientBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let name = body
        .client_name
        .clone()
        .or(body.name.clone())
        .or_else(|| str_from_data(&body.data, "clientName"));
    let company = body
        .company_name
        .clone()
        .or_else(|| str_from_data(&body.data, "companyName"));
    let email = body
        .email
        .clone()
        .or_else(|| str_from_data(&body.data, "email"));
    let phone = body
        .phone
        .clone()
        .or_else(|| str_from_data(&body.data, "phone"));
    let status = body
        .status
        .clone()
        .or_else(|| str_from_data(&body.data, "status"));
    let logo_url = body
        .logo_url
        .clone()
        .or_else(|| str_from_data(&body.data, "logoUrl"));
    let logo_alt = body
        .logo_alt
        .clone()
        .or_else(|| str_from_data(&body.data, "logoAlt"));
    let alternate_phone = body
        .alternate_phone
        .clone()
        .or_else(|| str_from_data(&body.data, "alternatePhone"));
    let address = body
        .address
        .clone()
        .or_else(|| str_from_data(&body.data, "address"));
    let city = body
        .city
        .clone()
        .or_else(|| str_from_data(&body.data, "city"));
    let state_name = body
        .state
        .clone()
        .or_else(|| str_from_data(&body.data, "state"));
    let country = body
        .country
        .clone()
        .or_else(|| str_from_data(&body.data, "country"));
    let gst_tax_id = body
        .gst_tax_id
        .clone()
        .or_else(|| str_from_data(&body.data, "gstTaxId"));
    let iec_code = body
        .iec_code
        .clone()
        .or_else(|| str_from_data(&body.data, "iecCode"));
    let industry = body
        .industry
        .clone()
        .or_else(|| str_from_data(&body.data, "industry"));
    let contact_person_name = body
        .contact_person_name
        .clone()
        .or_else(|| str_from_data(&body.data, "contactPersonName"));
    let contact_person_role = body
        .contact_person_role
        .clone()
        .or_else(|| str_from_data(&body.data, "contactPersonRole"));
    let contact_person_email = body
        .contact_person_email
        .clone()
        .or_else(|| str_from_data(&body.data, "contactPersonEmail"));
    let notes = body
        .notes
        .clone()
        .or_else(|| str_from_data(&body.data, "notes"));

    let n = sqlx::query(
        r#"UPDATE clients SET
            client_name = COALESCE($3, client_name),
            company_name = COALESCE($4, company_name),
            logo_url = COALESCE($5, logo_url),
            logo_alt = COALESCE($6, logo_alt),
            email = COALESCE($7, email),
            phone = COALESCE($8, phone),
            alternate_phone = COALESCE($9, alternate_phone),
            address = COALESCE($10, address),
            city = COALESCE($11, city),
            state = COALESCE($12, state),
            country_code = COALESCE($13, country_code),
            gst_tax_id = COALESCE($14, gst_tax_id),
            iec_code = COALESCE($15, iec_code),
            industry = COALESCE($16, industry),
            contact_person_name = COALESCE($17, contact_person_name),
            contact_person_role = COALESCE($18, contact_person_role),
            contact_person_email = COALESCE($19, contact_person_email),
            notes = COALESCE($20, notes),
            status = COALESCE($21, status),
            updated_at = NOW()
           WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&name)
    .bind(&company)
    .bind(&logo_url)
    .bind(&logo_alt)
    .bind(&email)
    .bind(&phone)
    .bind(&alternate_phone)
    .bind(&address)
    .bind(&city)
    .bind(&state_name)
    .bind(&country)
    .bind(&gst_tax_id)
    .bind(&iec_code)
    .bind(&industry)
    .bind(&contact_person_name)
    .bind(&contact_person_role)
    .bind(&contact_person_email)
    .bind(&notes)
    .bind(&status)
    .execute(&state.db)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if n == 0 {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Client not found"})),
        )
            .into_response();
    }
    if let Some(ref em) = email {
        let _ = sqlx::query(
            r#"UPDATE users SET email = $3
               WHERE client_id = $1 AND tenant_id = $2 AND role = 'client_portal'"#,
        )
        .bind(&id)
        .bind(&user.tenant_id)
        .bind(em.to_lowercase())
        .execute(&state.db)
        .await;
    }
    // Prefer full GET shape when view exists.
    let row = sqlx::query_as::<_, (String, serde_json::Value)>(
        "SELECT id, data FROM v_clients WHERE id = $1 LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    if let Some((id, data)) = row {
        return Json(flatten_view(&id, data)).into_response();
    }
    Json(json!({
        "id": id,
        "clientName": name,
        "companyName": company,
        "email": email,
        "phone": phone,
        "status": status,
        "ok": true,
    }))
    .into_response()
}

pub async fn delete_client(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let n = sqlx::query("DELETE FROM clients WHERE id = $1 AND tenant_id = $2")
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
    if n == 0 {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Client not found"})),
        )
            .into_response();
    }
    StatusCode::NO_CONTENT.into_response()
}
