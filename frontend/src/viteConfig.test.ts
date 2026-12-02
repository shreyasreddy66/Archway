import { describe, expect, test } from "@jest/globals";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const configPath = resolve(dirname(fileURLToPath(import.meta.url)), "../vite.config.ts");

describe("Vite build configuration", () => {
  // Regression: a build started from `c:\…` (lowercase drive) bundled React
  // twice, and the app crashed on load with "Cannot read properties of null
  // (reading 'useRef')". Deduping React makes the bundle identical either way.
  test("dedupes React and React DOM", async () => {
    const source = await readFile(configPath, "utf8");
    const dedupe = /dedupe:\s*\[([^\]]*)\]/u.exec(source)?.[1] ?? "";
    expect(dedupe).toContain('"react"');
    expect(dedupe).toContain('"react-dom"');
  });
});
