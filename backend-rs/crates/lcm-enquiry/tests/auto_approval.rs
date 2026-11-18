//! Auto-approval worker behaviour against a real Postgres with RLS enforced (ADR-0002/0003).
//! Requires DATABASE_URL with migrations applied; LCM_REQUIRE_DB_TESTS=1 turns skips into failures.

use lcm_db::begin_tenant_tx;
use lcm_enquiry::automation::{
    approve_draft, run_for_member, status, ApprovalMode, ApproveOutcome, ExtractedEnquiry,
};
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

async fn pool() -> Option<PgPool> {
    let required = std::env::var("LCM_REQUIRE_DB_TESTS").ok().as_deref() == Some("1");
    let Some(url) = std::env::var("DATABASE_URL").ok().filter(|s| !s.is_empty()) else {
        assert!(!required, "DATABASE_URL unset");
        return None;
    };
    let pool = PgPool::connect(&url).await.ok();
    assert!(pool.is_some() || !required, "Postgres unreachable");
    let pool = pool?;
    let ready: bool =
        sqlx::query_scalar("SELECT to_regclass('public.auto_approval_policies') IS NOT NULL")
            .fetch_one(&pool)
            .await
            .unwrap_or(false);
    assert!(ready || !required, "migrations not applied");
    ready.then_some(pool)
}

struct Fx {
    tenant: String,
    user: String,
    client: String,
}

async fn fixture(pool: &PgPool, threshold: i32) -> Fx {
    let tag = &Uuid::new_v4().simple().to_string()[..12];
    let fx = Fx {
        tenant: format!("t_aa_{tag}"),
        user: format!("u_aa_{tag}"),
        client: format!("c_aa_{tag}"),
    };
    sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$1,$1,NOW())")
        .bind(&fx.tenant)
        .execute(pool)
        .await
        .unwrap();
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,'John','sales','x',false,false,false,NOW())"#,
    )
    .bind(&fx.user)
    .bind(&fx.tenant)
    .bind(format!("{}@aa.test", fx.user))
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        r#"INSERT INTO clients (id, tenant_id, client_name, company_name, email, phone, status, created_at)
           VALUES ($1,$2,'Acme','Acme','ops@acme.test','+911234567890','Active',NOW())"#,
    )
    .bind(&fx.client)
    .bind(&fx.tenant)
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        r#"INSERT INTO auto_approval_policies
             (id, tenant_id, scope, enabled, pending_threshold, min_confidence, grace_period_minutes)
           VALUES ($1,$2,'global',true,$3,0.800,15)"#,
    )
    .bind(format!("aap_{tag}"))
    .bind(&fx.tenant)
    .bind(threshold)
    .execute(pool)
    .await
    .unwrap();
    fx
}

fn extracted() -> ExtractedEnquiry {
    ExtractedEnquiry {
        origin: Some("Chennai".into()),
        destination: Some("Rotterdam".into()),
        transport_mode: Some("sea".into()),
        load_type: Some("FCL".into()),
        container_type: Some("40HC".into()),
        container_quantity: Some(2),
        commodity: Some("Granite slabs".into()),
        incoterms: Some("FOB".into()),
        summary: Some("2x40HC Chennai → Rotterdam".into()),
        ..Default::default()
    }
}

/// Insert a draft the way the CRM internal API does. `age_min` back-dates it past the grace period.
async fn draft(pool: &PgPool, fx: &Fx, age_min: i64, confidence: f64, touched: bool) -> String {
    let id = format!("edft_{}", Uuid::new_v4().simple());
    sqlx::query(
        r#"INSERT INTO enquiry_drafts
             (id, tenant_id, status, sales_user_id, client_id, channel, classification, confidence,
              missing_fields, extracted_json, manual_touch, created_at)
           VALUES ($1,$2,'PENDING_REVIEW',$3,$4,'email','NEW_FREIGHT_ENQUIRY',$5,'{}',$6,$7,
                   NOW() - make_interval(mins => $8::int))"#,
    )
    .bind(&id)
    .bind(&fx.tenant)
    .bind(&fx.user)
    .bind(&fx.client)
    .bind(confidence)
    .bind(serde_json::to_value(extracted()).unwrap())
    .bind(touched)
    .bind(age_min as i32)
    .execute(pool)
    .await
    .unwrap();
    id
}

async fn status_of(pool: &PgPool, id: &str) -> String {
    sqlx::query_scalar("SELECT status FROM enquiry_drafts WHERE id = $1")
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn eleven_over_ten_approves_the_oldest_eligible_draft_only() {
    let Some(pool) = pool().await else { return };
    let fx = fixture(&pool, 10).await;
    let mut ids = Vec::new();
    for i in 0..11 {
        ids.push(draft(&pool, &fx, 120 - i, 0.95, false).await);
    }
    let mut tx = begin_tenant_tx(&pool, &fx.tenant).await.unwrap();
    let r = run_for_member(&mut tx, &fx.tenant, &fx.user).await.unwrap();
    tx.commit().await.unwrap();

    assert!(r.triggered);
    assert_eq!(r.pending_eligible, 11);
    assert_eq!(
        r.approved,
        vec![ids[0].clone()],
        "oldest first, only the excess"
    );
    assert_eq!(status_of(&pool, &ids[0]).await, status::AUTO_APPROVED);
    assert_eq!(status_of(&pool, &ids[1]).await, status::PENDING_REVIEW);

    // The enquiry went through the normal CRM write path with mapped fields.
    let (client, service, container, count, origin): (String, String, String, i32, String) =
        sqlx::query_as(
            r#"SELECT e.client_id, e.service_type_code, e.sea_container_type_code,
                      e.sea_container_count, e.origin_city
               FROM enquiry_drafts d JOIN enquiries e ON e.id = d.enquiry_id WHERE d.id = $1"#,
        )
        .bind(&ids[0])
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        (
            client.as_str(),
            service.as_str(),
            container.as_str(),
            count,
            origin.as_str()
        ),
        (fx.client.as_str(), "sea", "40HC", 2, "Chennai")
    );
    let events: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM enquiry_draft_events WHERE draft_id = $1 AND action = 'auto_approved'",
    )
    .bind(&ids[0])
    .fetch_one(&pool)
    .await
    .unwrap();
    let notes: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM user_notifications WHERE user_id = $1 AND kind = 'draft_auto_approved'",
    )
    .bind(&fx.user)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((events, notes), (1, 1));
}

#[tokio::test]
async fn equal_to_threshold_does_not_trigger() {
    let Some(pool) = pool().await else { return };
    let fx = fixture(&pool, 3).await;
    for _ in 0..3 {
        draft(&pool, &fx, 60, 0.95, false).await;
    }
    let mut tx = begin_tenant_tx(&pool, &fx.tenant).await.unwrap();
    let r = run_for_member(&mut tx, &fx.tenant, &fx.user).await.unwrap();
    tx.commit().await.unwrap();
    assert!(!r.triggered);
    assert!(r.approved.is_empty());
}

#[tokio::test]
async fn ineligible_drafts_are_neither_counted_nor_approved() {
    let Some(pool) = pool().await else { return };
    let fx = fixture(&pool, 1).await;
    let touched = draft(&pool, &fx, 60, 0.95, true).await; // human edited
    let low = draft(&pool, &fx, 60, 0.40, false).await; // low confidence
    let fresh = draft(&pool, &fx, 1, 0.95, false).await; // within 15-minute grace period
    let ok_a = draft(&pool, &fx, 50, 0.95, false).await;
    let ok_b = draft(&pool, &fx, 40, 0.95, false).await;

    let mut tx = begin_tenant_tx(&pool, &fx.tenant).await.unwrap();
    let r = run_for_member(&mut tx, &fx.tenant, &fx.user).await.unwrap();
    tx.commit().await.unwrap();
    assert_eq!(r.pending_eligible, 2);
    assert_eq!(r.approved, vec![ok_a]);
    for id in [touched, low, fresh, ok_b] {
        assert_eq!(status_of(&pool, &id).await, status::PENDING_REVIEW);
    }
}

#[tokio::test]
async fn concurrent_workers_do_not_double_approve() {
    let Some(pool) = pool().await else { return };
    let fx = fixture(&pool, 2).await;
    for i in 0..5 {
        draft(&pool, &fx, 100 - i, 0.95, false).await;
    }
    let run = |pool: PgPool, tenant: String, user: String| async move {
        let mut tx = begin_tenant_tx(&pool, &tenant).await.unwrap();
        let r = run_for_member(&mut tx, &tenant, &user).await.unwrap();
        tx.commit().await.unwrap();
        r.approved.len()
    };
    let (a, b) = tokio::join!(
        tokio::spawn(run(pool.clone(), fx.tenant.clone(), fx.user.clone())),
        tokio::spawn(run(pool.clone(), fx.tenant.clone(), fx.user.clone())),
    );
    let total = a.unwrap() + b.unwrap();
    // 5 eligible, threshold 2 → first run approves 3, the serialised second run sees 2 and stops.
    assert_eq!(total, 3);
    let approved: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM enquiry_drafts WHERE tenant_id = $1 AND status = 'AUTO_APPROVED'",
    )
    .bind(&fx.tenant)
    .fetch_one(&pool)
    .await
    .unwrap();
    let enquiries: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM enquiries WHERE tenant_id = $1")
        .bind(&fx.tenant)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        (approved, enquiries),
        (3, 3),
        "one enquiry per approval, no duplicates"
    );
}

#[tokio::test]
async fn manual_rejection_is_never_overridden() {
    let Some(pool) = pool().await else { return };
    let fx = fixture(&pool, 0).await;
    let id = draft(&pool, &fx, 60, 0.99, false).await;
    sqlx::query("UPDATE enquiry_drafts SET status = 'REJECTED', manual_touch = true WHERE id = $1")
        .bind(&id)
        .execute(&pool)
        .await
        .unwrap();
    let mut tx = begin_tenant_tx(&pool, &fx.tenant).await.unwrap();
    let r = run_for_member(&mut tx, &fx.tenant, &fx.user).await.unwrap();
    tx.commit().await.unwrap();
    assert!(r.approved.is_empty());
    assert_eq!(status_of(&pool, &id).await, status::REJECTED);

    // A manual approve of a rejected draft is a conflict, not a silent success.
    let mut tx = begin_tenant_tx(&pool, &fx.tenant).await.unwrap();
    let out = approve_draft(
        &mut tx,
        &id,
        &ApprovalMode::Manual {
            user_id: fx.user.clone(),
        },
        None,
        None,
        None,
        None,
    )
    .await
    .unwrap();
    assert_eq!(
        out,
        ApproveOutcome::Conflict {
            current_status: "REJECTED".into()
        }
    );
}

#[tokio::test]
async fn manual_approval_with_stale_version_conflicts() {
    let Some(pool) = pool().await else { return };
    let fx = fixture(&pool, 10).await;
    let id = draft(&pool, &fx, 5, 0.6, false).await;
    let mut tx = begin_tenant_tx(&pool, &fx.tenant).await.unwrap();
    let mode = ApprovalMode::Manual {
        user_id: fx.user.clone(),
    };
    let stale = approve_draft(&mut tx, &id, &mode, Some(99), None, None, None)
        .await
        .unwrap();
    assert!(matches!(stale, ApproveOutcome::Conflict { .. }));
    let ok = approve_draft(&mut tx, &id, &mode, Some(1), None, None, None)
        .await
        .unwrap();
    assert!(matches!(ok, ApproveOutcome::Approved { .. }));
    tx.commit().await.unwrap();
    assert_eq!(status_of(&pool, &id).await, status::APPROVED);
    let _ = json!({});
}
