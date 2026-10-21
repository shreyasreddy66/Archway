import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { findFixtureViolations } from "../collectors/test/fixtureAudit.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const accountRoot = resolve(repositoryRoot, "fixtures/aws/accounts/arcgis-enterprise");
const generator = join(accountRoot, "generate.mjs");

const listFiles = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) =>
      entry.isDirectory() ? listFiles(join(directory, entry.name)) : Promise.resolve([join(directory, entry.name)]),
    ),
  );
  return nested.flat();
};

let output: string;
beforeEach(async () => {
  output = await mkdtemp(join(tmpdir(), "aws-diagrammer-arcgis-"));
});
afterEach(async () => {
  await rm(output, { recursive: true, force: true });
});

describe("ArcGIS Enterprise fixture generator", () => {
  test("reproduces every committed fixture file byte for byte, and the output is scrubbed", async () => {
    await promisify(execFile)(process.execPath, [generator, output]);
    const generated = (await listFiles(output)).map((file) => relative(output, file)).sort();
    const committed = (await listFiles(accountRoot))
      .map((file) => relative(accountRoot, file))
      .filter((file) => file !== "generate.mjs")
      .sort();

    expect(generated).toEqual(committed);
    for (const file of generated) {
      const content = await readFile(join(output, file), "utf8");
      expect({ file, same: content === (await readFile(join(accountRoot, file), "utf8")) }).toEqual({ file, same: true });
      if (file.endsWith(".json")) {
        expect({ file, violations: findFixtureViolations(JSON.parse(content) as unknown) }).toEqual({ file, violations: [] });
      }
    }
  });
});
