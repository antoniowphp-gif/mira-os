import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  isHttpUrl,
  modelIdsFromProviderPayload,
  openAiCompatibleModelsUrl,
} from "../shared/provider-model-list.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mainSourcePath = path.join(__dirname, "main.ts");
const preloadSourcePath = path.join(__dirname, "preload.ts");
const panelSourcePath = path.join(
  __dirname,
  "..",
  "src",
  "components",
  "settings",
  "LocalProviderSettingsPanel.tsx",
);

test("models URL is appended to a host that already carries the version segment", () => {
  assert.equal(
    openAiCompatibleModelsUrl("https://api.openai.com/v1"),
    "https://api.openai.com/v1/models",
  );
  assert.equal(
    openAiCompatibleModelsUrl("https://api.openai.com/v1/"),
    "https://api.openai.com/v1/models",
  );
});

test("models URL adds the version segment when the host omits it", () => {
  assert.equal(
    openAiCompatibleModelsUrl("http://localhost:11434"),
    "http://localhost:11434/v1/models",
  );
  assert.equal(
    openAiCompatibleModelsUrl("  https://api.deepseek.com  "),
    "https://api.deepseek.com/v1/models",
  );
  assert.equal(openAiCompatibleModelsUrl("   "), "");
});

test("only http and https hosts are accepted", () => {
  assert.equal(isHttpUrl("http://localhost:11434/v1"), true);
  assert.equal(isHttpUrl("https://api.openai.com/v1"), true);
  assert.equal(isHttpUrl("file:///etc/passwd"), false);
  assert.equal(isHttpUrl("not-a-url"), false);
});

test("model ids are read from the OpenAI data shape", () => {
  assert.deepEqual(
    modelIdsFromProviderPayload({
      object: "list",
      data: [{ id: "gpt-4o-mini" }, { id: "gpt-4o" }, { id: "gpt-4o-mini" }],
    }),
    ["gpt-4o", "gpt-4o-mini"],
  );
});

test("model ids are read from the Ollama tags shape and bare arrays", () => {
  assert.deepEqual(
    modelIdsFromProviderPayload({ models: [{ name: "llama3.2" }, { name: "qwen3" }] }),
    ["llama3.2", "qwen3"],
  );
  assert.deepEqual(modelIdsFromProviderPayload(["b", "a"]), ["a", "b"]);
});

test("unusable payloads yield an empty list instead of throwing", () => {
  assert.deepEqual(modelIdsFromProviderPayload(null), []);
  assert.deepEqual(modelIdsFromProviderPayload({ data: {} }), []);
  assert.deepEqual(modelIdsFromProviderPayload({ data: [{ id: "  " }, 7] }), []);
});

test("a live OpenAI-compatible server answers the catalogue request", async () => {
  const requests: Array<{ url: string; authorization?: string }> = [];
  const server = http.createServer((req, res) => {
    requests.push({
      url: req.url ?? "",
      authorization: req.headers.authorization,
    });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ object: "list", data: [{ id: "gpt-4o-mini" }] }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("test server did not bind a port");
    }
    const host = `http://127.0.0.1:${address.port}`;

    const withVersion = await fetch(openAiCompatibleModelsUrl(`${host}/v1`), {
      headers: { Authorization: "Bearer local-secret" },
    });
    const withoutVersion = await fetch(openAiCompatibleModelsUrl(host), {
      headers: { Authorization: "Bearer local-secret" },
    });

    assert.deepEqual(modelIdsFromProviderPayload(await withVersion.json()), [
      "gpt-4o-mini",
    ]);
    assert.deepEqual(modelIdsFromProviderPayload(await withoutVersion.json()), [
      "gpt-4o-mini",
    ]);
    assert.deepEqual(
      requests.map((request) => request.url),
      ["/v1/models", "/v1/models"],
    );
    assert.deepEqual(
      requests.map((request) => request.authorization),
      ["Bearer local-secret", "Bearer local-secret"],
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("main exposes the catalogue fetch over IPC and the panel consumes it", async () => {
  const [mainSource, preloadSource, panelSource] = await Promise.all([
    readFile(mainSourcePath, "utf8"),
    readFile(preloadSourcePath, "utf8"),
    readFile(panelSourcePath, "utf8"),
  ]);

  assert.match(mainSource, /async function fetchRuntimeProviderModels\(/);
  assert.match(mainSource, /openAiCompatibleModelsUrl\(/);
  assert.match(mainSource, /modelIdsFromProviderPayload\(/);
  assert.match(mainSource, /"runtime:fetchProviderModels"/);

  assert.match(preloadSource, /"runtime:fetchProviderModels"/);

  assert.match(panelSource, /runtime\.fetchProviderModels\(\{/);
  assert.match(panelSource, /document\.models\[`\$\{provider\}/);
});