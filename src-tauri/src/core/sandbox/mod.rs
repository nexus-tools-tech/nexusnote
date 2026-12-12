mod policy;
mod validate;

pub use policy::{check_read_policy, check_write_policy, PolicyViolation};
pub use validate::{resolve_path, resolve_read_path, resolve_write_path};

use std::sync::Mutex;

/// Current workspace root for agent file operations (set by frontend).
#[derive(Default)]
pub struct WorkspaceRoot {
    inner: Mutex<Option<String>>,
}

impl WorkspaceRoot {
    pub fn set(&self, root: Option<String>) {
        tracing::info!(
            target: "sandbox",
            "workspace root updated: configured={}",
            root.as_ref().map(|r| !r.trim().is_empty()).unwrap_or(false)
        );
        *self.inner.lock().unwrap() = root;
    }

    pub fn get(&self) -> Option<String> {
        self.inner.lock().unwrap().clone()
    }
}
