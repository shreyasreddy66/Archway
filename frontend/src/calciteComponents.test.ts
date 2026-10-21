import { describe, expect, test } from "@jest/globals";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const sourceRoot = dirname(fileURLToPath(import.meta.url));

const listSources = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        return entry.name === "test" ? [] : listSources(path);
      }
      return /\.tsx$/u.test(entry.name) && !entry.name.includes(".test.") ? [path] : [];
    }),
  );
  return nested.flat();
};

const kebab = (name: string): string => name.replace(/(?<!^)([A-Z])/gu, "-$1").toLowerCase();

describe("Calcite component registration", () => {
  test("registers every Calcite component the app renders", async () => {
    const used = new Set<string>();
    for (const file of await listSources(sourceRoot)) {
      for (const [name] of (await readFile(file, "utf8")).matchAll(/\bCalcite[A-Z][A-Za-z]+/gu)) {
        used.add(kebab(name));
      }
    }
    const registry = await readFile(join(sourceRoot, "calciteComponents.ts"), "utf8");
    const registered = new Set(
      [...registry.matchAll(/components\/(calcite-[a-z-]+)";/gu)].map((match) => match[1] ?? ""),
    );

    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((name) => !registered.has(name)).sort()).toEqual([]);
  });

  test("the application entry point loads the registry before rendering", async () => {
    const main = await readFile(join(sourceRoot, "main.tsx"), "utf8");
    expect(main).toMatch(/import "\.\/calciteComponents\.js";/u);
    expect(main.indexOf("./calciteComponents.js")).toBeLessThan(main.indexOf("createRoot("));
  });
});
