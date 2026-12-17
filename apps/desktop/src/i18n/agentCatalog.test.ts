import assert from "node:assert/strict";
import test from "node:test";

import { formatMessage } from "./index.js";
import { enUS } from "./locales/en-US.js";
import { ptBR } from "./locales/pt-BR.js";

test("employee-agent catalog interpolates names in both locales", () => {
  const employeeName = "Mira";
  const keys = [
    "employeeChat.emptyPrompt",
    "employeeChat.composerPlaceholder",
  ];

  for (const [locale, catalog] of [
    ["en-US", enUS],
    ["pt-BR", ptBR],
  ] as const) {
    for (const key of keys) {
      const template = Reflect.get(catalog, key);
      assert.equal(typeof template, "string", `${locale} is missing ${key}`);

      const message = formatMessage(template, { name: employeeName });
      assert.ok(message.includes(employeeName), `${locale} did not interpolate ${key}`);
      assert.doesNotMatch(message, /\{name\}/, `${locale} left a placeholder in ${key}`);
    }
  }
});
