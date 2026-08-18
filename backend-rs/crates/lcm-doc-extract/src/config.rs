use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct ExtractConfig {
    pub llm_enabled: bool,
    pub api_url: String,
    pub api_key: String,
    pub model: String,
    pub timeout_secs: u64,
    pub max_pages: u32,
    pub text_density_min: usize,
    pub max_uncompressed_bytes: u64,
    pub max_zip_entries: usize,
    pub raster_cmd: String,
}

impl ExtractConfig {
    pub fn from_env() -> Self {
        let api_url = std::env::var("INBOUND_LLM_API_URL")
            .or_else(|_| std::env::var("AI_DOC_EXTRACT_API_URL"))
            .unwrap_or_default();
        let enabled_flag = std::env::var("INBOUND_LLM_ENABLED")
            .or_else(|_| std::env::var("AI_DOC_EXTRACT_ENABLED"))
            .unwrap_or_else(|_| "false".into());
        let enabled = matches!(
            enabled_flag.to_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        ) && !api_url.trim().is_empty();
        Self {
            llm_enabled: enabled,
            api_url,
            api_key: std::env::var("INBOUND_LLM_API_KEY")
                .or_else(|_| std::env::var("AI_DOC_EXTRACT_API_KEY"))
                .unwrap_or_default(),
            model: std::env::var("INBOUND_LLM_MODEL")
                .or_else(|_| std::env::var("AI_DOC_EXTRACT_MODEL"))
                .unwrap_or_else(|_| "gpt-4o-mini".into()),
            timeout_secs: std::env::var("DOC_EXTRACT_LLM_TIMEOUT_SECS")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(25),
            max_pages: std::env::var("DOC_EXTRACT_MAX_PAGES")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(3),
            text_density_min: std::env::var("DOC_EXTRACT_TEXT_DENSITY_MIN")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(200),
            max_uncompressed_bytes: std::env::var("DOC_EXTRACT_MAX_UNCOMPRESSED_BYTES")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(150 * 1024 * 1024),
            max_zip_entries: std::env::var("DOC_EXTRACT_MAX_ZIP_ENTRIES")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(40),
            raster_cmd: std::env::var("DOC_EXTRACT_PDF_RASTER_CMD")
                .unwrap_or_else(|_| "pdftoppm".into()),
        }
    }
}

pub fn uploads_root() -> PathBuf {
    PathBuf::from(
        std::env::var("DOC_EXTRACT_UPLOAD_DIR")
            .unwrap_or_else(|_| "/app/uploads/doc-extract".into()),
    )
}
