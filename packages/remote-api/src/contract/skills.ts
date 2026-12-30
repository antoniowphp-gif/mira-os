import { oc } from "@orpc/contract";
import { z } from "zod";

const skillCatalogEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
});

const catalogOutputSchema = z.object({
  skills: z.array(skillCatalogEntrySchema),
});

const installInputSchema = z.object({
  skillId: z.string().min(1),
  // Full SKILL.md body to materialize into the workspace. The caller resolves
  // this from the marketplace (via the directory gateway) — the runtime no
  // longer ships an embedded skill catalog to read bodies from.
  content: z.string().min(1),
});

// A skill the user uploaded from their machine: a bare SKILL.md, or a .zip /
// .skill holding the folder (SKILL.md at the root, or one top-level folder).
// Base64 because the transport is JSON — see MAX_UPLOAD_BYTES for the ceiling.
const importUploadInputSchema = z.object({
  fileName: z.string().min(1),
  dataBase64: z.string().min(1),
});

const importUploadOutputSchema = skillCatalogEntrySchema.extend({
  grantedTools: z.array(z.string()),
  files: z.array(z.string()),
  replaced: z.boolean(),
});

const importGithubOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  content: z.string(),
  granted_tools: z.array(z.string()),
  files: z.array(
    z.object({
      path: z.string(),
      size: z.number(),
      executable: z.boolean(),
    }),
  ),
  source_url: z.string(),
  ref: z.string(),
  replaced: z.boolean(),
  // Multi-skill repos (plugin/collection layout, e.g. skills/<name>/SKILL.md)
  // install every discovered skill; this carries each one individually.
  skills: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      content: z.string(),
      granted_tools: z.array(z.string()),
      files: z.array(
        z.object({
          path: z.string(),
          size: z.number(),
          executable: z.boolean(),
        }),
      ),
      source_url: z.string(),
      ref: z.string(),
      replaced: z.boolean(),
    }),
  ),
});

const previewGithubOutputSchema = z.array(
  z.object({
    skillPath: z.string(),
    id: z.string(),
    name: z.string(),
    description: z.string(),
    granted_tools: z.array(z.string()),
    files: z.array(
      z.object({
        path: z.string(),
        size: z.number(),
        executable: z.boolean(),
      }),
    ),
    body_preview: z.string(),
    source_url: z.string(),
    ref: z.string(),
  }),
);

export const skillsContract = {
  catalog: oc.input(z.object({})).output(catalogOutputSchema),
  install: oc
    .input(installInputSchema)
    .errors({ NOT_FOUND: { message: "skill not found" } })
    .output(skillCatalogEntrySchema),
  importUpload: oc
    .input(importUploadInputSchema)
    .errors({ BAD_REQUEST: { message: "invalid skill upload" } })
    .output(importUploadOutputSchema),
  importGithub: oc
    .input(
      z.object({
        url: z.string().min(1),
        ref: z.string().optional(),
        skillPath: z.string().optional(),
      }),
    )
    .errors({ BAD_REQUEST: { message: "GitHub skill import failed" } })
    .output(importGithubOutputSchema),
  previewGithub: oc
    .input(z.object({ url: z.string().min(1), ref: z.string().optional() }))
    .errors({ BAD_REQUEST: { message: "GitHub skill preview failed" } })
    .output(previewGithubOutputSchema),
};

export type SkillCatalogEntry = z.infer<typeof skillCatalogEntrySchema>;
