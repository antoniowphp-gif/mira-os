//! JSON-RPC-ish protocol shared with the TypeScript transport client.
//!
//! One JSON object per line on stdin/stdout. Requests carry a numeric `id`;
//! `exec_data` notifications stream stdout/stderr chunks as base64 while the
//! final response carries only the exit code. A `cancel` notification asks the
//! server to stop an in-flight request.

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Deserialize)]
pub struct Incoming {
    #[serde(default)]
    pub id: Option<Value>,
    pub method: String,
    #[serde(default)]
    pub params: Value,
}

#[derive(Debug, Clone, Serialize)]
pub struct RpcSuccess {
    pub jsonrpc: &'static str,
    pub id: Value,
    pub result: Value,
}

#[derive(Debug, Clone, Serialize)]
pub struct RpcFailure {
    pub jsonrpc: &'static str,
    pub id: Value,
    pub error: RpcErrorBody,
}

#[derive(Debug, Clone, Serialize)]
pub struct RpcErrorBody {
    pub code: i32,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct RpcError {
    pub code: i32,
    pub message: String,
}

impl RpcError {
    pub fn invalid_params(message: impl Into<String>) -> Self {
        Self {
            code: -32602,
            message: message.into(),
        }
    }

    pub fn method_not_found(method: &str) -> Self {
        Self {
            code: -32601,
            message: format!("Method not found: {method}"),
        }
    }

    pub fn server(message: impl Into<String>) -> Self {
        Self {
            code: -32000,
            message: message.into(),
        }
    }
}

impl From<String> for RpcError {
    fn from(message: String) -> Self {
        Self::server(message)
    }
}

impl From<&str> for RpcError {
    fn from(message: &str) -> Self {
        Self::server(message.to_string())
    }
}

/// POSIX single-quote escaping, byte-for-byte compatible with
/// `shellQuote` in `runtime/harness-host/src/remote-tool-operations.ts`.
pub fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shell_quote_matches_typescript_contract() {
        assert_eq!(shell_quote("/tmp/a b"), "'/tmp/a b'");
        assert_eq!(shell_quote("/tmp/it's"), "'/tmp/it'\\''s'");
        assert_eq!(shell_quote(""), "''");
    }

    #[test]
    fn parses_request_and_notification() {
        let req: Incoming =
            serde_json::from_str(r#"{"jsonrpc":"2.0","id":7,"method":"exec","params":{}}"#)
                .unwrap();
        assert_eq!(req.id, Some(Value::from(7)));
        assert_eq!(req.method, "exec");

        let note: Incoming = serde_json::from_str(
            r#"{"jsonrpc":"2.0","method":"cancel","params":{"request_id":7}}"#,
        )
        .unwrap();
        assert!(note.id.is_none());
        assert_eq!(note.method, "cancel");
    }
}
