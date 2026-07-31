//! Shared OpenAPI tag helpers and contract path constants.

pub const GOLDEN_CONTRACT_PATH: &str = "contracts/openapi.v1.json";

pub mod tags {
    pub const HEALTH: &str = "health";
    pub const AUTH: &str = "auth";
    pub const CLIENTS: &str = "clients";
    pub const ENQUIRIES: &str = "enquiries";
    pub const QUOTATIONS: &str = "quotations";
    pub const INVOICES: &str = "invoices";
    pub const SHIPMENTS: &str = "shipments";
    pub const PORTAL: &str = "portal";
    pub const BILLING: &str = "billing";
    pub const PLATFORM: &str = "platform";
    pub const SETTINGS: &str = "settings";
    pub const IMPORT: &str = "import-jobs";
}
