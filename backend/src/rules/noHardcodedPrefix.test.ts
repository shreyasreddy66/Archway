import { describe, expect, test } from "@jest/globals";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const sourceRoots = ["shared/src", "backend/src", "frontend/src"];
const isTestFile = (path: string): boolean => /\.test\.tsx?$/u.test(path) || /[\\/]test[\\/]/u.test(path);

const sourceFiles = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        return sourceFiles(path);
      }
      return /\.tsx?$/u.test(entry.name) && !isTestFile(path) ? [path] : [];
    }),
  );
  return nested.flat();
};

describe("tag keys are never hard-coded", () => {
  test('no non-test source file contains "EGIS"', async () => {
    const files = (await Promise.all(sourceRoots.map((root) => sourceFiles(resolve(repositoryRoot, root))))).flat();
    const offenders: string[] = [];
    for (const file of files) {
      if ((await readFile(file, "utf8")).includes("EGIS")) {
        offenders.push(relative(repositoryRoot, file));
      }
    }
    expect(files.length).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
  });
});
