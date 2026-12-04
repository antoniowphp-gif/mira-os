/**
 * Public catalog client for Anthropic's Agent Skills repository. Its
 * `.claude-plugin/marketplace.json` is the same Claude plugin marketplace
 * manifest used by Claude Code; no HolaOS account or API is required.
 */

/** A required credential a bundled MCP declares (what to ask for, never the
 * secret). Mirrors the backend McpRequiredKey. */
export type DirectoryMcpRequiredKeyDto = {
  name: string;
  label: string;
  help?: string;
  secret?: boolean;
  target: "header" | "query" | "env";
};

/** A capability's bundled MCP server, resolved from the catalog at serve time
 * (keyless ones attach on install; keyed ones need a connect-gate where the
 * user supplies `requiredKeys`). */
export type DirectoryCapabilityMcpDto = {
  id: string;
  name: string;
  url: string;
  tools: string[];
  requiresKeys: boolean;
  requiredKeys: DirectoryMcpRequiredKeyDto[];
  required: boolean;
  reason: string | null;
};

export type DirectoryCapabilityDto = {
  id: string;
  name: string;
  description: string;
  icon?: string;
  category?: string;
  skills: string[];
  integrations: string[];
  mcps?: DirectoryCapabilityMcpDto[];
};

export type DirectorySkillDto = {
  id: string;
  name: string;
  description: string;
  category?: string;
  /** Phosphor glyph name (ph:*-fill) from the backend skill_catalog. */
  icon?: string;
  /** Curated in the backend skill_catalog — drives the Recommended shelf. */
  featured?: boolean;
};

const ANTHROPIC_SKILLS_REPO = "https://github.com/anthropics/skills";
const MARKETPLACE_MANIFEST_URL =
  "https://raw.githubusercontent.com/anthropics/skills/main/.claude-plugin/marketplace.json";
const RAW_SKILLS_BASE =
  "https://raw.githubusercontent.com/anthropics/skills/main/skills";
const CACHE_MS = 10 * 60_000;

type ClaudePlugin = {
  id: string;
  name: string;
  description: string;
  skills: string[];
};

type ClaudeMarketplaceManifest = {
  plugins: ClaudePlugin[];
  expiresAt: number;
};

let marketplacePromise: Promise<ClaudeMarketplaceManifest> | null = null;
let cachedMarketplace: ClaudeMarketplaceManifest | null = null;
let skillsPromise: Promise<{ skills: DirectorySkillDto[] }> | null = null;
let cachedSkills: { skills: DirectorySkillDto[]; expiresAt: number } | null =
  null;
const skillBodyCache = new Map<string, DirectorySkillBodyDto>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function humanize(value: string): string {
  return value
    .replace(/[-_]+/gu, " ")
    .replace(/\b\w/gu, (letter) => letter.toUpperCase());
}

export function directorySkillDisplayName(id: string): string {
  return humanize(id);
}

function skillIdFromPath(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const path = value.replace(/^\.\//u, "").replace(/\/+$/u, "");
  const match = /^skills\/([a-z0-9][a-z0-9._-]*)$/u.exec(path);
  return match?.[1] ?? null;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    credentials: "omit",
    headers: { Accept: "text/plain, application/json" },
  });
  if (!response.ok) {
    throw new Error(`Public catalog request failed: ${response.status}`);
  }
  return response.text();
}

async function fetchMarketplaceManifest(): Promise<ClaudeMarketplaceManifest> {
  if (cachedMarketplace && cachedMarketplace.expiresAt > Date.now()) {
    return cachedMarketplace;
  }
  if (!marketplacePromise) {
    marketplacePromise = (async () => {
      const raw = await fetchText(MARKETPLACE_MANIFEST_URL);
      let payload: unknown;
      try {
        payload = JSON.parse(raw);
      } catch {
        throw new Error("Anthropic's Claude marketplace manifest is invalid JSON.");
      }
      if (!isRecord(payload) || !Array.isArray(payload.plugins)) {
        throw new Error("Anthropic's Claude marketplace manifest has an invalid shape.");
      }
      const plugins = payload.plugins.flatMap((value): ClaudePlugin[] => {
        if (
          !isRecord(value) ||
          typeof value.name !== "string" ||
          !/^[a-z0-9][a-z0-9._-]*$/u.test(value.name) ||
          value.source !== "./" ||
          !Array.isArray(value.skills)
        ) {
          return [];
        }
        const skills = value.skills
          .map(skillIdFromPath)
          .filter((id): id is string => id !== null);
        if (skills.length === 0) {
          return [];
        }
        return [
          {
            id: value.name,
            name: humanize(value.name),
            description:
              typeof value.description === "string" && value.description.trim()
                ? value.description.trim()
                : `${humanize(value.name)} Claude plugin.`,
            skills,
          },
        ];
      });
      if (plugins.length === 0) {
        throw new Error("Anthropic's Claude marketplace contains no supported skill plugins.");
      }
      return { plugins, expiresAt: Date.now() + CACHE_MS };
    })()
      .then((manifest) => {
        cachedMarketplace = manifest;
        return manifest;
      })
      .finally(() => {
        marketplacePromise = null;
      });
  }
  return marketplacePromise;
}

function skillMetadata(body: string, id: string): {
  name: string;
  description: string;
} {
  const frontmatter = /^---\s*\r?\n([\s\S]*?)\r?\n---/u.exec(body)?.[1] ?? "";
  const readScalar = (key: string) => {
    const raw = new RegExp(`^${key}:\\s*(.*?)\\s*$`, "mu").exec(frontmatter)?.[1];
    return raw?.replace(/^(["'])(.*)\1$/u, "$2").trim() ?? "";
  };
  const declaredName = readScalar("name");
  return {
    name: declaredName && declaredName !== id ? declaredName : humanize(id),
    description:
      readScalar("description") || `Official Agent Skill from ${ANTHROPIC_SKILLS_REPO}.`,
  };
}

export async function fetchDirectoryCapabilities(): Promise<{
  capabilities: DirectoryCapabilityDto[];
}> {
  const { plugins } = await fetchMarketplaceManifest();
  return {
    capabilities: plugins.map((plugin) => ({
      id: plugin.id,
      name: plugin.name,
      description: plugin.description,
      category: "Claude plugins",
      skills: plugin.skills,
      integrations: [],
    })),
  };
}

export async function fetchDirectorySkills(): Promise<{
  skills: DirectorySkillDto[];
}> {
  if (cachedSkills && cachedSkills.expiresAt > Date.now()) {
    return { skills: cachedSkills.skills };
  }
  if (!skillsPromise) {
    skillsPromise = (async () => {
      const { plugins } = await fetchMarketplaceManifest();
      const categoryById = new Map<string, string>();
      for (const plugin of plugins) {
        for (const id of plugin.skills) {
          if (!categoryById.has(id)) {
            categoryById.set(id, plugin.name);
          }
        }
      }
      const skills = await Promise.all(
        [...categoryById.entries()].map(async ([id, category]) => {
          const cachedBody = skillBodyCache.get(id);
          const body =
            cachedBody?.body ??
            (await fetchText(`${RAW_SKILLS_BASE}/${encodeURIComponent(id)}/SKILL.md`));
          const metadata = skillMetadata(body, id);
          skillBodyCache.set(id, { id, ...metadata, body });
          return {
            id,
            ...metadata,
            category,
          };
        }),
      );
      skills.sort((a, b) => a.name.localeCompare(b.name));
      cachedSkills = { skills, expiresAt: Date.now() + CACHE_MS };
      return { skills };
    })().finally(() => {
      skillsPromise = null;
    });
  }
  return skillsPromise;
}

export function anthropicSkillGithubUrl(skillId: string): string {
  if (!/^[a-z0-9][a-z0-9._-]*$/u.test(skillId)) {
    throw new Error(`Invalid Anthropic skill id: ${skillId}`);
  }
  return `${ANTHROPIC_SKILLS_REPO}/tree/main/skills/${encodeURIComponent(skillId)}`;
}

export type DirectorySkillBodyDto = {
  id: string;
  name: string;
  body: string;
};

export function fetchDirectorySkillBody(
  skillId: string,
): Promise<DirectorySkillBodyDto> {
  const cached = skillBodyCache.get(skillId);
  if (cached) {
    return Promise.resolve(cached);
  }
  const url = `${RAW_SKILLS_BASE}/${encodeURIComponent(skillId)}/SKILL.md`;
  return fetchText(url).then((body) => {
    const metadata = skillMetadata(body, skillId);
    const result = { id: skillId, ...metadata, body };
    skillBodyCache.set(skillId, result);
    return result;
  });
}
