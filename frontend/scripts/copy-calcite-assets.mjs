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
const destination = join(frontendRoot, "public", "assets", "calcite");

if (!destination.startsWith(`${frontendRoot}${sep}`)) {
  throw new Error("Calcite asset destination must stay inside the frontend workspace");
}

await rm(destination, { force: true, recursive: true });
await mkdir(dirname(destination), { recursive: true });
await cp(source, destination, { recursive: true });
