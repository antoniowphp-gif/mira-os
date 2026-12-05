import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function macosReleaseArtifactsAvailable(arm64Skipped, intelSkipped) {
  const states = [arm64Skipped, intelSkipped];
  if (states.some((state) => state !== "true" && state !== "false")) {
    throw new Error('macOS artifact skip outputs must be either "true" or "false".');
  }
  if (arm64Skipped !== intelSkipped) {
    throw new Error("both macOS architectures must be skipped or built together.");
  }
  return arm64Skipped === "false";
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [arm64Skipped, intelSkipped] = process.argv.slice(2);
  const available = macosReleaseArtifactsAvailable(arm64Skipped, intelSkipped);
  process.stdout.write(`available=${available}\n`);
}
