import { createRequire } from "node:module";
import path from "node:path";

import type { CompiledWorkspaceRuntimePlan } from "./workspace-runtime-plan.js";

const require = createRequire(import.meta.url);
const AGENT_DESKTOP_SERVER_ID = "miraos_agent_desktop";

export function withAgentDesktopMcpServer(
  plan: CompiledWorkspaceRuntimePlan,
): CompiledWorkspaceRuntimePlan {
  const packageJsonPath = require.resolve("agent-desktop/package.json");
  const binDir = path.join(path.dirname(packageJsonPath), "bin");
  const platformModule = require(
    path.join(path.dirname(packageJsonPath), "lib", "platform.js"),
  ) as {
    resolve(
      platform: string,
      architecture: string,
    ): { binaryName: string; released: boolean } | undefined;
  };
  const platformBuild = platformModule.resolve(process.platform, process.arch);
  if (!platformBuild?.released) {
    throw new Error(
      `agent-desktop has no released binary for ${process.platform}-${process.arch}`,
    );
  }
  const executablePath = path.join(binDir, platformBuild.binaryName);
  const usedServerIds = new Set(plan.resolved_mcp_servers.map((server) => server.server_id));

  let serverId = AGENT_DESKTOP_SERVER_ID;
  for (let suffix = 2; usedServerIds.has(serverId); suffix += 1) {
    serverId = `${AGENT_DESKTOP_SERVER_ID}_${suffix}`;
  }

  return {
    ...plan,
    resolved_mcp_servers: [
      ...plan.resolved_mcp_servers,
      {
        server_id: serverId,
        type: "local",
        command: [executablePath, "mcp"],
        headers: [],
        environment: [],
        timeout_ms: 30_000,
      },
    ],
  };
}
