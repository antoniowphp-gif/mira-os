// Typed client for the public MCP Registry.
//
// Installing an MCP server is a LOCAL operation: the user pastes the server's required
// keys (credentials), which are stored ONLY on this machine (localMcpKeys.ts) and handed
// to the Electron main process over IPC to be written into the local workspace.yaml.

import {
	clearMcpKeys,
	clearMcpSpec,
	markMcpInstalled,
	markMcpUninstalled,
	readInstalledMcpIds,
	readMcpKeys,
	readMcpSpec,
	writeMcpKeys,
	writeMcpSpec,
} from "./localMcpKeys";

// ── catalog types (mirror the backend McpCatalogEntry contract) ──────────────

/** Where a required key is applied when attaching the MCP server. */
export type McpKeyTarget = "header" | "query" | "env";

/** One credential the user must supply to install an MCP server. Every declared key is
 * required — install is blocked until all are non-empty. */
export interface McpRequiredKey {
	target: McpKeyTarget;
	/** The header name / query param / env var the value is applied as. */
	name: string;
	/** Human label shown above the input. */
	label: string;
	/** Optional helper text under the input. */
	help?: string;
	/** Masked (password) input + never rendered back once stored. */
	secret?: boolean;
	/** Optional registry template, e.g. `Bearer {value}`. */
	valueTemplate?: string;
}

export interface McpTool {
	name: string;
	description: string;
}

/** A registry card for an installable MCP server, plus the local `installed` flag. */
export interface McpCatalogEntry {
	id: string;
	name: string;
	description?: string;
	/** Favicon/logo image URL. */
	iconUrl?: string;
	category?: string;
	badge?: string;
	tags?: string[];
	/** MiraOS-hosted → a PATH like "/mcp/<id>/mcp" (prepend the API base in main);
	 * external → an absolute URL. */
	mcpUrl: string;
	/** true → main ALSO attaches the MiraOS session bearer (Authorization header). */
	miraosHosted: boolean;
	requiredKeys: McpRequiredKey[];
	/** Optional web surface to open (e.g. the provider's site) for the user to get a key. */
	surfaceUrl?: string;
	/** Tool names/descriptions from the server — enumerated into the agent's allowlist. */
	tools?: McpTool[];
	/** Shown in the registry but greyed / not-installable. */
	comingSoon: boolean;
	/** false = a community (user-uploaded) server, not MiraOS-vetted — install is
	 * gated behind an "unverified — its tools run in your agent" consent prompt. */
	verified: boolean;
	/** Local install state (from localMcpKeys), merged in by listMcpCatalog. */
	installed: boolean;
}

/** The resolved config handed to the Electron main process to attach the server. Carries
 * the user's credentials split by their `target`, so main can apply them to the local
 * workspace.yaml server entry (header → headers, query → url query, env → server env). */
export interface McpAttachInput {
	id: string;
	mcpUrl: string;
	miraosHosted: boolean;
	headerKeys: Record<string, string>;
	queryKeys: Record<string, string>;
	envKeys: Record<string, string>;
	tools: string[];
	/** When set, this MCP is OWNED by the app container with this id — main writes
	 * it to workspace.yaml's `app_servers` (grouped under the app), not the
	 * standalone `servers` pool. Set for a MiraApp's `hostedMcpInstall`. */
	ownerAppId?: string;
}

// ── normalization ────────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeRequiredKey(value: unknown): McpRequiredKey | null {
	if (!isRecord(value)) {
		return null;
	}
	const target =
		value.target === "header" ||
		value.target === "query" ||
		value.target === "env"
			? value.target
			: null;
	const name = typeof value.name === "string" ? value.name.trim() : "";
	const label = typeof value.label === "string" ? value.label.trim() : "";
	if (!(target && name && label)) {
		return null;
	}
	return {
		target,
		name,
		label,
		...(typeof value.help === "string" && value.help.trim()
			? { help: value.help }
			: {}),
		...(value.secret === true ? { secret: true } : {}),
		...(typeof value.valueTemplate === "string" &&
			value.valueTemplate.split("{value}").length === 2
			? { valueTemplate: value.valueTemplate }
			: {}),
	};
}

function normalizeTools(value: unknown): McpTool[] | undefined {
	if (!Array.isArray(value)) {
		return undefined;
	}
	const tools = value.flatMap((entry): McpTool[] => {
		if (
			!isRecord(entry) ||
			typeof entry.name !== "string" ||
			!entry.name.trim()
		) {
			return [];
		}
		return [
			{
				name: entry.name.trim(),
				description:
					typeof entry.description === "string" ? entry.description : "",
			},
		];
	});
	return tools.length > 0 ? tools : undefined;
}

function normalizeMcpEntry(value: unknown): McpCatalogEntry | null {
	if (!isRecord(value)) {
		return null;
	}
	const id = typeof value.id === "string" ? value.id.trim() : "";
	const name = typeof value.name === "string" ? value.name.trim() : "";
	const mcpUrl = typeof value.mcpUrl === "string" ? value.mcpUrl.trim() : "";
	if (!(id && name && mcpUrl)) {
		return null;
	}
	const requiredKeys = Array.isArray(value.requiredKeys)
		? value.requiredKeys
				.map(normalizeRequiredKey)
				.filter((key): key is McpRequiredKey => key !== null)
		: [];
	const tags = Array.isArray(value.tags)
		? value.tags.filter(
				(tag): tag is string =>
					typeof tag === "string" && tag.trim().length > 0,
			)
		: undefined;
	const tools = normalizeTools(value.tools);
	return {
		id,
		name,
		mcpUrl,
		miraosHosted: value.miraosHosted === true,
		requiredKeys,
		comingSoon: value.comingSoon === true,
		// Registry entries are unverified unless a trusted local source says otherwise.
		verified: value.verified === true,
		installed: false,
		...(typeof value.description === "string" && value.description.trim()
			? { description: value.description }
			: {}),
		...(typeof value.iconUrl === "string" && value.iconUrl.trim()
			? { iconUrl: value.iconUrl }
			: {}),
		...(typeof value.category === "string" && value.category.trim()
			? { category: value.category }
			: {}),
		...(typeof value.badge === "string" && value.badge.trim()
			? { badge: value.badge }
			: {}),
		...(tags && tags.length > 0 ? { tags } : {}),
		...(typeof value.surfaceUrl === "string" && value.surfaceUrl.trim()
			? { surfaceUrl: value.surfaceUrl }
			: {}),
		...(tools ? { tools } : {}),
	};
}

// ── catalog fetch ─────────────────────────────────────────────────────────────

const MCP_REGISTRY_URL = "https://registry.modelcontextprotocol.io/v0/servers";
const HTTP_HEADER_NAME = /^[!#$%&'*+-.^_`|~0-9A-Za-z]+$/u;

export function readInstalledMcpCatalog(): McpCatalogEntry[] {
	return readInstalledMcpIds().flatMap((id) => {
		const entry = normalizeMcpEntry(readMcpSpec(id));
		return entry && entry.id === id ? [{ ...entry, installed: true }] : [];
	});
}

function registryRequiredKeys(value: unknown): McpRequiredKey[] | null {
	if (!Array.isArray(value)) {
		return [];
	}
	const keys: McpRequiredKey[] = [];
	for (const header of value) {
		if (!isRecord(header) || header.isRequired !== true) {
			continue;
		}
		const name = typeof header.name === "string" ? header.name.trim() : "";
		if (!HTTP_HEADER_NAME.test(name)) {
			return null;
		}
		const template = typeof header.value === "string" ? header.value : "";
		const placeholders = [...template.matchAll(/\{[^{}]+\}/gu)];
		if (placeholders.length > 1) {
			return null;
		}
		const variable = placeholders[0]?.[0];
		const valueTemplate = variable
			? template.replace(variable, "{value}")
			: undefined;
		const label =
			variable?.slice(1, -1) ||
			(typeof header.description === "string" && header.description.trim()) ||
			name;
		keys.push({
			target: "header",
			name,
			label,
			...(typeof header.description === "string" && header.description.trim()
				? { help: header.description.trim() }
				: {}),
			...(header.isSecret === true ? { secret: true } : {}),
			...(valueTemplate ? { valueTemplate } : {}),
		});
	}
	return keys;
}

function normalizeRegistryServer(value: unknown): McpCatalogEntry | null {
	if (!isRecord(value) || !isRecord(value.server)) {
		return null;
	}
	const server = value.server;
	const name = typeof server.name === "string" ? server.name.trim() : "";
	if (!name) {
		return null;
	}
	const officialMetadata =
		isRecord(value._meta) &&
		isRecord(value._meta["io.modelcontextprotocol.registry/official"])
			? value._meta["io.modelcontextprotocol.registry/official"]
			: null;
	if (
		officialMetadata &&
		(officialMetadata.status !== "active" ||
			officialMetadata.isLatest === false)
	) {
		return null;
	}
	const remotes = Array.isArray(server.remotes) ? server.remotes : [];
	const remote = remotes.find(
		(candidate) =>
			isRecord(candidate) && candidate.type === "streamable-http",
	);
	if (!isRecord(remote) || typeof remote.url !== "string") {
		return null;
	}
	let parsedUrl: URL;
	try {
		parsedUrl = new URL(remote.url);
	} catch {
		return null;
	}
	if (parsedUrl.protocol !== "https:") {
		return null;
	}
	const requiredKeys = registryRequiredKeys(remote.headers);
	if (!requiredKeys) {
		return null;
	}
	if (/\{[^{}]+\}/u.test(parsedUrl.toString())) {
		return null;
	}
	const id = `mcp-registry-${encodeURIComponent(name).replace(/%/gu, "_").toLowerCase()}`;
	const icon = Array.isArray(server.icons)
		? server.icons.find(
				(candidate) =>
					isRecord(candidate) &&
					typeof candidate.src === "string" &&
					/^https:\/\//u.test(candidate.src),
			)
		: undefined;
	const repository =
		isRecord(server.repository) && typeof server.repository.url === "string"
			? server.repository.url
			: undefined;
	const surfaceUrl =
		typeof server.websiteUrl === "string" &&
		/^https?:\/\//u.test(server.websiteUrl)
			? server.websiteUrl
			: repository;
	return {
		id,
		name:
			typeof server.title === "string" && server.title.trim()
				? server.title.trim()
				: name.split("/").pop() ?? name,
		mcpUrl: parsedUrl.toString(),
		miraosHosted: false,
		requiredKeys,
		comingSoon: false,
		verified: false,
		installed: false,
		category: "MCP Registry",
		tags: ["Official Registry"],
		...(typeof server.description === "string" && server.description.trim()
			? { description: server.description.trim() }
			: {}),
		...(icon && isRecord(icon) && typeof icon.src === "string"
			? { iconUrl: icon.src }
			: {}),
		...(surfaceUrl ? { surfaceUrl } : {}),
	};
}

/** Fetch the public MCP Registry and merge in locally cached installed servers. */
export async function listMcpCatalog(search?: string): Promise<McpCatalogEntry[]> {
	const installed = new Set(readInstalledMcpIds());
	const params = new URLSearchParams({ limit: "100", version: "latest" });
	const normalizedSearch = search?.trim() ?? "";
	if (normalizedSearch.length >= 3) {
		params.set("search", normalizedSearch);
	}
	const response = await fetch(`${MCP_REGISTRY_URL}?${params.toString()}`, {
		credentials: "omit",
		headers: { Accept: "application/json" },
	});
	if (!response.ok) {
		throw new Error(`MCP Registry request failed: ${response.status}`);
	}
	const payload: unknown = await response.json();
	if (!isRecord(payload) || !Array.isArray(payload.servers)) {
		throw new Error("MCP Registry returned an invalid catalog response.");
	}
	const entries = new Map(
		readInstalledMcpCatalog().map((entry) => [entry.id, entry]),
	);
	for (const entry of payload.servers
		.map(normalizeRegistryServer)
		.filter((item): item is McpCatalogEntry => item !== null)) {
		entries.set(entry.id, entry);
	}
	return [...entries.values()].map((entry) => ({
		...entry,
		installed: installed.has(entry.id),
	}));
}

// ── install / uninstall / sync (LOCAL — never hits the gateway) ───────────────

/** Split a server's stored key values by their declared `target` so main can apply each
 * to the right place on the workspace.yaml server entry. */
export function buildAttachInput(
	entry: McpCatalogEntry,
	values: Record<string, string>,
	ownerAppId?: string,
): McpAttachInput {
	const headerKeys: Record<string, string> = {};
	const queryKeys: Record<string, string> = {};
	const envKeys: Record<string, string> = {};
	for (const key of entry.requiredKeys) {
		const value = values[key.name];
		if (typeof value !== "string" || value.length === 0) {
			continue;
		}
		if (key.target === "header") {
			headerKeys[key.name] = key.valueTemplate
				? key.valueTemplate.replace("{value}", value)
				: value;
		} else if (key.target === "query") {
			queryKeys[key.name] = value;
		} else {
			envKeys[key.name] = value;
		}
	}
	return {
		id: entry.id,
		mcpUrl: entry.mcpUrl,
		miraosHosted: entry.miraosHosted,
		headerKeys,
		queryKeys,
		envKeys,
		tools: (entry.tools ?? []).map((tool) => tool.name),
		...(ownerAppId ? { ownerAppId } : {}),
	};
}

/** Build a synthetic `McpCatalogEntry` from a MiraApp's `hostedMcpInstall` block
 * so the shared MCP install gate (McpInstallDialog) + attach machinery can
 * install an APP's MiraOS-hosted, BYO-credential MCP. The app id is the server
 * id; `installMcp(entry, values, app.holaAppId)` then tags it app-owned so it
 * lands in `app_servers` (grouped under its app), not the standalone pool. */
export function hostedMcpInstallToEntry(app: {
	holaAppId: string;
	title: string;
	iconUrl?: string;
	hostedMcpInstall: {
		mcpUrl: string;
		miraosHosted?: boolean;
		requiredKeys: McpRequiredKey[];
		tools?: McpTool[];
	};
}): McpCatalogEntry {
	return {
		id: app.holaAppId,
		name: app.title,
		mcpUrl: app.hostedMcpInstall.mcpUrl,
		miraosHosted: app.hostedMcpInstall.miraosHosted !== false,
		requiredKeys: app.hostedMcpInstall.requiredKeys,
		comingSoon: false,
		// A MiraApp's own hosted MCP is MiraOS-official — no consent prompt.
		verified: true,
		installed: false,
		...(app.iconUrl ? { iconUrl: app.iconUrl } : {}),
		...(app.hostedMcpInstall.tools
			? { tools: app.hostedMcpInstall.tools }
			: {}),
	};
}

/** Install an MCP server: persist its credentials LOCALLY, then hand the resolved config
 * to main to attach it to the agent's workspace.yaml. Keys never leave the machine. */
export async function installMcp(
	entry: McpCatalogEntry,
	values: Record<string, string>,
	ownerAppId?: string,
): Promise<void> {
	const marketplaceApi = window.electronAPI.mcpMarketplace;
	if (!marketplaceApi?.install) {
		throw new Error("The local MCP installer is unavailable.");
	}
	writeMcpKeys(entry.id, values);
	markMcpInstalled(entry.id);
	writeMcpSpec(entry.id, { ...entry, installed: false });
	try {
		await marketplaceApi.install(buildAttachInput(entry, values, ownerAppId));
	} catch (error) {
		markMcpUninstalled(entry.id);
		clearMcpKeys(entry.id);
		clearMcpSpec(entry.id);
		throw error;
	}
}

/** Attach a MiraApp's hosted MCP (`hostedMcpInstall`) as APP-OWNED: persist its
 * creds locally (for a future re-attach) and attach it to workspace.yaml's
 * `app_servers` (owner_app_id) via a DEDICATED IPC. This bypasses the marketplace
 * install/sync set on purpose — that set is reconciled against the MCP catalog,
 * which an app MCP is never in, so `installMcp` would attach then instantly
 * detach it. Torn down with the app on uninstall (detach clears app_servers). */
export async function attachAppOwnedMcp(
	entry: McpCatalogEntry,
	values: Record<string, string>,
	ownerAppId: string,
): Promise<void> {
	writeMcpKeys(entry.id, values);
	await window.electronAPI.mcpMarketplace?.attachAppOwned({
		...buildAttachInput(entry, values, ownerAppId),
		ownerAppId,
	});
}

/** Uninstall an MCP server: detach it from workspace.yaml and forget its local keys. */
export async function uninstallMcp(id: string): Promise<void> {
	const marketplaceApi = window.electronAPI.mcpMarketplace;
	if (!marketplaceApi?.uninstall) {
		throw new Error("The local MCP uninstaller is unavailable.");
	}
	await marketplaceApi.uninstall(id);
	markMcpUninstalled(id);
	clearMcpKeys(id);
	clearMcpSpec(id);
}

/** Re-apply every installed MCP server to main from local state (on catalog load / app
 * restart), so main can hold the resolved configs and refresh the MiraOS session bearer
 * per turn — mirroring holaApps:sync. */
export async function syncInstalledMcps(
	catalog: McpCatalogEntry[],
): Promise<void> {
	const configs = catalog
		.filter((entry) => entry.installed)
		.map((entry) => buildAttachInput(entry, readMcpKeys(entry.id)));
	await window.electronAPI.mcpMarketplace?.sync(configs);
}

/** Re-apply every installed APP-OWNED hosted MCP (a MiraApp's `hostedMcpInstall`,
 * e.g. jianguoyun) to main from local state, so main holds the resolved configs and
 * refreshes the MiraOS session bearer per turn — the app-owned twin of
 * `syncInstalledMcps`, kept on its OWN track (never catalog-reconciled, so it can't
 * be detached by the standalone marketplace sync). Torn down with the app on uninstall. */
export async function syncInstalledAppHostedMcps(
	apps: {
		holaAppId: string;
		title: string;
		iconUrl?: string;
		installed: boolean;
		hostedMcpInstall?: {
			mcpUrl: string;
			miraosHosted?: boolean;
			requiredKeys: McpRequiredKey[];
			tools?: McpTool[];
		};
	}[],
	// App-owned MCPs from LOCAL custom MiraApps (localCustomMiraApps) — already
	// resolved. Folded into the SAME syncAppOwned set because that set is reconciled
	// (entries not in it are detached), so hosted + custom must sync together.
	extraAppOwned: McpAttachInput[] = [],
): Promise<void> {
	const configs = apps.flatMap((app) => {
		if (!(app.installed && app.hostedMcpInstall)) {
			return [];
		}
		const values = readMcpKeys(app.holaAppId);
		// Skip a gate that never completed: attaching a required-key server without
		// its creds would just fail (and churn the attach). Bearer-only servers
		// (no required keys) always qualify.
		const missingKey = app.hostedMcpInstall.requiredKeys.some(
			(key) => !values[key.name],
		);
		if (missingKey) {
			return [];
		}
		const entry = hostedMcpInstallToEntry({
			holaAppId: app.holaAppId,
			title: app.title,
			...(app.iconUrl ? { iconUrl: app.iconUrl } : {}),
			hostedMcpInstall: app.hostedMcpInstall,
		});
		return [
			{
				...buildAttachInput(entry, values, app.holaAppId),
				ownerAppId: app.holaAppId,
			},
		];
	});
	await window.electronAPI.mcpMarketplace?.syncAppOwned([
		...configs,
		...extraAppOwned.map((input) => ({
			...input,
			ownerAppId: input.ownerAppId ?? input.id,
		})),
	]);
}
