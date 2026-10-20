import { describe, expect, test } from "@jest/globals";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

type WorkspaceBuild = Readonly<{ name: string; sources: readonly string[]; output: string }>;
type StartScript = Readonly<{
  staleWorkspaces: (
    root: string,
    builds: readonly WorkspaceBuild[],
    mtimeOf: (path: string) => number | undefined,
  ) => string[];
  workspaceBuilds: readonly WorkspaceBuild[];
}>;

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const loadStartScript = async (): Promise<StartScript> =>
  (await import(pathToFileURL(join(repositoryRoot, "scripts", "start.mjs")).href)) as StartScript;

const root = "/repo";
const builds: readonly WorkspaceBuild[] = [
  { name: "shared", sources: ["src"], output: "dist/index.js" },
  { name: "frontend", sources: ["src", "index.html"], output: "dist/index.html" },
];

describe("npm start build-if-needed", () => {
  test("builds nothing when every output is newer than its inputs", async () => {
    const { staleWorkspaces } = await loadStartScript();
    const times = new Map([
      [join(root, "shared", "src"), 1],
      [join(root, "shared", "dist/index.js"), 2],
      [join(root, "frontend", "src"), 1],
      [join(root, "frontend", "index.html"), 1],
      [join(root, "frontend", "dist/index.html"), 3],
    ]);
    expect(staleWorkspaces(root, builds, (path) => times.get(path))).toEqual([]);
  });

  test("rebuilds a workspace whose output is missing or older than an input", async () => {
    const { staleWorkspaces } = await loadStartScript();
    const times = new Map([
      [join(root, "shared", "src"), 1],
      [join(root, "frontend", "src"), 1],
      [join(root, "frontend", "index.html"), 5],
      [join(root, "frontend", "dist/index.html"), 3],
    ]);
    expect(staleWorkspaces(root, builds, (path) => times.get(path))).toEqual(["shared", "frontend"]);
  });

  test("builds shared first and serves from the backend build", async () => {
    const { workspaceBuilds } = await loadStartScript();
    const manifest = JSON.parse(await readFile(join(repositoryRoot, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };

    expect(workspaceBuilds.map(({ name }) => name)).toEqual(["shared", "backend", "frontend"]);
    expect(manifest.scripts.start).toBe("node scripts/start.mjs");
    expect(manifest.scripts.build).toBe(
      "npm run build -w shared && npm run build -w backend && npm run build -w frontend",
    );
  });
});
