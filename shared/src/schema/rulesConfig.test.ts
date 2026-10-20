import { describe, expect, test } from "@jest/globals";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  deriveTagKeys,
  expandRequiredTagKey,
  isConnectsToTagKey,
  parseRulesConfigYaml,
  rulesConfigSchema,
} from "./rulesConfig.js";

const fixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures/config/tag-rules.egis.yaml",
);

const validConfig = {
  system: {
    name: "OTHER",
    tagPrefix: "OTHER",
    subsystemSuffix: "Area",
    connectsToSuffix: "Calls",
    connectsToDelimiter: ":",
  },
  markings: { enabled: true, text: "INTERNAL", color: "#123abc" },
  defaults: { required: ["{prefix}.Area", "Owner"] },
  rules: [
    { types: ["ec2:*"], required: ["CostCenter"] },
    { key: "Environment", allowed: ["test", "prod"] },
  ],
  exempt: { types: ["ec2:route-table"] },
} as const;

describe("rulesConfigSchema", () => {
  test("parses the example YAML fixture", async () => {
    const source = await readFile(fixturePath, "utf8");
    const config = parseRulesConfigYaml(source);

    expect(config.system.name).toBe("EGIS");
    expect(config.rules).toHaveLength(2);
  });

  test.each([
    { ...validConfig, markings: { ...validConfig.markings, color: "green" } },
    { ...validConfig, defaults: { required: [] } },
    { ...validConfig, rules: [{ types: ["ec2:*"], required: [] }] },
    { ...validConfig, exempt: { types: ["same", "same"] } },
  ])("rejects invalid config sections", (candidate) => {
    expect(rulesConfigSchema.safeParse(candidate).success).toBe(false);
  });

  test("derives keys from a non-default prefix and expands placeholders", () => {
    const config = rulesConfigSchema.parse(validConfig);

    expect(deriveTagKeys(config)).toEqual({
      subsystem: "OTHER.Area",
      connectsTo: "OTHER.Calls",
    });
    expect(expandRequiredTagKey("{prefix}.Area", "OTHER")).toBe(
      "OTHER.Area",
    );
  });

  test.each(["OTHER.Calls", "OTHER.Calls.2", "OTHER.Calls.10"])(
    "recognizes connection key %s",
    (key) => {
      expect(
        isConnectsToTagKey(key, rulesConfigSchema.parse(validConfig)),
      ).toBe(true);
    },
  );

  test.each([
    "OTHER.Call",
    "OTHER.Calls.1",
    "OTHER.Calls.02",
    "OTHER.Calls.two",
    "OTHER.Calls.2.extra",
  ])("rejects near-match connection key %s", (key) => {
    expect(
      isConnectsToTagKey(key, rulesConfigSchema.parse(validConfig)),
    ).toBe(false);
  });
});
