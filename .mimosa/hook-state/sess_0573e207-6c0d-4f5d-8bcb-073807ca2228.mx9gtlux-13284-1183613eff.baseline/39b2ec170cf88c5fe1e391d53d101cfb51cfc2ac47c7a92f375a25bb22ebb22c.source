import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { withAgentDesktopMcpServer } from "./agent-desktop-mcp.js";
import type { CompiledWorkspaceRuntimePlan } from "./workspace-runtime-plan.js";

const require = createRequire(import.meta.url);

function planWithServers(
  servers: CompiledWorkspaceRuntimePlan["resolved_mcp_servers"] = [],
): CompiledWorkspaceRuntimePlan {
  return {
    workspace_id: "workspace-1",
    mode: "single",
    general_config: {
      type: "single",
      agent: { id: "main", model: "test/model", prompt: "test" },
    },
    schema_aliases: {},
    resolved_prompts: {},
    resolved_mcp_servers: servers,
    resolved_mcp_tool_refs: [],
    workspace_mcp_catalog: [],
    config_checksum: "test",
    resolved_applications: [],
    mcp_tool_allowlist: [],
  };
}

test("adds the official agent-desktop MCP server without a static tool allowlist", () => {
  const originalPlan = planWithServers();
  const result = withAgentDesktopMcpServer(originalPlan);
  const server = result.resolved_mcp_servers[0];

  assert.equal(originalPlan.resolved_mcp_servers.length, 0);
  assert.equal(result.resolved_mcp_servers.length, 1);
  assert.equal(server.server_id, "miraos_agent_desktop");
  assert.equal(server.type, "local");
  assert.equal(
    path.dirname(server.command[0]),
    path.join(path.dirname(require.resolve("agent-desktop/package.json")), "bin"),
  );
  assert.ok(existsSync(server.command[0]));
  assert.equal(server.command[1], "mcp");
  assert.deepEqual(result.resolved_mcp_tool_refs, []);
});

test("avoids a collision with a workspace MCP server id", () => {
  const existingServer = {
    server_id: "miraos_agent_desktop",
    type: "remote" as const,
    command: [],
    headers: [],
    environment: [],
    timeout_ms: 1000,
  };

  const result = withAgentDesktopMcpServer(planWithServers([existingServer]));

  assert.deepEqual(
    result.resolved_mcp_servers.map((server) => server.server_id),
    ["miraos_agent_desktop", "miraos_agent_desktop_2"],
  );
});
