import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SettingsCard, SettingsSection } from "@/components/settings";

type RuntimeDocument = {
  providers?: Record<string, Record<string, unknown>>;
  models?: Record<string, Record<string, unknown>>;
  runtime?: Record<string, unknown>;
};

/**
 * The fork's default inference host. It speaks the OpenAI wire format, so the
 * generic `openai_compatible` provider path applies — the user only supplies a
 * key. Kept overridable in the form so self-hosted/other hosts still work.
 */
const DEFAULT_PROVIDER_ID = "hostclube";
const DEFAULT_PROVIDER_HOST = "https://ia.hostclube.com/v1";

export function LocalProviderSettingsPanel() {
  // Not `openai_direct`: that id is on the retired managed-provider list, and
  // reusing it makes the saved provider ambiguous to the runtime's catalog
  // projection.
  const [providerId, setProviderId] = useState(DEFAULT_PROVIDER_ID);
  const [modelId, setModelId] = useState("");
  const [baseUrl, setBaseUrl] = useState(DEFAULT_PROVIDER_HOST);
  const [apiKey, setApiKey] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Ask the provider for its own catalogue instead of making the user type model
  // ids by hand. Runs on demand (the button) and once on open for an already
  // configured provider, so returning users see their models immediately.
  const loadModels = useCallback(
    async (host: string, key: string, options?: { quiet?: boolean }) => {
      if (!host.trim()) {
        if (!options?.quiet) {
          setError("Enter the provider API host first.");
        }
        return;
      }
      setLoadingModels(true);
      if (!options?.quiet) {
        setError("");
      }
      try {
        const result = await window.electronAPI.runtime.fetchProviderModels({
          baseUrl: host.trim(),
          apiKey: key.trim() || undefined,
        });
        setModels(result.models);
        if (result.models.length === 0) {
          if (!options?.quiet) {
            setError("The provider returned no models.");
          }
          return;
        }
        setModelId((current) =>
          current && result.models.includes(current) ? current : result.models[0],
        );
      } catch (caught) {
        if (!options?.quiet) {
          setError(
            caught instanceof Error ? caught.message : "Could not load models.",
          );
        }
      } finally {
        setLoadingModels(false);
      }
    },
    [],
  );

  useEffect(() => {
    void window.electronAPI.runtime.getConfigDocument().then((raw) => {
      try {
        const document = JSON.parse(raw) as RuntimeDocument;
        const providers = document.providers ?? {};
        const first = Object.entries(providers).find(([, provider]) => provider.kind !== "miraos_proxy");
        if (!first) return;
        const [id, provider] = first;
        const storedHost = typeof provider.base_url === "string" ? provider.base_url : "";
        const storedKey = typeof provider.api_key === "string" ? provider.api_key : "";
        setProviderId(id);
        setBaseUrl(storedHost);
        setApiKey(storedKey);
        const model = Object.entries(document.models ?? {}).find(([, value]) => value.provider === id);
        setModelId(model?.[1]?.model ? String(model[1].model) : "");
        if (storedHost) {
          void loadModels(storedHost, storedKey, { quiet: true });
        }
      } catch {
        setError("The local provider configuration is invalid JSON.");
      }
    });
  }, [loadModels]);

  async function save() {
    setMessage("");
    setError("");
    const provider = providerId.trim();
    const host = baseUrl.trim();
    const key = apiKey.trim();
    const model = modelId.trim();
    if (!provider || !host || !model) {
      setError("Provider, API host, and model are required.");
      return;
    }
    try {
      const raw = await window.electronAPI.runtime.getConfigDocument();
      const document = (JSON.parse(raw) as RuntimeDocument) ?? {};
      document.providers ??= {};
      document.models ??= {};
      document.runtime ??= {};
      document.providers[provider] = {
        kind: "openai_compatible",
        base_url: host,
        ...(key ? { api_key: key } : {}),
      };
      // Register every discovered model so the app's model selector lists them,
      // not just the one currently chosen.
      const discovered = models.includes(model)
        ? models
        : [...models, model].sort((a, b) => a.localeCompare(b));
      for (const id of discovered) {
        document.models[`${provider}/${id}`] = { provider, model: id };
      }
      const token = `${provider}/${model}`;
      document.runtime.default_provider = provider;
      document.runtime.default_model = token;
      document.runtime.mode = "local";
      await window.electronAPI.runtime.setConfigDocument(JSON.stringify(document, null, 2));
      setMessage(
        models.length > 0
          ? `Local provider saved with ${discovered.length} models.`
          : "Local provider saved and selected.",
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save provider.");
    }
  }

  return (
    <SettingsSection title="Model provider" description="Paste your HostClube API key to run the agent on ia.hostclube.com. No MiraOS account, credits, or hosted billing involved.">
      <SettingsCard>
        <div className="grid gap-4 p-4">
          <div className="grid gap-2"><Label htmlFor="provider-key">API key</Label><Input id="provider-key" type="password" placeholder="hc_..." value={apiKey} onChange={(event) => setApiKey(event.target.value)} /></div>
          <div className="grid gap-2">
            <Label htmlFor="provider-host">API host</Label>
            <div className="flex items-end gap-2">
              <Input id="provider-host" type="url" className="flex-1" placeholder={DEFAULT_PROVIDER_HOST} value={baseUrl} onChange={(event) => {
                setBaseUrl(event.target.value);
                // A catalogue fetched from another host must not be saved
                // against this one.
                setModels([]);
              }} />
              <Button type="button" variant="outline" disabled={loadingModels || !baseUrl.trim()} onClick={() => void loadModels(baseUrl, apiKey)}>
                {loadingModels ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                Load models
              </Button>
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="provider-model">Model</Label>
            {models.length > 0 ? (
              <Select value={modelId} onValueChange={(value) => setModelId(value ?? "")}>
                <SelectTrigger className="w-full bg-background" id="provider-model">
                  <SelectValue placeholder="Select a model" />
                </SelectTrigger>
                <SelectContent align="start" className="min-w-[220px]">
                  {models.map((id) => (
                    <SelectItem key={id} value={id}>
                      {id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input id="provider-model" placeholder="Load models to pick one" value={modelId} onChange={(event) => setModelId(event.target.value)} />
            )}
          </div>
          <details className="grid gap-2">
            <summary className="cursor-pointer text-sm text-muted-foreground">Advanced</summary>
            <div className="grid gap-2 pt-2">
              <Label htmlFor="provider-id">Provider ID</Label>
              <Input id="provider-id" value={providerId} onChange={(event) => setProviderId(event.target.value)} />
            </div>
          </details>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          {message ? <p className="text-sm text-success">{message}</p> : null}
          <Button type="button" onClick={() => void save()}>Save provider</Button>
        </div>
      </SettingsCard>
    </SettingsSection>
  );
}