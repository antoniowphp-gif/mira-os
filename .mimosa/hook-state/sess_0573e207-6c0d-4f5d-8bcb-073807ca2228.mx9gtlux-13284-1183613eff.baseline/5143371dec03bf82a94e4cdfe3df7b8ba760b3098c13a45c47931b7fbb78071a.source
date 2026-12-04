import { atom, useAtom } from "jotai";
import { useCallback } from "react";
import {
  installMcp,
  listMcpCatalog,
  type McpCatalogEntry,
  readInstalledMcpCatalog,
  syncInstalledMcps,
  uninstallMcp,
} from "@/lib/mcpMarketplace";

// Shared MCP-server catalog: the available servers plus this machine's local install
// state. Mirrors useMiraAppCatalog, but MCP install state (and credentials) live ONLY in
// localStorage — never on the backend — so the catalog's `installed` flag is derived
// locally and refresh re-syncs the resolved configs to the Electron main process.
const mcpCatalogAtom = atom<McpCatalogEntry[]>([]);
const mcpCatalogErrorAtom = atom<string | null>(null);

export function useMcpCatalog() {
  const [catalog, setCatalog] = useAtom(mcpCatalogAtom);
  const [error, setError] = useAtom(mcpCatalogErrorAtom);

  const refresh = useCallback(async (search?: string) => {
    let next: McpCatalogEntry[];
    try {
      next = await listMcpCatalog(search);
      setError(null);
    } catch (reason) {
      next = readInstalledMcpCatalog();
      setError(
        reason instanceof Error ? reason.message : String(reason),
      );
      setCatalog(next);
      return;
    }
    setCatalog(next);
    // Keep main in sync with what's installed (covers app restart) so its per-turn
    // re-attach refreshes the MiraOS session bearer for hosted servers.
    await syncInstalledMcps(next);
  }, [setCatalog, setError]);

  const install = useCallback(
    async (
      entry: McpCatalogEntry,
      values: Record<string, string>,
      ownerAppId?: string,
    ) => {
      await installMcp(entry, values, ownerAppId);
      await refresh();
    },
    [refresh],
  );

  const uninstall = useCallback(
    async (id: string) => {
      await uninstallMcp(id);
      await refresh();
    },
    [refresh],
  );

  return { catalog, error, refresh, install, uninstall };
}
