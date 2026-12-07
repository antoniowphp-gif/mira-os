import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { Plug, Search } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  API_ANYTHING_SITES,
  applyApiAnythingConfig,
  readApiAnythingConfig,
  siteHost,
  writeApiAnythingConfig,
  type ApiAnythingConfig,
  type ApiAnythingSite,
} from "@/lib/apiAnything";

const siteId = (site: ApiAnythingSite) => site.name;

/**
 * Channels › site connectors: per-site cards for the bundled api-anything MCP
 * server (115 public sites, 348 read operations). Enabling a card adds the site
 * to the server's `--sites` list, which exposes each of its operations as a tool
 * of its own; the generic `call_operation` tool can still reach every bundled
 * site, because api-anything has no per-site disable flag.
 *
 * Choices are local UI state (localStorage) pushed to Electron main, which writes
 * the workspace.yaml mcp_registry entry. Nothing leaves the machine.
 */
export function ApiAnythingCards() {
  const [config, setConfig] = useState<ApiAnythingConfig>(() =>
    readApiAnythingConfig(),
  );
  const [query, setQuery] = useState("");
  const [busySite, setBusySite] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const commit = useCallback(async (next: ApiAnythingConfig) => {
    setConfig(next);
    writeApiAnythingConfig(next);
    const result = await applyApiAnythingConfig(next);
    setError(result.ok ? null : (result.detail ?? "Couldn't update the server."));
    return result.ok;
  }, []);

  const enabledSites = useMemo(() => new Set(config.sites), [config.sites]);

  // Self-heal on mount: if the user had it enabled, re-apply so a reinstall or a
  // freshly recreated workspace.yaml gets the server entry back without a click.
  useEffect(() => {
    const initial = readApiAnythingConfig();
    if (initial.enabled) {
      void applyApiAnythingConfig(initial);
    }
  }, []);

  const toggleMaster = useCallback(
    async (enabled: boolean) => {
      const ok = await commit({ ...config, enabled });
      if (ok && enabled) {
        toast.success("api-anything connected", {
          description:
            "Its tools appear in the agent on your next message.",
        });
      }
    },
    [commit, config],
  );

  const toggleSite = useCallback(
    async (site: ApiAnythingSite) => {
      const id = siteId(site);
      const on = enabledSites.has(id);
      const sites = on
        ? config.sites.filter((existing) => existing !== id)
        : [...config.sites, id];
      setBusySite(id);
      try {
        await commit({ ...config, enabled: config.enabled || !on, sites });
      } finally {
        setBusySite(null);
      }
    },
    [commit, config, enabledSites],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...API_ANYTHING_SITES].sort((a, b) =>
      a.displayName.localeCompare(b.displayName),
    );
    if (!q) {
      return sorted;
    }
    return sorted.filter((site) =>
      [site.displayName, site.name, site.description, siteHost(site.baseUrl)].some(
        (field) => field.toLowerCase().includes(q),
      ),
    );
  }, [query]);

  const toggles: {
    key: "allowWrites" | "allowLearn";
    label: string;
    hint: string;
  }[] = [
    {
      key: "allowWrites",
      label: "Allow write operations",
      hint: "Exposes call_write_operation — POST/PUT/DELETE against the enabled sites.",
    },
    {
      key: "allowLearn",
      label: "Allow learning new sites",
      hint: "Exposes learn_site, which drives a local browser to learn a site's requests.",
    },
  ];

  return (
    <div className="grid gap-2.5">
      <SettingsCard>
        <div className="flex items-start gap-3 px-4 py-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-background">
            <Plug className="size-4 text-muted-foreground" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">api-anything</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {API_ANYTHING_SITES.length} public sites ·{" "}
              {API_ANYTHING_SITES.reduce(
                (sum, site) => sum + site.operations.length,
                0,
              )}{" "}
              known operations. Runs locally — no account, no key.
            </p>
          </div>
          <Switch
            aria-label="Enable api-anything"
            checked={config.enabled}
            onCheckedChange={(enabled) => void toggleMaster(enabled)}
          />
        </div>

        {config.enabled ? (
          <>
            <div className="flex items-center gap-2 px-4 py-2.5">
              <Search className="size-3.5 shrink-0 text-muted-foreground" />
              <Input
                aria-label="Search sites"
                className="h-7 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search sites — news, travel, docs, shops…"
                value={query}
              />
              <span className="shrink-0 text-xs text-muted-foreground">
                {config.sites.length} on
              </span>
            </div>
            <div className="max-h-[380px] overflow-y-auto px-4 py-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {filtered.map((site) => {
                  const id = siteId(site);
                  const on = enabledSites.has(id);
                  const ops = site.operations.length;
                  return (
                    <div
                      className={cn(
                        "flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors",
                        on
                          ? "border-foreground/20 bg-accent"
                          : "border-border bg-background",
                      )}
                      key={id}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">
                          {site.displayName}
                        </p>
                        <p
                          className="truncate text-xs text-muted-foreground"
                          title={site.description}
                        >
                          {siteHost(site.baseUrl)} · {ops}{" "}
                          {ops === 1 ? "operation" : "operations"}
                        </p>
                      </div>
                      <Switch
                        aria-label={`Expose ${site.displayName} operations as tools`}
                        checked={on}
                        disabled={busySite === id}
                        onCheckedChange={() => void toggleSite(site)}
                      />
                    </div>
                  );
                })}
              </div>
              {filtered.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No site matches “{query.trim()}”.
                </p>
              ) : null}
            </div>

            {toggles.map((toggle) => (
              <div
                className="flex items-start gap-3 px-4 py-3"
                key={toggle.key}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">
                    {toggle.label}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {toggle.hint}
                  </p>
                </div>
                <Switch
                  aria-label={toggle.label}
                  checked={config[toggle.key]}
                  onCheckedChange={(checked) =>
                    void commit({ ...config, [toggle.key]: checked })
                  }
                />
              </div>
            ))}

            <div className="flex items-center justify-between gap-3 px-4 py-2.5">
              <p className="text-xs text-muted-foreground">
                Changes apply to the agent on your next message.
              </p>
              <Button
                onClick={() => void commit(config)}
                size="sm"
                type="button"
                variant="ghost"
              >
                Re-apply
              </Button>
            </div>
          </>
        ) : null}

        {error ? (
          <div className="px-4 py-2.5 text-xs text-destructive" role="alert">
            {error}
          </div>
        ) : null}
      </SettingsCard>
    </div>
  );
}
