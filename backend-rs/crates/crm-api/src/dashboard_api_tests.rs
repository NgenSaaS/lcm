//! Dashboard summary: status counts, paid revenue and six-month trend (real Postgres).

use crate::automation_api_tests::{call, fixture, pool, staff};
use crate::state::AppState;
use axum::http::StatusCode;
use lcm_auth::create_access_token;

#[tokio::test]
async fn dashboard_reports_status_counts_and_paid_revenue_for_own_workspace_only() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let t = &fx.tenant;
    let tag = &fx.tag;

    // Five enquiries in this workspace: 2 New, 1 In Progress, 1 Quoted, 1 Closed.
    for (i, st) in ["New", "New", "In Progress", "Quoted", "Closed"]
        .iter()
        .enumerate()
    {
        sqlx::query("INSERT INTO enquiries (id, enquiry_id, tenant_id, status_code, created_at) VALUES ($1,$1,$2,$3,NOW())")
            .bind(format!("e_dash_{tag}_{i}"))
            .bind(t)
            .bind(st)
            .execute(&p)
            .await
            .unwrap();
    }
    // Invoices: paid this month 1000, paid two months ago 500, unpaid 9999 (ignored).
    for (i, (status, paid, months_ago)) in [
        ("Paid", 1000.0, 0),
        ("Paid", 500.0, 2),
        ("Pending", 9999.0, 0),
    ]
    .iter()
    .enumerate()
    {
        sqlx::query(
            "INSERT INTO invoices (id, tenant_id, payment_status_code, paid_amount, total_amount, created_at)
             VALUES ($1,$2,$3,$4,$4, date_trunc('month', now()) - make_interval(months => $5) + interval '2 days')",
        )
        .bind(format!("i_dash_{tag}_{i}"))
        .bind(t)
        .bind(status)
        .bind(paid)
        .bind(*months_ago)
        .execute(&p)
        .await
        .unwrap();
    }
    // Another workspace's data must not be counted.
    let other = format!("t_dash_other_{tag}");
    sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$1,$1,NOW())")
        .bind(&other)
        .execute(&p)
        .await
        .unwrap();
    sqlx::query("INSERT INTO enquiries (id, enquiry_id, tenant_id, status_code, created_at) VALUES ($1,$1,$2,'New',NOW())")
        .bind(format!("e_dash_other_{tag}")).bind(&other).execute(&p).await.unwrap();
    sqlx::query("INSERT INTO invoices (id, tenant_id, payment_status_code, paid_amount, total_amount, created_at) VALUES ($1,$2,'Paid',777,777,NOW())")
        .bind(format!("i_dash_other_{tag}")).bind(&other).execute(&p).await.unwrap();

    let (st, v) = call(
        &fx.app,
        staff("GET", "/api/analytics/dashboard", &fx.token, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["counts"]["enquiries"], 5);
    assert_eq!(v["counts"]["invoices"], 3);
    assert_eq!(v["enquiryByStatus"]["New"], 2);
    assert_eq!(v["enquiryByStatus"]["In Progress"], 1);
    assert_eq!(v["enquiryByStatus"]["Quoted"], 1);
    assert_eq!(v["enquiryByStatus"]["Closed"], 1);
    assert_eq!(v["revenuePaid"].as_f64(), Some(1500.0));
    let trend = v["revenueTrend"].as_array().expect("trend");
    assert_eq!(trend.len(), 6, "{v}");
    assert_eq!(
        trend[5]["revenue"].as_f64(),
        Some(1000.0),
        "current month last"
    );
    assert_eq!(trend[3]["revenue"].as_f64(), Some(500.0), "two months ago");
    assert_eq!(
        trend
            .iter()
            .map(|m| m["revenue"].as_f64().unwrap())
            .sum::<f64>(),
        1500.0
    );
    assert!(trend[5]["name"].as_str().unwrap().len() == 3);

    // A pricing user sees only enquiries assigned to them, and no revenue.
    let pricer = format!("u_dash_pr_{tag}");
    sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
               is_platform_admin, must_change_password, created_at)
           VALUES ($1,$2,$3,'Pia Pricing','pricing','x',false,false,false,NOW())"#,
    )
    .bind(&pricer)
    .bind(t)
    .bind(format!("{pricer}@auto.test"))
    .execute(&p)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO enquiry_pricing_users (enquiry_id, user_id, tenant_id) VALUES ($1,$2,$3)",
    )
    .bind(format!("e_dash_{tag}_3"))
    .bind(&pricer)
    .bind(t)
    .execute(&p)
    .await
    .unwrap();
    let state = AppState::for_tests(p.clone());
    let ptok = create_access_token(&state.auth, &pricer, Some(t)).unwrap();
    let (st, v) = call(
        &fx.app,
        staff("GET", "/api/analytics/dashboard", &ptok, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["enquiryByStatus"]["Quoted"], 1);
    assert_eq!(v["enquiryByStatus"]["New"], 0);
    assert!(v.get("revenuePaid").is_none(), "{v}");
    assert!(v.get("revenueTrend").is_none(), "{v}");
}

/// UX-06: this-month vs last-month figures ride along with the dashboard summary.
#[tokio::test]
async fn dashboard_includes_this_month_and_last_month() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let t = &fx.tenant;
    let tag = &fx.tag;
    for (i, months_ago) in [0, 0, 0, 1].iter().enumerate() {
        sqlx::query(
            "INSERT INTO enquiries (id, enquiry_id, tenant_id, status_code, created_at)
             VALUES ($1,$1,$2,'New', date_trunc('month', now()) - make_interval(months => $3) + interval '1 hour')",
        )
        .bind(format!("e_per_{tag}_{i}"))
        .bind(t)
        .bind(*months_ago)
        .execute(&p)
        .await
        .unwrap();
    }
    sqlx::query(
        "INSERT INTO invoices (id, tenant_id, payment_status_code, paid_amount, total_amount, created_at)
         VALUES ($1,$2,'Paid',250,250, date_trunc('month', now()) - interval '1 month' + interval '1 day')",
    )
    .bind(format!("i_per_{tag}"))
    .bind(t)
    .execute(&p)
    .await
    .unwrap();

    let (st, v) = call(
        &fx.app,
        staff("GET", "/api/analytics/dashboard", &fx.token, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["periods"]["thisMonth"]["enquiries"], 3, "{v}");
    assert_eq!(v["periods"]["lastMonth"]["enquiries"], 1, "{v}");
    assert_eq!(v["periods"]["thisMonth"]["revenuePaid"].as_f64(), Some(0.0));
    assert_eq!(
        v["periods"]["lastMonth"]["revenuePaid"].as_f64(),
        Some(250.0)
    );
    // The fixture client was created now.
    assert_eq!(v["periods"]["thisMonth"]["newClients"], 1, "{v}");
    assert!(v["periods"]["thisMonth"]["label"].as_str().unwrap().len() >= 8);
    // Existing fields are unchanged.
    assert_eq!(v["counts"]["enquiries"], 4);
}

async fn insert_enquiry(
    p: &sqlx::PgPool,
    id: &str,
    tenant: &str,
    status: &str,
    owner: Option<&str>,
    follow_up: Option<&str>,
    valid_until: Option<&str>,
) {
    sqlx::query(
        "INSERT INTO enquiries (id, enquiry_id, tenant_id, status_code, assigned_sales_user_id,
                                follow_up_date, enquiry_valid_until, created_at)
         VALUES ($1,$1,$2,$3,$4,$5,$6,NOW() - interval '2 days')",
    )
    .bind(id)
    .bind(tenant)
    .bind(status)
    .bind(owner)
    .bind(follow_up)
    .bind(valid_until)
    .execute(p)
    .await
    .unwrap();
}

/// UX-05: "My day" lists what needs action, scoped to the person (sales) or team (managers).
#[tokio::test]
async fn my_day_lists_actions_for_the_right_people() {
    let Some(fx) = fixture().await else { return };
    let p = pool().await.unwrap();
    let t = &fx.tenant;
    let tag = &fx.tag;
    let me = fx.user.as_str();
    let colleague = format!("u_md_col_{tag}");
    let boss = format!("u_md_boss_{tag}");
    let pricer = format!("u_md_pr_{tag}");
    for (id, role) in [(&colleague, "sales"), (&boss, "boss"), (&pricer, "pricing")] {
        sqlx::query(
            r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user,
                   is_platform_admin, must_change_password, created_at)
               VALUES ($1,$2,$3,$1,$4,'x',false,false,false,NOW())"#,
        )
        .bind(id)
        .bind(t)
        .bind(format!("{id}@auto.test"))
        .bind(role)
        .execute(&p)
        .await
        .unwrap();
    }
    let ymd =
        |days: i64| (chrono::Utc::now().date_naive() + chrono::Duration::days(days)).to_string();

    // Follow-ups: due yesterday (mine), due today (unassigned), due tomorrow, closed, colleague's.
    insert_enquiry(
        &p,
        &format!("e_md_{tag}_a"),
        t,
        "In Progress",
        Some(me),
        Some(&ymd(-1)),
        None,
    )
    .await;
    insert_enquiry(
        &p,
        &format!("e_md_{tag}_b"),
        t,
        "Quoted",
        None,
        Some(&ymd(0)),
        None,
    )
    .await;
    insert_enquiry(
        &p,
        &format!("e_md_{tag}_c"),
        t,
        "In Progress",
        Some(me),
        Some(&ymd(1)),
        None,
    )
    .await;
    insert_enquiry(
        &p,
        &format!("e_md_{tag}_d"),
        t,
        "Closed",
        Some(me),
        Some(&ymd(-3)),
        None,
    )
    .await;
    insert_enquiry(
        &p,
        &format!("e_md_{tag}_e"),
        t,
        "In Progress",
        Some(&colleague),
        Some(&ymd(-1)),
        None,
    )
    .await;
    // Free-text follow-up dates are ignored rather than failing the query.
    insert_enquiry(
        &p,
        &format!("e_md_{tag}_f"),
        t,
        "In Progress",
        Some(me),
        Some("next week"),
        None,
    )
    .await;
    // New enquiries: one mine, one colleague's.
    insert_enquiry(&p, &format!("e_md_{tag}_g"), t, "New", Some(me), None, None).await;
    insert_enquiry(
        &p,
        &format!("e_md_{tag}_h"),
        t,
        "New",
        Some(&colleague),
        None,
        None,
    )
    .await;
    // Validity ending in 3 days (mine) and in 30 days (not yet).
    insert_enquiry(
        &p,
        &format!("e_md_{tag}_i"),
        t,
        "Quoted",
        Some(me),
        None,
        Some(&ymd(3)),
    )
    .await;
    insert_enquiry(
        &p,
        &format!("e_md_{tag}_j"),
        t,
        "Quoted",
        Some(me),
        None,
        Some(&ymd(30)),
    )
    .await;

    // Quotes: sent 5 days ago (waiting), sent yesterday, sent 5 days ago but answered.
    for (suffix, days, responded) in [("q1", 5, false), ("q2", 1, false), ("q3", 5, true)] {
        sqlx::query(
            "INSERT INTO quotations (id, quote_id, tenant_id, client_id, enquiry_id, status_code, discount,
                                     final_amount, client_responded_at, created_at, updated_at)
             VALUES ($1,$1,$2,$3,$4,'Sent',0,1200, CASE WHEN $6 THEN now() ELSE NULL END,
                     now() - make_interval(days => $5), now() - make_interval(days => $5))",
        )
        .bind(format!("q_md_{tag}_{suffix}"))
        .bind(t)
        .bind(&fx.client)
        .bind(format!("e_md_{tag}_a"))
        .bind(days)
        .bind(responded)
        .execute(&p)
        .await
        .unwrap();
    }

    // Another workspace's due follow-up must never appear.
    let other = format!("t_md_other_{tag}");
    sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$1,$1,NOW())")
        .bind(&other)
        .execute(&p)
        .await
        .unwrap();
    insert_enquiry(
        &p,
        &format!("e_md_other_{tag}"),
        &other,
        "New",
        None,
        Some(&ymd(-1)),
        None,
    )
    .await;

    let ids = |v: &serde_json::Value, key: &str| -> Vec<String> {
        v[key]["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| x["id"].as_str().unwrap().to_string())
            .collect()
    };

    // Sales: own + unassigned only.
    let (st, v) = call(
        &fx.app,
        staff("GET", "/api/analytics/my-day", &fx.token, None),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["scope"], "mine");
    assert_eq!(
        ids(&v, "followUpsDue"),
        vec![format!("e_md_{tag}_a"), format!("e_md_{tag}_b")],
        "{v}"
    );
    assert_eq!(v["followUpsDue"]["count"], 2);
    assert_eq!(
        ids(&v, "newEnquiries"),
        vec![format!("e_md_{tag}_g")],
        "{v}"
    );
    assert_eq!(
        ids(&v, "enquiriesExpiring"),
        vec![format!("e_md_{tag}_i")],
        "{v}"
    );
    assert_eq!(
        ids(&v, "quotesAwaitingReply"),
        vec![format!("q_md_{tag}_q1")],
        "{v}"
    );
    assert_eq!(
        v["quotesAwaitingReply"]["items"][0]["clientName"],
        "Acme Exports"
    );
    assert!(
        v["quotesAwaitingReply"]["items"][0]["daysWaiting"]
            .as_i64()
            .unwrap()
            >= 5
    );

    // Boss: the whole team, still only this workspace.
    let state = AppState::for_tests(p.clone());
    let btok = create_access_token(&state.auth, &boss, Some(t)).unwrap();
    let (st, v) = call(&fx.app, staff("GET", "/api/analytics/my-day", &btok, None)).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["scope"], "team");
    assert_eq!(v["followUpsDue"]["count"], 3, "{v}");
    assert_eq!(v["newEnquiries"]["count"], 2, "{v}");
    assert!(!ids(&v, "followUpsDue").contains(&format!("e_md_other_{tag}")));

    // Pricing has its own dashboard.
    let ptok = create_access_token(&state.auth, &pricer, Some(t)).unwrap();
    let (st, _) = call(&fx.app, staff("GET", "/api/analytics/my-day", &ptok, None)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
}
