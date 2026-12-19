//! SSH + SFTP connection built on `russh` (pure Rust, no OpenSSL / libssh2).
//!
//! The TypeScript `RemoteTransport` contract is deliberately narrow: `exec`,
//! `readFile`, `writeFile`, `ensureDirectory`, `statType`, `readdir`, `connect`
//! and `close`. This module implements exactly that contract and nothing else.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use russh::client::{self, Handle};
use russh::keys::{decode_secret_key, PrivateKeyWithHashAlg, PublicKeyOrCertificate};
use russh::{ChannelMsg, Disconnect};
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::StatusCode;
use serde::Deserialize;
use tokio::sync::{Mutex, Notify};

use crate::path::RemotePath;
use crate::protocol::shell_quote;

const DEFAULT_COMMAND_TIMEOUT_MS: u64 = 120_000;
const DEFAULT_CONNECT_TIMEOUT_SECS: u64 = 45;
const CONNECT_RETRY_DELAY_MS: u64 = 750;

#[derive(Debug, Clone, Deserialize)]
pub struct ConnectConfig {
    pub host: String,
    pub port: u16,
    pub username: String,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub private_key: Option<String>,
    #[serde(default)]
    pub passphrase: Option<String>,
    #[serde(default)]
    pub command_timeout_ms: Option<u64>,
}

impl ConnectConfig {
    pub fn validate(&self) -> Result<(), String> {
        if self.host.trim().is_empty() {
            return Err("remote_ssh.host is required".to_string());
        }
        if self.username.trim().is_empty() {
            return Err("remote_ssh.username is required".to_string());
        }
        if self.port == 0 {
            return Err("remote_ssh.port must be between 1 and 65535".to_string());
        }
        if self.private_key.is_none() && self.password.is_none() {
            return Err("remote_ssh requires either password or private_key".to_string());
        }
        Ok(())
    }

    pub fn command_timeout_ms(&self) -> u64 {
        self.command_timeout_ms
            .unwrap_or(DEFAULT_COMMAND_TIMEOUT_MS)
            .max(1)
    }
}

#[derive(Clone)]
pub struct Cancellation {
    inner: Arc<CancelInner>,
}

struct CancelInner {
    cancelled: AtomicBool,
    notify: Notify,
}

impl Cancellation {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(CancelInner {
                cancelled: AtomicBool::new(false),
                notify: Notify::new(),
            }),
        }
    }

    pub fn cancel(&self) {
        self.inner.cancelled.store(true, Ordering::SeqCst);
        self.inner.notify.notify_waiters();
    }

    pub fn is_cancelled(&self) -> bool {
        self.inner.cancelled.load(Ordering::SeqCst)
    }

    pub async fn cancelled(&self) {
        let notified = self.inner.notify.notified();
        tokio::pin!(notified);
        if self.is_cancelled() {
            return;
        }
        notified.await;
    }
}

impl Default for Cancellation {
    fn default() -> Self {
        Self::new()
    }
}

struct ClientHandler;

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        _server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        // Parity with the existing ssh2 transport: the desktop runtime does not
        // pass a host key verifier yet. Known-hosts pinning is a follow-up.
        Ok(true)
    }
}

pub struct Connection {
    handle: Arc<Handle<ClientHandler>>,
    sftp: Arc<Mutex<SftpSession>>,
    command_timeout_ms: u64,
}

struct OpenedConnection {
    handle: Arc<Handle<ClientHandler>>,
    sftp: SftpSession,
}

fn env_u64(name: &str, default: u64) -> u64 {
    std::env::var(name)
        .ok()
        .and_then(|value| value.trim().parse::<u64>().ok())
        .filter(|value| *value > 0)
        .unwrap_or(default)
}

impl Connection {
    pub async fn connect(config: &ConnectConfig) -> Result<Self, String> {
        config.validate()?;
        let timeout_secs = env_u64(
            "HB_SSH_CONNECT_TIMEOUT_MS",
            DEFAULT_CONNECT_TIMEOUT_SECS * 1000,
        )
        .div_ceil(1000)
        .max(1);
        let attempts = env_u64("HB_SSH_CONNECT_RETRIES", 2) as usize;

        let mut last_error: Option<String> = None;
        for attempt in 1..=attempts {
            match tokio::time::timeout(
                Duration::from_secs(timeout_secs),
                Self::connect_once(config),
            )
            .await
            {
                Ok(Ok(opened)) => {
                    return Ok(Self {
                        handle: opened.handle,
                        sftp: Arc::new(Mutex::new(opened.sftp)),
                        command_timeout_ms: config.command_timeout_ms(),
                    });
                }
                Ok(Err(error)) => {
                    last_error = Some(error);
                }
                Err(_) => {
                    last_error = Some(format!(
                        "Timed out while connecting to {}:{} after {}s.",
                        config.host, config.port, timeout_secs
                    ));
                }
            }
            if attempt < attempts {
                tokio::time::sleep(Duration::from_millis(CONNECT_RETRY_DELAY_MS)).await;
            }
        }
        Err(last_error.unwrap_or_else(|| "SSH connection failed.".to_string()))
    }

    async fn connect_once(config: &ConnectConfig) -> Result<OpenedConnection, String> {
        let ssh_config = Arc::new(client::Config {
            keepalive_interval: Some(Duration::from_secs(15)),
            keepalive_max: 4,
            ..Default::default()
        });
        let mut handle = client::connect(
            ssh_config,
            (config.host.as_str(), config.port),
            ClientHandler,
        )
        .await
        .map_err(|error| format!("SSH connect failed: {error}"))?;

        let authenticated = if let Some(private_key) = config.private_key.as_deref() {
            let normalized_key = private_key.replace("\r\n", "\n");
            let key_pair = decode_secret_key(&normalized_key, config.passphrase.as_deref())
                .map_err(|error| format!("SSH private key could not be decoded: {error}"))?;
            let rsa_hash = handle
                .best_supported_rsa_hash()
                .await
                .map_err(|error| format!("SSH key negotiation failed: {error}"))?
                .flatten();
            handle
                .authenticate_publickey(
                    config.username.clone(),
                    PrivateKeyWithHashAlg::new(Arc::new(key_pair), rsa_hash),
                )
                .await
                .map_err(|error| format!("SSH public-key authentication failed: {error}"))?
        } else {
            handle
                .authenticate_password(
                    config.username.clone(),
                    config.password.clone().unwrap_or_default(),
                )
                .await
                .map_err(|error| format!("SSH password authentication failed: {error}"))?
        };

        if !authenticated.success() {
            return Err(format!(
                "SSH authentication failed for {}@{}.",
                config.username, config.host
            ));
        }

        let channel = handle
            .channel_open_session()
            .await
            .map_err(|error| format!("SSH session channel failed: {error}"))?;
        channel
            .request_subsystem(true, "sftp")
            .await
            .map_err(|error| format!("SSH SFTP subsystem failed: {error}"))?;
        let sftp = SftpSession::new(channel.into_stream())
            .await
            .map_err(|error| format!("SFTP handshake failed: {error}"))?;

        Ok(OpenedConnection {
            handle: Arc::new(handle),
            sftp,
        })
    }

    pub async fn exec(
        &self,
        command: &str,
        cwd: Option<&RemotePath>,
        timeout_ms: Option<u64>,
        cancel: &Cancellation,
        on_data: &mut (dyn FnMut(&[u8]) + Send),
    ) -> Result<Option<i32>, String> {
        let timeout_ms = timeout_ms.unwrap_or(self.command_timeout_ms).max(1);
        let mut channel = self
            .handle
            .channel_open_session()
            .await
            .map_err(|error| format!("SSH channel open failed: {error}"))?;

        let wrapped = match cwd {
            Some(dir) => format!("cd {} && {}", shell_quote(dir.as_str()), command),
            None => command.to_string(),
        };
        let invocation = format!("bash -lc {}", shell_quote(&wrapped));
        channel
            .exec(true, invocation)
            .await
            .map_err(|error| format!("SSH exec failed: {error}"))?;

        let sleep = tokio::time::sleep(Duration::from_millis(timeout_ms));
        tokio::pin!(sleep);
        let mut exit_code: Option<i32> = None;

        loop {
            if cancel.is_cancelled() {
                let _ = channel.close().await;
                return Err("The remote command was cancelled.".to_string());
            }
            tokio::select! {
                _ = cancel.cancelled() => {
                    let _ = channel.close().await;
                    return Err("The remote command was cancelled.".to_string());
                }
                _ = &mut sleep => {
                    let _ = channel.close().await;
                    return Err(format!("The remote command exceeded {timeout_ms}ms."));
                }
                message = channel.wait() => {
                    match message {
                        Some(ChannelMsg::Data { data }) => {
                            on_data(&data);
                        }
                        Some(ChannelMsg::ExtendedData { data, .. }) => {
                            // stderr is surfaced as data too, matching SshRemoteTransport.
                            on_data(&data);
                        }
                        Some(ChannelMsg::ExitStatus { exit_status }) => {
                            exit_code = Some(exit_status as i32);
                        }
                        Some(ChannelMsg::Close) | None => break,
                        _ => {}
                    }
                }
            }
        }

        Ok(exit_code)
    }

    pub async fn read_file(&self, path: &RemotePath) -> Result<Vec<u8>, String> {
        let sftp = self.sftp.lock().await;
        sftp.read(path.as_str())
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn write_file(&self, path: &RemotePath, content: &[u8]) -> Result<(), String> {
        let sftp = self.sftp.lock().await;
        sftp.write(path.as_str(), content)
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn ensure_directory(&self, path: &RemotePath) -> Result<(), String> {
        let command = format!("mkdir -p {}", shell_quote(path.as_str()));
        let cancel = Cancellation::new();
        let result = self
            .exec(&command, None, None, &cancel, &mut |_| {})
            .await?;
        if result != Some(0) {
            return Err(format!(
                "Could not create directory {} on the host.",
                path.as_str()
            ));
        }
        Ok(())
    }

    pub async fn stat_type(&self, path: &RemotePath) -> Result<&'static str, String> {
        let sftp = self.sftp.lock().await;
        match sftp.metadata(path.as_str()).await {
            Ok(metadata) => {
                if metadata.is_dir() {
                    Ok("directory")
                } else {
                    Ok("file")
                }
            }
            Err(SftpError::Status(status)) if status.status_code == StatusCode::NoSuchFile => {
                Ok("missing")
            }
            Err(error) => Err(error.to_string()),
        }
    }

    pub async fn readdir(&self, path: &RemotePath) -> Result<Vec<String>, String> {
        let sftp = self.sftp.lock().await;
        let entries = sftp
            .read_dir(path.as_str())
            .await
            .map_err(|error| error.to_string())?;
        Ok(entries
            .map(|entry| entry.file_name().to_string())
            .filter(|name| name != "." && name != "..")
            .collect())
    }

    pub async fn close(&self) {
        let _ = self
            .handle
            .disconnect(Disconnect::ByApplication, "", "en")
            .await;
    }
}
