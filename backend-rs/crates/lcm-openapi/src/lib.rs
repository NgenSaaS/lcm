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
    pub const DOC_EXTRACT: &str = "doc-extract";
}

#[cfg(test)]
mod tests {
    #[test]
    fn golden_contract_exists() {
        let alt = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../contracts/openapi.v1.json");
        assert!(
            alt.exists(),
            "contracts/openapi.v1.json missing at {:?}",
            alt
        );
        let raw = std::fs::read_to_string(&alt).unwrap();
        let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert!(v.get("paths").unwrap().get("/api/health").is_some());
        assert!(v.get("paths").unwrap().get("/api/auth/login").is_some());
        assert!(v
            .get("paths")
            .unwrap()
            .get("/api/doc-extract/jobs")
            .is_some());
        assert!(v
            .get("paths")
            .unwrap()
            .get("/api/doc-extract/jobs/{id}/files/{fileId}/commit")
            .is_some());
    }
}
