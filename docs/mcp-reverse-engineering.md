# Reverse Engineering with Ghidra (REA MCP)

MiraOS ships a **reverse-engineering skill** that drives the [REA (Reverse Engineer Anything)](https://github.com/morluto/rea) MCP server over Ghidra headless. It is **static and read-only** — the agent never executes the target, it analyzes the binary on disk.

## What you get

- **Session & import** — `rea.binary_session`, `rea.open_binary`, `rea.binary_overview`
- **Drill-down** — `rea.list_procedures`, `rea.list_strings`, `rea.search_strings`, `rea.xrefs`, `rea.procedure_pseudo_code`, `rea.procedure_assembly`, `rea.batch_decompile`
- **Editing (Linux/macOS P1+)** — `rea.set_address_name`, `rea.annotate_native_function`, `rea.define_native_data_types`
- **Comparison** — `rea.compare_functions`, `rea.export_evidence_bundle`, `rea.import_evidence_bundle`

On Windows, REA runs in **P0** (read-only): you can analyze and read, but not rename, comment, or otherwise mutate the Ghidra project database.

## Requirements

| Component | Minimum | Notes |
|-----------|---------|-------|
| Ghidra  | 12.2+   | `analyzeHeadless` ships with the install; no GUI required |
| JDK     | 25      | Temurin / Adoptium 25; set `JAVA_HOME` |
| Node    | 24+     | Runs `npx rea-agents mcp` |

Install the npm package:

```bash
npm install -g rea-agents
```

## Configuring the MCP server

Add the server to your workspace `workspace.yaml` (`mcp_registry.servers`):

```yaml
mcp_registry:
  servers:
    rea:
      type: local
      enabled: true
      command:
        - npx
        - '-y'
        - rea-agents
        - mcp
      environment:
        GHIDRA_INSTALL_DIR: /path/to/ghidra_12.2_PUBLIC   # Linux/macOS
        # GHIDRA_INSTALL_DIR: C:\path\to\ghidra_12.2_PUBLIC   # Windows
        JAVA_HOME: /path/to/jdk-25
        REA_GHIDRA_STARTUP_TIMEOUT_MS: '180000'
        REA_GHIDRA_DECOMPILE_TIMEOUT_SECONDS: '120'
        REA_GHIDRA_DECOMPILE_MAX_PAYLOAD_MIB: '32'
  allowlist:
    tool_ids:
      - rea.binary_session
      - rea.open_binary
      - rea.close_binary
      - rea.binary_overview
      - rea.analyze_function
      - rea.batch_decompile
      - rea.decompile_all
      - rea.list_procedures
      - rea.list_strings
      - rea.list_segments
      - rea.list_names
      - rea.read_bytes
      - rea.search_bytes
      - rea.search_strings
      - rea.search_procedures
      - rea.xrefs
      - rea.find_xrefs_to_name
      - rea.procedure_pseudo_code
      - rea.procedure_assembly
      - rea.procedure_callers
      - rea.procedure_callees
      - rea.procedure_info
      - rea.read_function_instructions
      - rea.compare_functions
      - rea.export_evidence_bundle
      - rea.import_evidence_bundle
      - rea.get_evidence_bundle
      # add more as needed — full catalog available via `npx rea-agents mcp list-tools`
```

> Omit `allowlist.tool_ids` (or set it to `[]`) to expose all 274 REA tools for a run. The 50+ above are the high-signal defaults; see the full catalog with:
>
> ```bash
> npx rea-agents mcp list-tools > rea-tools.txt
> ```

### Environment variables

| Variable | Purpose |
|----------|---------|
| `GHIDRA_INSTALL_DIR` | Path to a Ghidra 12.2+ distribution (not the JDK) |
| `JAVA_HOME` | JDK 25 home directory |
| `REA_GHIDRA_STARTUP_TIMEOUT_MS` | Max ms to wait for headless startup (default 180 000) |
| `REA_GHIDRA_DECOMPILE_TIMEOUT_SECONDS` | Per-decompile timeout (default 120) |
| `REA_GHIDRA_DECOMPILE_MAX_PAYLOAD_MIB` | Decompile output cap in MiB (default 32) |
| `REA_MCP_TOOL_CATALOG_PROFILE` | `full` (default, all 274 tools) or `hot-cold` (4 + discover) |

### Troubleshooting

```bash
# Verify the Ghidra + JDK handshake
npx rea-agents mcp doctor

# List available tools
npx rea-agents mcp list-tools
```

## Agent workflow (the skill)

The `reverse-engineering` skill teaches the agent to follow this order:

1. `rea.binary_session` — inspect provider availability
2. `rea.open_binary` — import the target (absolute path; first import runs analysis)
3. `rea.binary_overview` — architecture, entrypoints, counts **before** diving in
4. `rea.list_strings` + `rea.search_strings` — find UI/error/URL hints
5. `rea.list_procedures` + `rea.search_procedures` — locate functions by name
6. `rea.xrefs` — tie a string back to its callers
7. `rea.procedure_pseudo_code` / `rea.batch_decompile` — read the logic
8. `rea.close_binary` — release the Ghidra project

Always quote function addresses (`0x401a20`) in conclusions so the user can verify against the Ghidra project.
