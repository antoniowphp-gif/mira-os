//! `miraos-remote-transport` — Rust SSH/SFTP sidecar for MiraOS.
//!
//! It speaks newline-delimited JSON-RPC over stdin/stdout and is spawned by
//! `RustRemoteTransport` in `runtime/harness-host/src/rust-remote-transport.ts`.
//! Credentials arrive in the `connect` request over stdin, never argv, so they
//! do not appear in process listings.

mod connection;
mod path;
mod protocol;

use std::collections::HashMap;
use std::sync::Arc;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, Mutex, RwLock};

use connection::{Cancellation, ConnectConfig, Connection};
use path::RemotePath;
use protocol::{Incoming, RpcError, RpcErrorBody, RpcFailure, RpcSuccess};

struct ServerState {
    connection: RwLock<Option<Arc<Connection>>>,
    cancellations: Mutex<HashMap<String, Cancellation>>,
}

impl ServerState {
    fn new() -> Self {
        Self {
            connection: RwLock::new(None),
            cancellations: Mutex::new(HashMap::new()),
        }
    }

    async fn set_connection(&self, connection: Arc<Connection>) {
        let previous = self.connection.write().await.replace(connection);
        if let Some(previous) = previous {
            previous.close().await;
        }
    }

    async fn connection(&self) -> Result<Arc<Connection>, RpcError> {
        self.connection
            .read()
            .await
            .clone()
            .ok_or_else(|| RpcError::server("The SSH connection is not open."))
    }

    async fn close(&self) {
        let previous = self.connection.write().await.take();
        if let Some(connection) = previous {
            connection.close().await;
        }
    }

    async fn register_cancellation(&self, key: String) -> Cancellation {
        let cancellation = Cancellation::new();
        self.cancellations
            .lock()
            .await
            .insert(key, cancellation.clone());
        cancellation
    }

    async fn remove_cancellation(&self, key: &str) {
        self.cancellations.lock().await.remove(key);
    }

    async fn cancel(&self, key: &str) {
        if let Some(cancellation) = self.cancellations.lock().await.get(key) {
            cancellation.cancel();
        }
    }
}

fn id_key(id: &Value) -> String {
    match id {
        Value::String(value) => value.clone(),
        other => other.to_string(),
    }
}

fn send_json(tx: &mpsc::UnboundedSender<String>, value: &Value) {
    if let Ok(line) = serde_json::to_string(value) {
        let _ = tx.send(line);
    }
}

fn parse_params<T: for<'de> Deserialize<'de>>(params: Value) -> Result<T, RpcError> {
    serde_json::from_value(params).map_err(|error| RpcError::invalid_params(error.to_string()))
}

#[derive(Deserialize)]
struct PathParams {
    path: String,
}

#[derive(Deserialize)]
struct WriteFileParams {
    path: String,
    data_base64: String,
}

#[derive(Deserialize)]
struct ExecParams {
    command: String,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    timeout_ms: Option<u64>,
}

#[derive(Deserialize)]
struct CancelParams {
    request_id: Value,
}

fn parse_remote_path(raw: &str) -> Result<RemotePath, RpcError> {
    RemotePath::parse(raw).map_err(|error| RpcError::invalid_params(error.to_string()))
}

async fn dispatch(
    state: Arc<ServerState>,
    request_id: Value,
    method: String,
    params: Value,
    tx: mpsc::UnboundedSender<String>,
) -> Result<Value, RpcError> {
    match method.as_str() {
        "connect" => {
            let config: ConnectConfig = parse_params(params)?;
            let connection = Connection::connect(&config)
                .await
                .map_err(RpcError::server)?;
            state.set_connection(Arc::new(connection)).await;
            Ok(json!(true))
        }
        "close" => {
            state.close().await;
            Ok(json!(true))
        }
        "exec" => {
            let params: ExecParams = parse_params(params)?;
            let connection = state.connection().await?;
            let cwd = match params.cwd.as_deref() {
                Some(raw) => Some(parse_remote_path(raw)?),
                None => None,
            };
            let key = id_key(&request_id);
            let cancellation = state.register_cancellation(key.clone()).await;
            let streaming_id = request_id.clone();
            let streaming_tx = tx.clone();
            let mut on_data = |bytes: &[u8]| {
                if bytes.is_empty() {
                    return;
                }
                send_json(
                    &streaming_tx,
                    &json!({
                        "jsonrpc": "2.0",
                        "method": "exec_data",
                        "params": {
                            "request_id": streaming_id,
                            "data_base64": BASE64.encode(bytes),
                        }
                    }),
                );
            };
            let result = connection
                .exec(
                    &params.command,
                    cwd.as_ref(),
                    params.timeout_ms,
                    &cancellation,
                    &mut on_data,
                )
                .await;
            state.remove_cancellation(&key).await;
            let exit_code = result.map_err(RpcError::server)?;
            Ok(json!({ "exit_code": exit_code }))
        }
        "read_file" => {
            let params: PathParams = parse_params(params)?;
            let path = parse_remote_path(&params.path)?;
            let connection = state.connection().await?;
            let bytes = connection
                .read_file(&path)
                .await
                .map_err(RpcError::server)?;
            Ok(json!({ "data_base64": BASE64.encode(bytes) }))
        }
        "write_file" => {
            let params: WriteFileParams = parse_params(params)?;
            let path = parse_remote_path(&params.path)?;
            let bytes = BASE64.decode(&params.data_base64).map_err(|error| {
                RpcError::invalid_params(format!("invalid data_base64: {error}"))
            })?;
            let connection = state.connection().await?;
            connection
                .write_file(&path, &bytes)
                .await
                .map_err(RpcError::server)?;
            Ok(json!(true))
        }
        "ensure_directory" => {
            let params: PathParams = parse_params(params)?;
            let path = parse_remote_path(&params.path)?;
            let connection = state.connection().await?;
            connection
                .ensure_directory(&path)
                .await
                .map_err(RpcError::server)?;
            Ok(json!(true))
        }
        "stat_type" => {
            let params: PathParams = parse_params(params)?;
            let path = parse_remote_path(&params.path)?;
            let connection = state.connection().await?;
            let kind = connection
                .stat_type(&path)
                .await
                .map_err(RpcError::server)?;
            Ok(json!(kind))
        }
        "readdir" => {
            let params: PathParams = parse_params(params)?;
            let path = parse_remote_path(&params.path)?;
            let connection = state.connection().await?;
            let entries = connection.readdir(&path).await.map_err(RpcError::server)?;
            Ok(json!({ "entries": entries }))
        }
        other => Err(RpcError::method_not_found(other)),
    }
}

async fn writer_loop(mut rx: mpsc::UnboundedReceiver<String>) {
    let mut stdout = tokio::io::stdout();
    while let Some(line) = rx.recv().await {
        if stdout.write_all(line.as_bytes()).await.is_err() {
            break;
        }
        if stdout.write_all(b"\n").await.is_err() {
            break;
        }
        if stdout.flush().await.is_err() {
            break;
        }
    }
}

#[tokio::main]
async fn main() {
    if std::env::args().any(|arg| arg == "--version") {
        println!("miraos-remote-transport {}", env!("CARGO_PKG_VERSION"));
        return;
    }

    let state = Arc::new(ServerState::new());
    let (tx, rx) = mpsc::unbounded_channel::<String>();
    tokio::spawn(writer_loop(rx));

    let stdin = tokio::io::stdin();
    let mut lines = BufReader::new(stdin).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let incoming: Incoming = match serde_json::from_str(trimmed) {
            Ok(incoming) => incoming,
            Err(error) => {
                send_json(
                    &tx,
                    &serde_json::to_value(RpcFailure {
                        jsonrpc: "2.0",
                        id: Value::Null,
                        error: RpcErrorBody {
                            code: -32700,
                            message: format!("Parse error: {error}"),
                        },
                    })
                    .unwrap(),
                );
                continue;
            }
        };

        if incoming.method == "cancel" {
            match serde_json::from_value::<CancelParams>(incoming.params) {
                Ok(params) => {
                    let key = id_key(&params.request_id);
                    let state = state.clone();
                    tokio::spawn(async move {
                        state.cancel(&key).await;
                    });
                }
                Err(error) => {
                    eprintln!("[miraos-remote-transport] invalid cancel params: {error}");
                }
            }
            continue;
        }

        let Some(request_id) = incoming.id else {
            // Notifications other than cancel are ignored.
            continue;
        };
        let state = state.clone();
        let tx = tx.clone();
        tokio::spawn(async move {
            let outcome = dispatch(
                state,
                request_id.clone(),
                incoming.method,
                incoming.params,
                tx.clone(),
            )
            .await;
            let response = match outcome {
                Ok(result) => serde_json::to_value(RpcSuccess {
                    jsonrpc: "2.0",
                    id: request_id,
                    result,
                })
                .unwrap(),
                Err(error) => serde_json::to_value(RpcFailure {
                    jsonrpc: "2.0",
                    id: request_id,
                    error: RpcErrorBody {
                        code: error.code,
                        message: error.message,
                    },
                })
                .unwrap(),
            };
            send_json(&tx, &response);
        });
    }

    state.close().await;
}
