// Electron-main entry point for the api-anything integration: re-exports the
// shared config model (src/lib/apiAnythingConfig.ts) so main.ts can import a
// single electron-side module. The CLI path itself is resolved in main.ts, where
// app.isPackaged / process.resourcesPath are available.

export * from "../src/lib/apiAnythingConfig";
