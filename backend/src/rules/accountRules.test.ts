import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createRulesService, getDefaultAccountRulesPath, readAccountRules, writeAccountRule } from "./accountRules.js";
import { bundledExampleRulesPath } from "./rulesFile.js";

const account = "111122223333";
const other = "444455556666";
let sandbox: string;
let storePath: string;

beforeEach(async () => {
  sandbox = await mkdtemp(join(tmpdir(), "aws-diagrammer-account-rules-"));
  storePath = join(sandbox, "account-rules.json");
});

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

const service = () =>
  createRulesService({
    rulesDirectory: join(sandbox, "rules"),
    legacyPath: join(sandbox, "tag-rules.yaml"),
    examplePath: bundledExampleRulesPath,
    accountRulesPath: storePath,
  });

const writeRules = async (name: string, prefix: string): Promise<void> => {
  await mkdir(join(sandbox, "rules"), { recursive: true });
  const text = (await readFile(bundledExampleRulesPath, "utf8")).replace(/tagPrefix: \S+/u, `tagPrefix: ${prefix}`);
  await writeFile(join(sandbox, "rules", name), text);
};

describe("account rules store", () => {
  test("the default path is under the app directory", () => {
    expect(getDefaultAccountRulesPath("/home/example")).toBe(join("/home/example", ".aws-diagrammer", "account-rules.json"));
  });

  test("round-trips choices, sorted by account, through an atomic write", async () => {
    expect(await readAccountRules(storePath)).toEqual({});
    await writeAccountRule(storePath, other, "b.yaml");
    await writeAccountRule(storePath, account, "a.yaml");
    expect(await readAccountRules(storePath)).toEqual({ [account]: "a.yaml", [other]: "b.yaml" });
    expect(Object.keys(JSON.parse(await readFile(storePath, "utf8")) as object)).toEqual([account, other]);
    expect((await readdir(sandbox)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  test("quarantines a malformed store and starts empty", async () => {
    await writeFile(storePath, '{"not-an-account":"../x.yaml"}');
    expect(await readAccountRules(storePath, undefined, () => "fixed")).toEqual({});
    expect((await readdir(sandbox)).sort()).toEqual(["account-rules.json.invalid-fixed"]);
  });

  test("rejects invalid account IDs and file IDs", async () => {
    await expect(writeAccountRule(storePath, "12345", "a.yaml")).rejects.toThrow();
    await expect(writeAccountRule(storePath, account, "../a.yaml")).rejects.toThrow();
  });
});

describe("rules service", () => {
  test("serves the default until an account chooses a listed file, then that file", async () => {
    await writeRules("tag-rules.acme.yaml", "Acme");
    const rules = service();
    expect(await rules.loadRules(account)).toMatchObject({ source: "example", fileName: "tag-rules.example.yaml" });
    expect(await rules.chooseRules(account, "tag-rules.acme.yaml")).toBe(true);
    const chosen = await rules.loadRules(account);
    expect(chosen.status === "ok" ? [chosen.fileName, chosen.rules.system.tagPrefix] : []).toEqual(["tag-rules.acme.yaml", "Acme"]);
    expect(await rules.loadRules(other)).toMatchObject({ source: "example" });
    expect(await rules.loadRules()).toMatchObject({ source: "example" });
  });

  test("refuses unlisted IDs and falls back when a chosen file disappears", async () => {
    await writeRules("tag-rules.acme.yaml", "Acme");
    const rules = service();
    expect(await rules.chooseRules(account, "missing.yaml")).toBe(false);
    expect(await rules.chooseRules(account, "tag-rules.acme.yaml")).toBe(true);
    await rm(join(sandbox, "rules", "tag-rules.acme.yaml"));
    expect(await rules.loadRules(account)).toMatchObject({ source: "example" });
  });
});
