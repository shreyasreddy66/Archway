import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { rulesResponseSchema } from "@aws-diagrammer/shared";

import { bundledExampleRulesPath, evaluateRulesText, getDefaultRulesPath, loadRules } from "./rulesFile.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
let sandbox: string;
let userPath: string;

beforeEach(async () => {
  sandbox = await mkdtemp(join(tmpdir(), "aws-diagrammer-rules-"));
  userPath = join(sandbox, "tag-rules.yaml");
});

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

const otherPrefixRules = async (): Promise<string> =>
  (await readFile(bundledExampleRulesPath, "utf8")).replace(/tagPrefix: \S+/u, "tagPrefix: Acme");

describe("rules file loading", () => {
  test("the default user path is under the app directory", () => {
    expect(getDefaultRulesPath("/home/example")).toBe(join("/home/example", ".aws-diagrammer", "tag-rules.yaml"));
  });

  test("the bundled example is the repository's example config", async () => {
    expect(bundledExampleRulesPath).toBe(resolve(repositoryRoot, "config/tag-rules.example.yaml"));
    const response = await loadRules({ userPath, examplePath: bundledExampleRulesPath });
    expect(response).toMatchObject({ status: "ok", source: "example", fileName: "tag-rules.example.yaml" });
    expect(rulesResponseSchema.parse(response)).toEqual(response);
  });

  test("the user file wins over the example", async () => {
    await writeFile(userPath, await otherPrefixRules());
    const response = await loadRules({ userPath, examplePath: bundledExampleRulesPath });
    expect(response.status === "ok" ? [response.source, response.fileName, response.rules.system.tagPrefix] : []).toEqual([
      "user",
      "tag-rules.yaml",
      "Acme",
    ]);
  });

  test("invalid YAML reports the line without echoing the file", async () => {
    await writeFile(userPath, "system:\n  name: secret-value\n  bad: [unclosed\n");
    const response = await loadRules({ userPath, examplePath: bundledExampleRulesPath });
    expect(response).toMatchObject({ status: "invalid", source: "user" });
    expect(response.status === "invalid" ? response.error : "").toMatch(/^The file is not valid YAML/u);
    expect(JSON.stringify(response)).not.toContain("secret-value");
  });

  test("schema failures name the first failing path without echoing values", () => {
    const response = evaluateRulesText("system:\n  name: secret-value\n", "user", "tag-rules.yaml");
    expect(response.status).toBe("invalid");
    expect(response.status === "invalid" ? response.error : "").toMatch(/^system\.tagPrefix: /u);
    expect(JSON.stringify(response)).not.toContain("secret-value");
  });

  test("a non-object document is reported at the root", () => {
    const response = evaluateRulesText("just text", "example", "x.yaml");
    expect(response.status === "invalid" ? response.error : "").toMatch(/^\(root\): /u);
  });

  test("read errors other than a missing file propagate", async () => {
    const denied = Object.assign(new Error("EACCES"), { code: "EACCES" });
    await expect(
      loadRules({ userPath, examplePath: bundledExampleRulesPath, readText: () => Promise.reject(denied) }),
    ).rejects.toBe(denied);
  });
});
