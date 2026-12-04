/**
 * Regression tests for remote attachment delivery.
 *
 * The bug: attachments were staged locally (`.miraos/input-attachments/…`) and
 * the prompt named those LOCAL paths. For an SSH run the agent reads the HOST,
 * so every attachment was unreachable — it saw a name and nothing else, and the
 * only "output" was a view link. The fix uploads this turn's attachments into the
 * remote project and references those paths.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { materializeAttachmentsOnRemoteHost } from "./pi.js";
import type { RemoteTransport } from "./remote-tool-operations.js";
import type { HarnessHostPiRequest } from "./contracts.js";

function recordingTransport(): {
  transport: RemoteTransport;
  files: Map<string, Buffer>;
  dirs: string[];
  failWrites: boolean;
} {
  const files = new Map<string, Buffer>();
  const dirs: string[] = [];
  const state = { failWrites: false };
  const transport: RemoteTransport = {
    async exec() {
      return { exitCode: 0 };
    },
    async readFile() {
      return Buffer.alloc(0);
    },
    async writeFile(remotePath, content) {
      if (state.failWrites) {
        throw new Error("upload refused");
      }
      files.set(
        remotePath,
        typeof content === "string" ? Buffer.from(content) : content,
      );
    },
    async ensureDirectory(dir) {
      dirs.push(dir);
    },
    async statType() {
      return "missing";
    },
    async readdir() {
      return [];
    },
  };
  return {
    transport,
    files,
    dirs,
    get failWrites() {
      return state.failWrites;
    },
    set failWrites(next: boolean) {
      state.failWrites = next;
    },
  } as ReturnType<typeof recordingTransport>;
}

function makeRequest(params: {
  workspaceDir: string;
  agentCwd: string;
}): HarnessHostPiRequest {
  return {
    workspace_id: "ws-1",
    workspace_dir: params.workspaceDir,
    agent_cwd: params.agentCwd,
    session_id: "sess 1",
    input_id: "input/1",
    instruction: "look at the file",
    provider_id: "p",
    model_id: "m",
    timeout_seconds: 60,
    debug: false,
    system_prompt: "",
    workspace_skill_dirs: [],
    mcp_servers: [],
    mcp_tool_refs: [],
    workspace_config_checksum: "x",
    run_started_payload: {},
    model_client: { model_proxy_provider: "p", api_key: "k" },
    attachments: [
      {
        id: "att-1",
        kind: "file",
        name: "notes.txt",
        mime_type: "text/plain",
        size_bytes: 21,
        workspace_path: ".miraos/input-attachments/batch-1/notes.txt",
      },
    ],
  } as HarnessHostPiRequest;
}

test("a staged attachment is uploaded into the remote project directory", async () => {
  const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), "miraos-att-"));
  try {
    const relativeDir = path.join(".miraos", "input-attachments", "batch-1");
    fs.mkdirSync(path.join(workspaceDir, relativeDir), { recursive: true });
    fs.writeFileSync(
      path.join(workspaceDir, relativeDir, "notes.txt"),
      "hello from the desktop",
    );

    const recorder = recordingTransport();
    const uploaded = await materializeAttachmentsOnRemoteHost(
      makeRequest({ workspaceDir, agentCwd: "/home/ana/project" }),
      recorder.transport,
    );

    // One directory created on the host, inside the project — not in /tmp, not
    // in the desktop's workspace dir.
    assert.equal(recorder.dirs.length, 1);
    assert.match(recorder.dirs[0]!, /^\/home\/ana\/project\/\.miraos\/input-attachments\//);

    // The bytes actually landed there, under a path the agent can open.
    assert.equal(uploaded.size, 1);
    const remotePath = uploaded.get("att-1");
    assert.ok(remotePath, "attachment id must map to a remote path");
    assert.ok(
      remotePath.startsWith("/home/ana/project/"),
      `remote path must live in the project (got ${remotePath})`,
    );
    assert.equal(
      recorder.files.get(remotePath)?.toString(),
      "hello from the desktop",
    );
  } finally {
    fs.rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test("the remote batch directory is filesystem-safe even for odd ids", async () => {
  const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), "miraos-att2-"));
  try {
    const relativeDir = path.join(".miraos", "input-attachments", "batch-1");
    fs.mkdirSync(path.join(workspaceDir, relativeDir), { recursive: true });
    fs.writeFileSync(path.join(workspaceDir, relativeDir, "a.txt"), "x");

    const recorder = recordingTransport();
    // session_id "sess 1" and input_id "input/1" contain a space and a slash.
    await materializeAttachmentsOnRemoteHost(
      makeRequest({ workspaceDir, agentCwd: "/srv/app" }),
      recorder.transport,
    );

    const dir = recorder.dirs[0]!;
    const batch = dir.split("/").pop()!;
    assert.match(batch, /^[A-Za-z0-9._-]+$/, `batch dir must be safe: ${batch}`);
    assert.ok(!batch.includes("/"), "no path separators may survive");
  } finally {
    fs.rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test("a failed upload never aborts the turn", async () => {
  const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), "miraos-att3-"));
  try {
    const relativeDir = path.join(".miraos", "input-attachments", "batch-1");
    fs.mkdirSync(path.join(workspaceDir, relativeDir), { recursive: true });
    fs.writeFileSync(path.join(workspaceDir, relativeDir, "a.txt"), "x");

    const recorder = recordingTransport();
    recorder.failWrites = true;

    // Resolves with an empty map rather than throwing: the prompt then falls
    // back to naming the attachment, and the run continues.
    const uploaded = await materializeAttachmentsOnRemoteHost(
      makeRequest({ workspaceDir, agentCwd: "/srv/app" }),
      recorder.transport,
    );
    assert.equal(uploaded.size, 0);
  } finally {
    fs.rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test("no attachments means no SSH traffic at all", async () => {
  const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), "miraos-att4-"));
  try {
    const recorder = recordingTransport();
    const request = makeRequest({ workspaceDir, agentCwd: "/srv/app" });
    request.attachments = [];

    const uploaded = await materializeAttachmentsOnRemoteHost(
      request,
      recorder.transport,
    );

    assert.equal(uploaded.size, 0);
    assert.equal(recorder.dirs.length, 0, "must not create a dir for nothing");
  } finally {
    fs.rmSync(workspaceDir, { recursive: true, force: true });
  }
});