//! Outbox e-mail dispatch against real Postgres with RLS enforced.

use async_trait::async_trait;
use lcm_db::begin_tenant_tx;
use lcm_enquiry::notify::{dispatch_tenant, DispatchReport, Mailer, SendError};
use serde_json::json;
use sqlx::PgPool;
use std::sync::Mutex;
use uuid::Uuid;

async fn pool() -> Option<PgPool> {
    let required = std::env::var("LCM_REQUIRE_DB_TESTS").ok().as_deref() == Some("1");
    let Some(url) = std::env::var("DATABASE_URL").ok().filter(|s| !s.is_empty()) else {
        assert!(!required, "DATABASE_URL unset");
        return None;
    };
    let pool = PgPool::connect(&url).await.ok();
    assert!(pool.is_some() || !required, "Postgres unreachable");
    pool
}

struct Mock {
    sent: Mutex<Vec<(String, String, String)>>,
}

#[async_trait]
impl Mailer for Mock {
    async fn send(&self, to: &str, subject: &str, html: &str) -> Result<(), SendError> {
        if to.starts_with("bounce") {
            return Err(SendError::Permanent("invalid address".into()));
        }
        if to.starts_with("flaky") {
            return Err(SendError::Transient("503".into()));
        }
        self.sent
            .lock()
            .unwrap()
            .push((to.into(), subject.into(), html.into()));
        Ok(())
    }
}

#[tokio::test]
async fn outbox_rows_are_sent_retried_and_failed_per_tenant() {
    let Some(pool) = pool().await else { return };
    let tag = &Uuid::new_v4().simple().to_string()[..12];
    let (t1, t2) = (format!("t_nb1_{tag}"), format!("t_nb2_{tag}"));
    for t in [&t1, &t2] {
        sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$1,$1,NOW())")
            .bind(t)
            .execute(&pool)
            .await
            .unwrap();
    }
    let rows = [
        (&t1, "ok@acme.test"),
        (&t1, "bounce@acme.test"),
        (&t1, "flaky@acme.test"),
        (&t2, "other-tenant@beta.test"),
    ];
    for (t, to) in rows {
        sqlx::query(
            r#"INSERT INTO notification_outbox (id, tenant_id, channel, template_code, to_address, payload_json)
               VALUES ($1,$2,'email','enquiry_draft_created',$3,$4)"#,
        )
        .bind(format!("nob_{}", Uuid::new_v4().simple()))
        .bind(t)
        .bind(to)
        .bind(json!({"title": "New enquiry draft", "body": "<b>Chennai → Hamburg</b>", "draftId": "d1"}))
        .execute(&pool)
        .await
        .unwrap();
    }
    let mock = Mock {
        sent: Mutex::new(vec![]),
    };

    // Max 2 attempts: the flaky row stays pending once, then fails.
    let mut tx = begin_tenant_tx(&pool, &t1).await.unwrap();
    let r = dispatch_tenant(&mut tx, &mock, 50, 2, Some("https://acme.test"))
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(
        r,
        DispatchReport {
            sent: 1,
            retrying: 1,
            failed: 1
        }
    );
    {
        let sent = mock.sent.lock().unwrap();
        assert_eq!(sent.len(), 1, "tenant 2's row is invisible under RLS");
        assert_eq!(sent[0].0, "ok@acme.test");
        assert!(sent[0].2.contains("&lt;b&gt;Chennai"), "payload escaped");
    }
    let mut tx = begin_tenant_tx(&pool, &t1).await.unwrap();
    let r = dispatch_tenant(&mut tx, &mock, 50, 2, None).await.unwrap();
    tx.commit().await.unwrap();
    assert_eq!(
        r,
        DispatchReport {
            sent: 0,
            retrying: 0,
            failed: 1
        }
    );

    let statuses: Vec<(String, String, i32)> = sqlx::query_as(
        "SELECT to_address, status, attempts FROM notification_outbox WHERE tenant_id = $1 ORDER BY to_address",
    )
    .bind(&t1)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        statuses,
        vec![
            ("bounce@acme.test".into(), "failed".into(), 1),
            ("flaky@acme.test".into(), "failed".into(), 2),
            ("ok@acme.test".into(), "sent".into(), 1),
        ]
    );
    let pending_t2: String =
        sqlx::query_scalar("SELECT status FROM notification_outbox WHERE tenant_id = $1")
            .bind(&t2)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(pending_t2, "pending");
}
