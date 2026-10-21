import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const frontendRoot = resolve(scriptDirectory, "..");
const repositoryRoot = resolve(frontendRoot, "..");
const source = join(
  repositoryRoot,
  "node_modules",
  "@esri",
  "calcite-components",
  "dist",
  "cdn",
  "assets",
);
// Calcite resolves assets as `<assetPath>assets/<component>/...`, so the CDN
// `assets` folder is copied beneath the configured `/assets/calcite/` path.
export const assetRoot = join(frontendRoot, "public", "assets", "calcite");
export const destination = join(assetRoot, "assets");

if (!destination.startsWith(`${frontendRoot}${sep}`)) {
  throw new Error("Calcite asset destination must stay inside the frontend workspace");
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await rm(assetRoot, { force: true, recursive: true });
  await mkdir(dirname(destination), { recursive: true });
  await cp(source, destination, { recursive: true });
}
