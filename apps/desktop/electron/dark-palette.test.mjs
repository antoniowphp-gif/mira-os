import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { after, before, test } from "node:test";
import { _electron as electron } from "playwright";

import { badgeVariants } from "../src/components/ui/badge.tsx";
import { buttonVariants } from "../src/components/ui/button.tsx";
import { badgeVariants as sharedBadgeVariants } from "../../../packages/ui/src/primitives/badge.tsx";
import { buttonVariants as sharedButtonVariants } from "../../../packages/ui/src/primitives/button.tsx";

const desktopRoot = path.resolve(import.meta.dirname, "..");
const themeNames = [
  "miraos",
  "catppuccin",
  "rose-pine",
  "solarized",
  "nord",
  "one-dark-pro",
  "gruvbox",
  "vitesse",
];
const sharedDarkThemeNames = themeNames.filter((name) => name !== "miraos");
const themeFiles = themeNames.map((name) =>
  path.join(desktopRoot, "src", "styles", "themes", `${name}.css`),
);
const paletteFile = path.join(
  desktopRoot,
  "src",
  "styles",
  "themes",
  "dark-palette.css",
);
const tokenFile = path.join(desktopRoot, "src", "styles", "tokens.css");
const docsCssFile = path.resolve(desktopRoot, "..", "docs", "app", "app.css");
const sharedTokensFile = path.resolve(
  desktopRoot,
  "..",
  "..",
  "packages",
  "ui",
  "src",
  "tokens",
  "tokens.css",
);
const sharedThemeFile = path.resolve(
  desktopRoot,
  "..",
  "..",
  "packages",
  "ui",
  "src",
  "tokens",
  "themes",
  "miraos.css",
);
const darkPalette = {
  "--background": "#080808",
  "--foreground": "#ededed",
  "--card": "#0a0a0a",
  "--card-foreground": "#ededed",
  "--popover": "#111111",
  "--popover-foreground": "#ededed",
  "--primary": "#0070f3",
  "--primary-foreground": "#ffffff",
  "--secondary": "#171717",
  "--secondary-foreground": "#ededed",
  "--muted": "#171717",
  "--muted-foreground": "#888888",
  "--accent": "#171717",
  "--accent-foreground": "#ededed",
  "--destructive": "#ef4444",
  "--destructive-foreground": "#1a0505",
  "--border": "#262626",
  "--input": "#333333",
  "--ring": "#0070f3",
  "--link": "#3291ff",
  "--success": "#22c55e",
  "--success-foreground": "#05210f",
  "--warning": "#f59e0b",
  "--warning-foreground": "#1a1200",
  "--info": "#38bdf8",
  "--info-foreground": "#061923",
  "--chart-1": "#0070f3",
  "--chart-2": "#22c55e",
  "--chart-3": "#f59e0b",
  "--chart-4": "#a78bfa",
  "--chart-5": "#f472b6",
  "--sidebar": "#0a0a0a",
  "--sidebar-foreground": "#ededed",
  "--sidebar-primary": "#0070f3",
  "--sidebar-primary-foreground": "#ffffff",
  "--sidebar-accent": "#171717",
  "--sidebar-accent-foreground": "#ededed",
  "--sidebar-border": "#262626",
  "--sidebar-ring": "#0070f3",
};
const docsDarkPalette = {
  "--hb-bg": "#000000",
  "--hb-bg-50": "#0a0a0a",
  "--hb-bg-100": "#171717",
  "--hb-bg-200": "#171717",
  "--hb-bg-300": "#262626",
  "--hb-bg-400": "#333333",
  "--hb-bg-700": "#ededed",
  "--hb-fg": "#ededed",
  "--hb-fg-muted": "#888888",
  "--hb-fg-subtle": "#888888",
  "--hb-border": "#262626",
  "--hb-border-strong": "#333333",
  "--hb-accent": "#0070f3",
  "--color-fd-background": "#000000",
  "--color-fd-foreground": "#ededed",
  "--color-fd-muted": "#171717",
  "--color-fd-muted-foreground": "#888888",
  "--color-fd-popover": "#111111",
  "--color-fd-popover-foreground": "#ededed",
  "--color-fd-card": "#0a0a0a",
  "--color-fd-card-foreground": "#ededed",
  "--color-fd-border": "#262626",
  "--color-fd-accent": "#171717",
  "--color-fd-accent-foreground": "#ededed",
  "--color-fd-primary": "#3291ff",
  "--color-fd-primary-foreground": "#000000",
  "--color-fd-ring": "#0070f3",
  "--color-fd-secondary": "#171717",
  "--color-fd-secondary-foreground": "#ededed",
};
const sharedDarkPalette = darkPalette;
const fixtureCss = `
  #fixture-link { color: var(--link); }
  #fixture-action {
    background: var(--primary);
    color: var(--primary-foreground);
  }
  #fixture-action:focus { outline: 2px solid var(--ring); }
`;
const docsFixtureCss = `
  #docs-link { color: var(--color-fd-primary); }
  #docs-primary {
    background: var(--color-fd-primary);
    color: var(--color-fd-primary-foreground);
  }
  #docs-focus:focus { outline: 2px solid var(--color-fd-ring); }
`;
const sharedFixtureCss = `
  #shared-link { color: var(--link); }
  #shared-action {
    background: var(--primary);
    color: var(--primary-foreground);
  }
  #shared-action:focus { outline: 2px solid var(--ring); }
`;

let electronApp;
let page;
let baseCss;
let fullCss;
let docsCss;
let sharedCss;
let tempDirectory;

async function readOptional(filePath) {
  try {
    return await readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
}

async function readDesktopCss(includePalette) {
  const contents = [
    await readFile(tokenFile, "utf8"),
    ...(await Promise.all(themeFiles.map((filePath) => readFile(filePath, "utf8")))),
  ];
  if (includePalette) contents.push(await readOptional(paletteFile));
  return contents.join("\n");
}

async function computedTheme(theme, css) {
  await page.setContent(
    `<!doctype html><html data-theme="${theme}"><head></head><body><a id="fixture-link" href="#">Link</a><button id="fixture-action">Action</button></body></html>`,
  );
  await page.addStyleTag({ content: `${css}\n${fixtureCss}` });
  await page.locator("#fixture-action").focus();
  const values = await page.evaluate((propertyNames) => {
    const root = getComputedStyle(document.documentElement);
    const values = Object.fromEntries(
      propertyNames.map((name) => [name, root.getPropertyValue(name).trim().toLowerCase()]),
    );
    values.linkColor = getComputedStyle(document.querySelector("#fixture-link")).color;
    values.actionForeground = getComputedStyle(
      document.querySelector("#fixture-action"),
    ).color;
    values.focusColor = getComputedStyle(
      document.querySelector("#fixture-action"),
    ).outlineColor;
    return values;
  }, [...Object.keys(darkPalette), "--radius", "--font-serif", "--font-mono"]);
  for (const [name, value] of Object.entries(values)) {
    values[name] = normalizeColor(value);
  }
  return values;
}

async function computedDocsTheme(dark, css) {
  await page.setContent(
    `<!doctype html><html${dark ? ' class="dark"' : ""}><head></head><body><a id="docs-link" href="#">Link</a><button id="docs-primary">Action</button><button id="docs-focus">Focus</button></body></html>`,
  );
  await page.addStyleTag({ content: `${css}\n${docsFixtureCss}` });
  await page.locator("#docs-focus").focus();
  const values = await page.evaluate((propertyNames) => {
    const root = getComputedStyle(document.documentElement);
    const values = Object.fromEntries(
      propertyNames.map((name) => [name, root.getPropertyValue(name).trim().toLowerCase()]),
    );
    values.linkColor = getComputedStyle(document.querySelector("#docs-link")).color;
    values.primaryForeground = getComputedStyle(
      document.querySelector("#docs-primary"),
    ).color;
    values.focusColor = getComputedStyle(
      document.querySelector("#docs-focus"),
    ).outlineColor;
    return values;
  }, [...Object.keys(docsDarkPalette), "--hb-accent-fg", "--hb-accent-dark"]);
  for (const [name, value] of Object.entries(values)) {
    values[name] = normalizeColor(value);
  }
  return values;
}

async function computedSharedTheme(theme, css) {
  await page.setContent(
    `<!doctype html><html data-theme="${theme}"><head></head><body><a id="shared-link" href="#">Link</a><button id="shared-action">Action</button></body></html>`,
  );
  await page.addStyleTag({ content: `${css}\n${sharedFixtureCss}` });
  await page.locator("#shared-action").focus();
  const values = await page.evaluate((propertyNames) => {
    const root = getComputedStyle(document.documentElement);
    const values = Object.fromEntries(
      propertyNames.map((name) => [name, root.getPropertyValue(name).trim().toLowerCase()]),
    );
    values.linkColor = getComputedStyle(document.querySelector("#shared-link")).color;
    values.actionForeground = getComputedStyle(
      document.querySelector("#shared-action"),
    ).color;
    values.focusColor = getComputedStyle(
      document.querySelector("#shared-action"),
    ).outlineColor;
    return values;
  }, [...Object.keys(sharedDarkPalette), "--radius", "--font-serif", "--font-mono", "--spacing"]);
  for (const [name, value] of Object.entries(values)) {
    values[name] = normalizeColor(value);
  }
  return values;
}

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/);
  const channels = hex
    .slice(1)
    .match(/.{2}/g)
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(color1, color2) {
  const [lighter, darker] = [luminance(color1), luminance(color2)].sort(
    (left, right) => right - left,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

function normalizeColor(color) {
  const rgb = color.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i);
  if (!rgb) return color.toLowerCase();
  return `#${rgb
    .slice(1)
    .map((channel) => Number(channel).toString(16).padStart(2, "0"))
    .join("")}`;
}

before(async () => {
  tempDirectory = await mkdtemp(path.join(tmpdir(), "miraos-dark-palette-"));
  const mainFile = path.join(tempDirectory, "main.cjs");
  await writeFile(
    mainFile,
    `const { app, BrowserWindow } = require("electron");
app.whenReady().then(() => {
  app.on("window-all-closed", () => app.quit());
  const window = new BrowserWindow({ show: false });
  window.loadURL("about:blank");
});`,
  );
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  electronApp = await electron.launch({ args: [mainFile], env });
  page = await electronApp.firstWindow();
  baseCss = await readDesktopCss(false);
  fullCss = await readDesktopCss(true);
  docsCss = await readFile(docsCssFile, "utf8");
  sharedCss = `${await readFile(sharedTokensFile, "utf8")}\n${await readFile(sharedThemeFile, "utf8")}`;
});

after(async () => {
  if (electronApp) await electronApp.close();
  if (tempDirectory) await rm(tempDirectory, { recursive: true, force: true });
});

test("desktop dark selectors share the palette", async () => {
  for (const name of sharedDarkThemeNames) {
    const values = await computedTheme(`${name}-dark`, fullCss);
    const baseline = await computedTheme(`${name}-dark`, baseCss);
    for (const [property, value] of Object.entries(darkPalette)) {
      assert.equal(values[property], value, `${name}-dark ${property}`);
    }
    for (const property of ["--radius", "--font-serif", "--font-mono", "--spacing"]) {
      assert.equal(values[property], baseline[property], `${name}-dark ${property}`);
    }
    assert.equal(values.linkColor, "#3291ff");
    assert.equal(values.actionForeground, "#ffffff");
    assert.equal(values.focusColor, "#0070f3");
  }
});

test("desktop dark palette keeps semantic colors distinct", async () => {
  const values = await computedTheme("miraos-dark", fullCss);
  const statuses = [
    values["--success"],
    values["--warning"],
    values["--destructive"],
    values["--info"],
  ];
  const charts = [1, 2, 3, 4, 5].map((index) => values[`--chart-${index}`]);
  assert.equal(new Set(statuses).size, 4);
  assert.equal(new Set(charts).size, 5);
});

test("dark text, links, focus, and semantic foregrounds meet contrast thresholds", async () => {
  for (const name of themeNames) {
    const values = await computedTheme(`${name}-dark`, fullCss);
    const surfaces = [
      values["--background"],
      values["--card"],
      values["--popover"],
      values["--secondary"],
      values["--muted"],
    ];
    for (const surface of surfaces) {
      assert.ok(contrastRatio(values["--foreground"], surface) >= 4.5);
      assert.ok(contrastRatio(values["--muted-foreground"], surface) >= 4.5);
      assert.ok(contrastRatio(values["--link"], surface) >= 4.5);
      assert.ok(contrastRatio(values["--ring"], surface) >= 3);
    }
    assert.ok(
      contrastRatio(values["--primary-foreground"], values["--primary"]) >= 4.5,
    );
    for (const [background, foreground] of [
      ["--success", "--success-foreground"],
      ["--warning", "--warning-foreground"],
      ["--destructive", "--destructive-foreground"],
      ["--info", "--info-foreground"],
    ]) {
      assert.ok(contrastRatio(values[foreground], values[background]) >= 4.5);
    }
  }
});

test("desktop link variants use the accessible link role", () => {
  assert.match(buttonVariants({ variant: "link" }), /(?:^|\s)text-link(?:\s|$)/);
  assert.match(badgeVariants({ variant: "link" }), /(?:^|\s)text-link(?:\s|$)/);
});

test("desktop light theme matches the Hostclube palette", async () => {
  const values = await computedTheme("miraos-light", fullCss);
  const baseline = await computedTheme("miraos-light", baseCss);
  assert.equal(values["--background"], "#f2efe6");
  assert.equal(values["--primary"], "#3f8f69");
  assert.equal(values["--link"], "#2f7456");
  for (const property of ["--background", "--primary", "--radius", "--font-mono"]) {
    assert.equal(values[property], baseline[property], property);
  }
});

test("docs dark tokens match the shared palette", async () => {
  const values = await computedDocsTheme(true, docsCss);
  for (const [property, value] of Object.entries(docsDarkPalette)) {
    assert.equal(values[property], value, `.dark ${property}`);
  }
  assert.equal(values.linkColor, "#3291ff");
  assert.equal(values.primaryForeground, "#000000");
  assert.equal(values.focusColor, "#0070f3");

  const lightValues = await computedDocsTheme(false, docsCss);
  assert.equal(lightValues["--hb-bg"], "oklch(1 0 0)");
  assert.equal(lightValues["--hb-accent"], "hsl(19, 99%, 44%)");
});

test("shared MiraOS dark tokens match desktop and docs", async () => {
  const values = await computedSharedTheme("miraos-dark", sharedCss);
  for (const [property, value] of Object.entries(sharedDarkPalette)) {
    assert.equal(values[property], value, `miraos-dark ${property}`);
  }
  assert.equal(values.linkColor, "#3291ff");
  assert.equal(values.actionForeground, "#ffffff");
  assert.equal(values.focusColor, "#0070f3");

  const lightValues = await computedSharedTheme("miraos-light", sharedCss);
  assert.equal(lightValues["--background"], "oklch(1 0 0)");
  assert.equal(lightValues["--primary"], "oklch(0.624 0.229 32)");
  assert.equal(lightValues["--link"], lightValues["--primary"]);
});

test("shared UI link variants use the accessible link role", () => {
  assert.match(sharedButtonVariants({ variant: "link" }), /(?:^|\s)text-link(?:\s|$)/);
  assert.match(sharedBadgeVariants({ variant: "link" }), /(?:^|\s)text-link(?:\s|$)/);
});
