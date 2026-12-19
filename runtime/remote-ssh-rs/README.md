# miraos-remote-transport

Rust SSH/SFTP sidecar for remote SSH workspaces in MiraOS. This is the first
slice of the gradual Rust port: it owns the transport boundary and keeps the
agent/harness/UI in TypeScript.

## Why it exists

The Node `ssh2` transport is being replaced incrementally. The sidecar speaks
the same narrow contract (`connect`, `exec`, `read_file`, `write_file`,
`ensure_directory`, `stat_type`, `readdir`, `close`) over newline-delimited
JSON-RPC on stdin/stdout.

Remote paths are wrapped in a `RemotePath` newtype (`src/path.rs`) that only
accepts absolute POSIX paths. This crate never imports `std::fs`, so a remote
VPS path can never resolve to `C:\root` / `C:\home2` on Windows.

## Protocol

One JSON object per line on stdin/stdout. Credentials are sent in the `connect`
request, never in argv, so they do not appear in process listings.

```json
{"jsonrpc":"2.0","id":1,"method":"connect","params":{"host":"...","port":22,"username":"root","private_key":"..."}}
{"jsonrpc":"2.0","id":2,"method":"exec","params":{"command":"ls","cwd":"/root","timeout_ms":120000}}
{"jsonrpc":"2.0","method":"exec_data","params":{"request_id":2,"data_base64":"..."}}
{"jsonrpc":"2.0","method":"cancel","params":{"request_id":2}}
```

## Build & test

```bash
cargo test --manifest-path runtime/remote-ssh-rs/Cargo.toml
cargo build --release --manifest-path runtime/remote-ssh-rs/Cargo.toml
```

## Opt-in in the runtime

The default transport is still the mature `ssh2` implementation. To try the
sidecar:

```bash
export MIRAOS_REMOTE_TRANSPORT=rust
export MIRAOS_REMOTE_TRANSPORT_BIN=/absolute/path/to/miraos-remote-transport
```

If `MIRAOS_REMOTE_TRANSPORT=rust` is set but the binary is not found, the
runtime falls back to `ssh2` with a warning. Set
`MIRAOS_REMOTE_TRANSPORT_STRICT=1` to fail instead.
