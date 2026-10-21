import { describe, expect, test } from "@jest/globals";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { findFixtureViolations } from "./fixtureAudit.js";
import { fixtureRoot } from "./fixtureHarness.js";

const listJson = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? listJson(path) : entry.name.endsWith(".json") ? [path] : [];
    }),
  );
  return nested.flat().sort();
};

describe("fixture scrubbing audit", () => {
  test("every AWS fixture uses synthetic identifiers and no credentials", async () => {
    const files = await listJson(fixtureRoot);
    expect(files.length).toBeGreaterThan(8);
    for (const file of files) {
      const violations = findFixtureViolations(JSON.parse(await readFile(file, "utf8")) as unknown);
      expect({ file, violations }).toEqual({ file, violations: [] });
    }
  });

  test.each([
    ["peering connection", "pcx-0a1b2c3d4e5f67890"],
    ["TGW attachment", "tgw-attach-0a1b2c3d4e5f67890"],
    ["EFS file system", "fs-0a1b2c3d"],
    ["EFS mount target", "fsmt-0a1b2c3d4e5f67890"],
    ["launch template", "lt-0a1b2c3d4e5f67890"],
    ["instance", "i-0a1b2c3d4e5f67890"],
    ["security group", "sg-0a1b2c3d"],
  ])("flags a real %s ID shape", (_label, value) => {
    expect(findFixtureViolations({ Value: value })).not.toEqual([]);
  });

  test.each([
    "i-fixture-web-01",
    "fs-fixture-arcgis",
    "pcx-fixture-peer",
    "tgw-attach-fixture-a",
    "lt-fixture-web",
    "fixture-alb/50dc6c495c0c9188",
    "arn:aws-us-gov:elasticloadbalancing:us-gov-west-1:111122223333:loadbalancer/app/fixture-alb/50dc6c495c0c9188",
  ])("accepts synthetic value %p", (value) => {
    expect(findFixtureViolations({ Value: value })).toEqual([]);
  });
});
