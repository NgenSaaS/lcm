//! Re-export: enquiry column persistence lives in the shared `lcm-enquiry` domain crate so
//! crm-api handlers, enquiry-draft approval and the auto-approval worker share one code path.
pub use lcm_enquiry::persist::*;
