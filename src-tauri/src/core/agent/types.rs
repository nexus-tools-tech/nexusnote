use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentToolRequest {
    pub tool: String,
    pub arguments: Value,
    pub session_id: Option<String>,
    pub shell_enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentToolResponse {
    pub ok: bool,
    pub result: Value,
    pub error: Option<String>,
    pub truncated: bool,
}

pub const MAX_OUTPUT_CHARS: usize = 50_000;
pub const MAX_OUTPUT_LINES: usize = 2000;
