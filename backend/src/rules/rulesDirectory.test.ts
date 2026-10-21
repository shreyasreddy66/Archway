import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { rulesFilesResponseSchema } from "@aws-diagrammer/shared";

import { getDefaultRulesDirectory, listRulesFiles, loadRulesFileById, type RulesLocations } from "./rulesDirectory.js";
import { bundledExampleRulesPath } from "./rulesFile.js";

let sandbox: string;
let locations: RulesLocations;

beforeEach(async () => {
  sandbox = await mkdtemp(join(tmpdir(), "aws-diagrammer-rules-dir-"));
  locations = {
    rulesDirectory: join(sandbox, "rules"),
    legacyPath: join(sandbox, "tag-rules.yaml"),
    examplePath: bundledExampleRulesPath,
  };
});

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

const withPrefix = async (prefix: string): Promise<string> =>
  (await readFile(bundledExampleRulesPath, "utf8")).replace(/tagPrefix: \S+/u, `tagPrefix: ${prefix}`).replace(/name: \S+/u, `name: ${prefix}`);

describe("rules directory", () => {
  test("the default directory is under the app directory", () => {
    expect(getDefaultRulesDirectory("/home/example")).toBe(join("/home/example", ".aws-diagrammer", "rules"));
  });

  test("a missing directory lists only the example", async () => {
    expect(await listRulesFiles(locations)).toEqual([
      { id: "tag-rules.example.yaml", fileName: "tag-rules.example.yaml", source: "example", status: "ok", systemName: "EGIS", tagPrefix: "EGIS" },
    ]);
  });

  test("lists valid and invalid YAML files sorted by name, plus the legacy file; skips other names", async () => {
    await mkdir(locations.rulesDirectory);
    await writeFile(join(locations.rulesDirectory, "tag-rules.acme.yaml"), await withPrefix("Acme"));
    await writeFile(join(locations.rulesDirectory, "broken.yml"), "system:\n  name: secret-value\n");
    await writeFile(join(locations.rulesDirectory, "notes.txt"), "not rules");
    await writeFile(join(locations.rulesDirectory, ".hidden.yaml"), await withPrefix("Hidden"));
    await writeFile(locations.legacyPath, await withPrefix("Legacy"));

    const files = await listRulesFiles(locations);
    expect(files.map((file) => [file.id, file.source, file.status, file.tagPrefix])).toEqual([
      ["broken.yml", "user", "invalid", undefined],
      ["tag-rules.acme.yaml", "user", "ok", "Acme"],
      ["tag-rules.example.yaml", "example", "ok", "EGIS"],
      ["tag-rules.yaml", "user", "ok", "Legacy"],
    ]);
    expect(files[0]?.error).toMatch(/^system\.tagPrefix: /u);
    expect(JSON.stringify(files)).not.toContain("secret-value");
    expect(JSON.stringify(files)).not.toContain(sandbox);
    expect(rulesFilesResponseSchema.parse({ files })).toEqual({ files });
  });

  test("a directory file wins over the legacy file of the same name", async () => {
    await mkdir(locations.rulesDirectory);
    await writeFile(join(locations.rulesDirectory, "tag-rules.yaml"), await withPrefix("Directory"));
    await writeFile(locations.legacyPath, await withPrefix("Legacy"));
    expect((await listRulesFiles(locations)).filter((file) => file.id === "tag-rules.yaml").map((file) => file.tagPrefix)).toEqual([
      "Directory",
    ]);
  });

  test("loads a listed file by ID and refuses anything else, including path traversal", async () => {
    await mkdir(locations.rulesDirectory);
    await writeFile(join(locations.rulesDirectory, "tag-rules.acme.yaml"), await withPrefix("Acme"));
    const loaded = await loadRulesFileById(locations, "tag-rules.acme.yaml");
    expect(loaded?.status === "ok" ? loaded.rules.system.tagPrefix : undefined).toBe("Acme");
    expect(await loadRulesFileById(locations, "../tag-rules.yaml")).toBeUndefined();
    expect(await loadRulesFileById(locations, "missing.yaml")).toBeUndefined();
    expect(await loadRulesFileById(locations, "C:\\temp\\x.yaml")).toBeUndefined();
  });

  test("unreadable files are listed as invalid with a fixed reason; other directory errors propagate", async () => {
    const denied = Object.assign(new Error("EACCES /secret"), { code: "EACCES" });
    const files = await listRulesFiles({ ...locations, readDirectory: () => Promise.resolve(["a.yaml"]), readText: (path) => (path.endsWith("a.yaml") ? Promise.reject(denied) : readFile(path, "utf8")) });
    expect(files[0]).toEqual({ id: "a.yaml", fileName: "a.yaml", source: "user", status: "invalid", error: "The file could not be read" });
    await expect(listRulesFiles({ ...locations, readDirectory: () => Promise.reject(denied) })).rejects.toBe(denied);
  });
});
