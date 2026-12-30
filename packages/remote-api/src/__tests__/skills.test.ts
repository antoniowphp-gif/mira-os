import { describe, expect, it, vi } from "vitest";
import { makeTestClient } from "./testContext";

describe("remoteApiRouter.skills", () => {
  it("previews GitHub skill candidates through the typed API", async () => {
    const url = "https://github.com/acme/skills";
    const candidates = [
      {
        skillPath: "skills/pdf",
        id: "pdf",
        name: "pdf",
        description: "Handle PDF files.",
        granted_tools: ["bash"],
        files: [{ path: "SKILL.md", size: 20, executable: false }],
        body_preview: "# PDF",
        source_url: url,
        ref: "main",
      },
    ];
    const previewGithub = vi.fn(async () => candidates);
    const client = makeTestClient({ skills: { previewGithub } });

    expect(typeof client.skills.previewGithub).toBe("function");
    if (typeof client.skills.previewGithub !== "function") return;
    await expect(client.skills.previewGithub({ url })).resolves.toEqual(candidates);
    expect(previewGithub).toHaveBeenCalledWith({ url });
  });

  it("imports a GitHub skill through the typed API", async () => {
    const url = "https://github.com/anthropics/skills/tree/main/skills/pdf";
    const imported = {
      id: "pdf",
      name: "pdf",
      description: "Handle PDF files.",
      content: "---\nname: pdf\n---\n",
      granted_tools: ["bash"],
      files: [{ path: "SKILL.md", size: 20, executable: false }],
      source_url: url,
      ref: "main",
      replaced: false,
      skills: [],
    };
    const importGithub = vi.fn(async () => imported);
    const client = makeTestClient({ skills: { importGithub } });

    await expect(client.skills.importGithub({ url })).resolves.toEqual(imported);
    expect(importGithub).toHaveBeenCalledWith({ url });
  });

  it("forwards the selected GitHub ref and skill path to the runtime", async () => {
    const url = "https://github.com/acme/skills";
    const imported = {
      id: "pdf",
      name: "pdf",
      description: "Handle PDF files.",
      content: "---\nname: pdf\n---\n",
      granted_tools: [],
      files: [{ path: "SKILL.md", size: 20, executable: false }],
      source_url: url,
      ref: "release",
      replaced: false,
      skills: [],
    };
    const importGithub = vi.fn(async () => imported);
    const client = makeTestClient({ skills: { importGithub } });
    const input = { url, ref: "release", skillPath: "skills/pdf" };

    await expect(client.skills.importGithub(input)).resolves.toEqual(imported);
    expect(importGithub).toHaveBeenCalledWith(input);
  });
});
