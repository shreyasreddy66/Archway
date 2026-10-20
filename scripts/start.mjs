import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Build inputs and the output whose age proves the build is current, in build order. */
export const workspaceBuilds = [
  { name: "shared", sources: ["src", "package.json", "tsconfig.json"], output: "dist/index.js" },
  { name: "backend", sources: ["src", "package.json", "tsconfig.json"], output: "dist/index.js" },
  {
    name: "frontend",
    sources: ["src", "index.html", "package.json", "vite.config.ts", "scripts"],
    output: "dist/index.html",
  },
];

/** Newest modification time under a file or directory, or undefined if absent. */
export const newestModificationTime = (path) => {
  let stats;
  try {
    stats = statSync(path);
  } catch {
    return undefined;
  }
  if (!stats.isDirectory()) {
    return stats.mtimeMs;
  }
  return readdirSync(path).reduce(
    (newest, entry) => Math.max(newest, newestModificationTime(join(path, entry)) ?? 0),
    stats.mtimeMs,
  );
};

/** Names of workspaces whose output is missing or older than any input. */
export const staleWorkspaces = (root, builds, mtimeOf) =>
  builds
    .filter(({ name, sources, output }) => {
      const built = mtimeOf(join(root, name, output));
      return (
        built === undefined ||
        sources.some((source) => (mtimeOf(join(root, name, source)) ?? 0) > built)
      );
    })
    .map(({ name }) => name);

const runNpm = (args) => {
  const npmCli = process.env.npm_execpath;
  const result =
    npmCli === undefined
      ? spawnSync("npm", args, { cwd: repositoryRoot, stdio: "inherit", shell: true })
      : spawnSync(process.execPath, [npmCli, ...args], { cwd: repositoryRoot, stdio: "inherit" });
  return result.status ?? 1;
};

const main = () => {
  const stale = staleWorkspaces(repositoryRoot, workspaceBuilds, newestModificationTime);
  if (stale.length > 0) {
    process.stdout.write(`Building (${stale.join(", ")} out of date)\n`);
    const status = runNpm(["run", "build"]);
    if (status !== 0) {
      process.exitCode = status;
      return;
    }
  }
  const server = spawnSync(process.execPath, [join(repositoryRoot, "backend", "dist", "index.js")], {
    cwd: repositoryRoot,
    stdio: "inherit",
  });
  process.exitCode = server.status ?? 1;
};

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
