//! Hybrid document extract: ZIP sandbox, PDF text, vision LLM, job processor.

mod config;
mod extract;
mod llm;
mod process;
mod zip_sandbox;

pub use config::{uploads_root, ExtractConfig};
pub use extract::{
    classify_document, extract_bytes, extract_bytes_with, outcome_from_llm, ExtractOutcome,
};
pub use llm::{
    default_fixture_json, llm_client_from_config, parse_llm_json_content, FakeLlm, HttpLlm,
    LlmClient,
};
pub use process::{
    any_low_confidence, file_json, job_json, load_job_files, process_job, process_job_with,
    FileRow, JobRow, LOW_CONFIDENCE,
};
pub use zip_sandbox::{safe_unzip, UnzippedEntry, ZipSandboxError};

pub const MAX_SYNC_FILES: usize = 3;
pub const ALLOWED_EXTS: &[&str] = &["pdf", "png", "jpg", "jpeg", "webp", "zip"];

/// Dual-path routing: ZIP or more than [`MAX_SYNC_FILES`] loose files go async (HTTP 202).
pub fn should_run_async(file_count: usize, had_zip: bool) -> bool {
    had_zip || file_count > MAX_SYNC_FILES
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn async_threshold() {
        assert!(!should_run_async(1, false));
        assert!(!should_run_async(2, false));
        assert!(!should_run_async(3, false));
        assert!(should_run_async(4, false));
        assert!(should_run_async(1, true));
        assert!(should_run_async(2, true));
    }
}
