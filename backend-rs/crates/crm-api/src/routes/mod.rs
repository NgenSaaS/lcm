pub mod auth;
pub mod billing;
pub mod clients;
pub mod enquiries;
pub mod health;
pub mod import_jobs;
pub mod invoices;
pub mod platform;
pub mod quotations;
pub mod settings;
pub mod shipments;

use crate::state::AppState;
use axum::Router;

pub fn router() -> Router<AppState> {
    Router::new()
        .merge(health::router())
        .merge(auth::router())
        .merge(clients::router())
        .merge(enquiries::router())
        .merge(quotations::router())
        .merge(invoices::router())
        .merge(shipments::router())
        .merge(settings::router())
        .merge(billing::router())
        .merge(platform::router())
        .merge(import_jobs::router())
}
