pub mod accounting;
pub mod accounting_enqueue;
pub mod auth;
pub mod billing;
pub mod carrier_intel;
pub mod clients;
pub mod doc_extract;
pub mod enquiries;
pub mod enquiry_persist;
pub mod health;
pub mod import_jobs;
pub mod inbound_webhooks;
pub mod invoices;
pub mod json_util;
pub mod locations;
pub mod mfa;
pub mod oidc;
pub mod payments;
pub mod platform;
pub mod public_api;
pub mod quotations;
pub mod reports;
pub mod settings;
pub mod shell;
pub mod shipments;
pub mod spa_missing;
pub mod staff;
pub mod stubs;
pub mod users_analytics;

use crate::state::AppState;
use axum::Router;

pub fn router() -> Router<AppState> {
    Router::new()
        .merge(health::router())
        .merge(auth::router())
        .merge(mfa::router())
        .merge(oidc::router())
        .merge(shell::router())
        .merge(public_api::router())
        .merge(users_analytics::router())
        .merge(clients::router())
        .merge(enquiries::router())
        .merge(doc_extract::router())
        .merge(quotations::router())
        .merge(invoices::router())
        .merge(locations::router())
        .merge(shipments::router())
        .merge(settings::router())
        .merge(billing::router())
        .merge(payments::router())
        .merge(platform::router())
        .merge(import_jobs::router())
        .merge(accounting::router())
        .merge(reports::router())
        .merge(carrier_intel::router())
        .merge(inbound_webhooks::router())
        .merge(spa_missing::router())
        .merge(stubs::router())
}
