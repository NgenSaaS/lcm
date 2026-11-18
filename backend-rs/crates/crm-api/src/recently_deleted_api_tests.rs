//! Undo after delete: snapshots, restore, permissions and workspace isolation (real Postgres).

use crate::automation_api_tests::{call, fixture, pool, staff, Fx};
use crate::state::AppState;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use lcm_auth::create_access_token;
use tower::ServiceExt;

async fn delete(fx_app: &axum::Router, path: &str, token: &str) -> (StatusCode, Option<String>) {
    let res = fx_app
        .clone()
        .oneshot(staff("DELETE", path, token, None))
        .await
        .unwrap();
    let undo = res
        .headers()
        .get("x-undo-id")
        .map(|v| v.to_str().unwrap().to_string());
    (res.status(), undo)
}

async fn count(p: &sqlx::PgPool, sql: &str, id: &str) -> i64 {
    sqlx::query_scalar(sql).bind(id).fetch_one(p).await.unwrap()
}

async fn add_user(p: &sqlx::PgPool, fx: &Fx, id: &str, role: &str) -> String {
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,$1,$4,'x',false,false,false,NOW())"#,
    )
    .bind(id)
    .bind(&fx.tenant)
    .bind(format!("{id}@auto.test"))
    .bind(role)
    .execute(p)
    .await
    .unwrap();
    let state = AppState::for_tests(p.clone());
    create_access_token(&state.auth, id, Some(&fx.tenant)).unwrap()
}

/// An enquiry comes back with its lines, assignments and the quote link the delete cleared.
#[tokio::test]
async fn deleted_enquiry_is_restored_with_children_and_links() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let (t, tag) = (&fx.tenant, &fx.tag);
    let e = format!("e_rd_{tag}");
    let li = format!("li_rd_{tag}");
    let q = format!("q_rd_{tag}");
    sqlx::query("INSERT INTO enquiries (id, enquiry_id, tenant_id, client_id, status_code, customer_company_name, created_at) VALUES ($1,'ENQ-RD-1',$2,$3,'New','Acme Exports',NOW())")
        .bind(&e).bind(t).bind(&fx.client).execute(&p).await.unwrap();
    sqlx::query("INSERT INTO enquiry_line_items (id, tenant_id, enquiry_id, description, quantity, position) VALUES ($1,$2,$3,'Ocean freight',2,0)")
        .bind(&li).bind(t).bind(&e).execute(&p).await.unwrap();
    sqlx::query("INSERT INTO enquiry_cargo_lines (id, tenant_id, enquiry_id, description, position) VALUES ($1,$2,$3,'12 pallets',0)")
        .bind(format!("cl_rd_{tag}")).bind(t).bind(&e).execute(&p).await.unwrap();
    sqlx::query(
        "INSERT INTO enquiry_pricing_users (enquiry_id, user_id, tenant_id) VALUES ($1,$2,$3)",
    )
    .bind(&e)
    .bind(&fx.user)
    .bind(t)
    .execute(&p)
    .await
    .unwrap();
    sqlx::query("INSERT INTO quotations (id, quote_id, tenant_id, client_id, enquiry_id, status_code, discount, created_at, updated_at) VALUES ($1,$1,$2,$3,$4,'Draft',0,NOW(),NOW())")
        .bind(&q).bind(t).bind(&fx.client).bind(&e).execute(&p).await.unwrap();

    let (st, undo) = delete(&fx.app, &format!("/api/enquiries/{e}"), &fx.token).await;
    assert_eq!(st, StatusCode::NO_CONTENT);
    let undo = undo.expect("undo id header");
    // The delete itself behaves as before.
    assert_eq!(
        count(&p, "SELECT COUNT(*) FROM enquiries WHERE id=$1", &e).await,
        0
    );
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM enquiry_line_items WHERE enquiry_id=$1",
            &e
        )
        .await,
        0
    );
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM quotations WHERE id=$1 AND enquiry_id IS NULL",
            &q
        )
        .await,
        1
    );

    // It is listed for the person who deleted it.
    let (st, v) = call(
        &fx.app,
        staff("GET", "/api/recently-deleted", &fx.token, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let item = &v["items"][0];
    assert_eq!(item["id"], undo.as_str());
    assert_eq!(item["entityType"], "enquiry");
    assert_eq!(item["label"], "ENQ-RD-1 · Acme Exports");
    assert_eq!(item["deletedByName"], "John Sales");

    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/recently-deleted/{undo}/restore"),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["entityId"], e.as_str());
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM enquiries WHERE id=$1 AND enquiry_id='ENQ-RD-1'",
            &e
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM enquiry_line_items WHERE enquiry_id=$1",
            &e
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM enquiry_cargo_lines WHERE enquiry_id=$1",
            &e
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM enquiry_pricing_users WHERE enquiry_id=$1",
            &e
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM quotations WHERE enquiry_id=$1",
            &e
        )
        .await,
        1,
        "quote re-linked"
    );

    // Restoring twice is refused, and it no longer appears in the list.
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/recently-deleted/{undo}/restore"),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);
    let (_, v) = call(
        &fx.app,
        staff("GET", "/api/recently-deleted", &fx.token, None),
    )
    .await;
    assert!(v["items"].as_array().unwrap().is_empty(), "{v}");
}

/// Invoices bring back items and shipments; quotations bring back their lines.
#[tokio::test]
async fn invoice_and_quotation_restore_their_rows() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let (t, tag) = (&fx.tenant, &fx.tag);
    let inv = format!("i_rd_{tag}");
    sqlx::query("INSERT INTO invoices (id, invoice_id, tenant_id, client_id, payment_status_code, total_amount, created_at) VALUES ($1,'INV-RD',$2,$3,'Pending',100,NOW())")
        .bind(&inv).bind(t).bind(&fx.client).execute(&p).await.unwrap();
    sqlx::query("INSERT INTO invoice_items (id, tenant_id, invoice_id, name, quantity, price) VALUES ($1,$2,$3,'Freight',1,100)")
        .bind(format!("ii_rd_{tag}")).bind(t).bind(&inv).execute(&p).await.unwrap();
    sqlx::query("INSERT INTO shipments (id, tenant_id, client_id, invoice_id, status_code, tracking_public_id) VALUES ($1,$2,$3,$4,'to_be_picked_up',$1)")
        .bind(format!("s_rd_{tag}")).bind(t).bind(&fx.client).bind(&inv).execute(&p).await.unwrap();
    let q = format!("q_rd2_{tag}");
    sqlx::query("INSERT INTO quotations (id, quote_id, tenant_id, client_id, status_code, discount, created_at, updated_at) VALUES ($1,$1,$2,$3,'Draft',0,NOW(),NOW())")
        .bind(&q).bind(t).bind(&fx.client).execute(&p).await.unwrap();
    sqlx::query("INSERT INTO quotation_items (id, tenant_id, quotation_id, name, quantity, price) VALUES ($1,$2,$3,'Freight',1,50)")
        .bind(format!("qi_rd_{tag}")).bind(t).bind(&q).execute(&p).await.unwrap();

    let (st, u1) = delete(&fx.app, &format!("/api/invoices/{inv}"), &fx.token).await;
    assert_eq!(st, StatusCode::NO_CONTENT);
    let (st, u2) = delete(&fx.app, &format!("/api/quotations/{q}"), &fx.token).await;
    assert_eq!(st, StatusCode::NO_CONTENT);
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM shipments WHERE invoice_id=$1",
            &inv
        )
        .await,
        0
    );

    for u in [u1.unwrap(), u2.unwrap()] {
        let (st, v) = call(
            &fx.app,
            staff(
                "POST",
                &format!("/api/recently-deleted/{u}/restore"),
                &fx.token,
                None,
            ),
        )
        .await;
        assert_eq!(st, StatusCode::OK, "{v}");
    }
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM invoice_items WHERE invoice_id=$1",
            &inv
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM shipments WHERE invoice_id=$1",
            &inv
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM quotation_items WHERE quotation_id=$1",
            &q
        )
        .await,
        1
    );
}

/// A client with enquiries cannot be deleted (409, was a misleading 404). A client without them
/// can, and comes back. A reused number blocks the restore instead of creating a duplicate.
#[tokio::test]
async fn client_in_use_and_number_conflicts() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let (t, tag) = (&fx.tenant, &fx.tag);
    sqlx::query("INSERT INTO enquiries (id, enquiry_id, tenant_id, client_id, created_at) VALUES ($1,$1,$2,$3,NOW())")
        .bind(format!("e_rd3_{tag}")).bind(t).bind(&fx.client).execute(&p).await.unwrap();
    let (st, undo) = delete(&fx.app, &format!("/api/clients/{}", fx.client), &fx.token).await;
    assert_eq!(st, StatusCode::CONFLICT);
    assert!(undo.is_none());
    assert_eq!(
        count(&p, "SELECT COUNT(*) FROM clients WHERE id=$1", &fx.client).await,
        1
    );

    let c2 = format!("c_rd_{tag}");
    sqlx::query("INSERT INTO clients (id, tenant_id, client_name, company_name, email, phone, created_at) VALUES ($1,$2,'Beta','Beta Ltd','b@x.test','+1',NOW())")
        .bind(&c2).bind(t).execute(&p).await.unwrap();
    let (st, undo) = delete(&fx.app, &format!("/api/clients/{c2}"), &fx.token).await;
    assert_eq!(st, StatusCode::NO_CONTENT);
    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/recently-deleted/{}/restore", undo.unwrap()),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(
        count(
            &p,
            "SELECT COUNT(*) FROM clients WHERE id=$1 AND company_name='Beta Ltd'",
            &c2
        )
        .await,
        1
    );

    // Same id recreated after the delete: restore refuses rather than overwrite.
    let e = format!("e_rd4_{tag}");
    sqlx::query(
        "INSERT INTO enquiries (id, enquiry_id, tenant_id, created_at) VALUES ($1,$1,$2,NOW())",
    )
    .bind(&e)
    .bind(t)
    .execute(&p)
    .await
    .unwrap();
    let (_, undo) = delete(&fx.app, &format!("/api/enquiries/{e}"), &fx.token).await;
    sqlx::query(
        "INSERT INTO enquiries (id, enquiry_id, tenant_id, created_at) VALUES ($1,$1,$2,NOW())",
    )
    .bind(&e)
    .bind(t)
    .execute(&p)
    .await
    .unwrap();
    let (st, v) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/recently-deleted/{}/restore", undo.unwrap()),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT, "{v}");
    assert_eq!(
        count(&p, "SELECT COUNT(*) FROM enquiries WHERE id=$1", &e).await,
        1
    );
}

/// Who can see and restore what, and no access across workspaces.
#[tokio::test]
async fn restore_permissions_and_isolation() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let (t, tag) = (&fx.tenant, &fx.tag);
    let colleague = add_user(&p, &fx, &format!("u_rd_col_{tag}"), "sales").await;
    let boss = add_user(&p, &fx, &format!("u_rd_boss_{tag}"), "boss").await;
    let e = format!("e_rd5_{tag}");
    sqlx::query(
        "INSERT INTO enquiries (id, enquiry_id, tenant_id, created_at) VALUES ($1,$1,$2,NOW())",
    )
    .bind(&e)
    .bind(t)
    .execute(&p)
    .await
    .unwrap();
    let (_, undo) = delete(&fx.app, &format!("/api/enquiries/{e}"), &fx.token).await;
    let undo = undo.unwrap();
    let restore = format!("/api/recently-deleted/{undo}/restore");

    // A colleague neither sees it nor may restore it.
    let (_, v) = call(
        &fx.app,
        staff("GET", "/api/recently-deleted", &colleague, None),
    )
    .await;
    assert!(v["items"].as_array().unwrap().is_empty(), "{v}");
    let (st, _) = call(&fx.app, staff("POST", &restore, &colleague, None)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Another workspace cannot even find it.
    let other = format!("t_rd_other_{tag}");
    sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$1,$1,NOW())")
        .bind(&other)
        .execute(&p)
        .await
        .unwrap();
    let ou = format!("u_rd_other_{tag}");
    sqlx::query(r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user, is_platform_admin, must_change_password, created_at)
                   VALUES ($1,$2,$3,'Other','admin','x',false,false,false,NOW())"#)
        .bind(&ou).bind(&other).bind(format!("{ou}@auto.test")).execute(&p).await.unwrap();
    let state = AppState::for_tests(p.clone());
    let otok = create_access_token(&state.auth, &ou, Some(&other)).unwrap();
    let (st, _) = call(&fx.app, staff("POST", &restore, &otok, None)).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    let (_, v) = call(&fx.app, staff("GET", "/api/recently-deleted", &otok, None)).await;
    assert!(v["items"].as_array().unwrap().is_empty(), "{v}");

    // A manager sees everyone's and can restore.
    let (_, v) = call(&fx.app, staff("GET", "/api/recently-deleted", &boss, None)).await;
    assert_eq!(v["items"][0]["id"], undo.as_str(), "{v}");
    let (st, _) = call(&fx.app, staff("POST", &restore, &boss, None)).await;
    assert_eq!(st, StatusCode::OK);

    // Unknown id.
    let req = Request::builder()
        .method("POST")
        .uri("/api/recently-deleted/del_nope/restore")
        .header("authorization", format!("Bearer {boss}"))
        .body(Body::empty())
        .unwrap();
    let (st, _) = call(&fx.app, req).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
}

/// Snapshots older than 30 days are purged on the next delete and cannot be restored.
#[tokio::test]
async fn old_snapshots_expire() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let (t, tag) = (&fx.tenant, &fx.tag);
    for i in 0..2 {
        sqlx::query(
            "INSERT INTO enquiries (id, enquiry_id, tenant_id, created_at) VALUES ($1,$1,$2,NOW())",
        )
        .bind(format!("e_rd6_{tag}_{i}"))
        .bind(t)
        .execute(&p)
        .await
        .unwrap();
    }
    let (_, old) = delete(&fx.app, &format!("/api/enquiries/e_rd6_{tag}_0"), &fx.token).await;
    let old = old.unwrap();
    sqlx::query("UPDATE deleted_records SET deleted_at = NOW() - interval '31 days' WHERE id = $1")
        .bind(&old)
        .execute(&p)
        .await
        .unwrap();
    let (st, _) = call(
        &fx.app,
        staff(
            "POST",
            &format!("/api/recently-deleted/{old}/restore"),
            &fx.token,
            None,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);
    delete(&fx.app, &format!("/api/enquiries/e_rd6_{tag}_1"), &fx.token).await;
    assert_eq!(
        count(&p, "SELECT COUNT(*) FROM deleted_records WHERE id=$1", &old).await,
        0
    );
}
