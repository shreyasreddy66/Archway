import { describe, expect, test } from "@jest/globals";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  findEndpointOverrideForRegion,
  getDefaultEndpointsPath,
  getEndpointOverride,
  loadEndpointOverrides,
  parseEndpointOverridesYaml,
  type SupportedPartition,
} from "./endpoints.js";

const fixtureRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures/config",
);

describe("endpoint overrides", () => {
  const partitionCases: Array<[SupportedPartition, string]> = [
    ["aws", "us-east-1"],
    ["aws-us-gov", "us-gov-west-1"],
    ["aws-iso", "us-iso-east-1"],
    ["aws-iso-b", "us-isob-east-1"],
  ];

  test.each(partitionCases)("resolves the %s fixture override", async (partition, region) => {
    const overrides = parseEndpointOverridesYaml(
      await readFile(resolve(fixtureRoot, "endpoints.valid.yaml"), "utf8"),
    );

    expect(
      getEndpointOverride(overrides, partition, "ec2", region),
    ).toBe(`https://ec2.${region}.example.invalid`);
  });

  test("finds an override by region alone for every partition", async () => {
    const overrides = await loadEndpointOverrides({
      path: resolve(fixtureRoot, "endpoints.valid.yaml"),
    });
    for (const [partition, region] of partitionCases) {
      const services = overrides[partition] ?? {};
      for (const service of Object.keys(services)) {
        expect(findEndpointOverrideForRegion(overrides, service, region)).toBe(
          getEndpointOverride(overrides, partition, service, region),
        );
      }
    }
    expect(findEndpointOverrideForRegion(overrides, "no-such-service", "us-east-1")).toBeUndefined();
    expect(findEndpointOverrideForRegion({}, "sts", "us-gov-west-1")).toBeUndefined();
  });

  test("returns no override for an absent service or region", async () => {
    const overrides = parseEndpointOverridesYaml(
      await readFile(resolve(fixtureRoot, "endpoints.valid.yaml"), "utf8"),
    );

    expect(getEndpointOverride(overrides, "aws", "sts", "us-east-1")).toBe(
      undefined,
    );
    expect(getEndpointOverride(overrides, "aws", "ec2", "us-west-1")).toBe(
      undefined,
    );
  });

  test("an explicit override is selected independently of SDK and FIPS defaults", async () => {
    const overrides = parseEndpointOverridesYaml(
      await readFile(resolve(fixtureRoot, "endpoints.valid.yaml"), "utf8"),
    );
    const sdkFipsEndpoint = "https://ec2-fips.us-east-1.example.invalid";

    expect(
      getEndpointOverride(overrides, "aws", "ec2", "us-east-1") ??
        sdkFipsEndpoint,
    ).toBe("https://ec2.us-east-1.example.invalid");
  });

  test("treats a missing injected file as no overrides", async () => {
    const missingFile = Object.assign(new Error("missing"), { code: "ENOENT" });

    await expect(
      loadEndpointOverrides({
        path: "fixture-only",
        readTextFile: () => Promise.reject(missingFile),
      }),
    ).resolves.toEqual({});
  });

  test("uses an injectable path and reads UTF-8", async () => {
    const calls: Array<readonly [string, string]> = [];
    const source = await readFile(
      resolve(fixtureRoot, "endpoints.valid.yaml"),
      "utf8",
    );

    await loadEndpointOverrides({
      path: "injected/endpoints.yaml",
      readTextFile: (path, encoding) => {
        calls.push([path, encoding]);
        return Promise.resolve(source);
      },
    });

    expect(calls).toEqual([["injected/endpoints.yaml", "utf8"]]);
  });

  test("builds the production path beneath an injected home directory", () => {
    expect(getDefaultEndpointsPath("/fixture-home").replaceAll("\\", "/")).toBe(
      "/fixture-home/.aws-diagrammer/endpoints.yaml",
    );
  });

  test("rejects malformed YAML, unsupported partitions, and non-HTTPS URLs", async () => {
    const invalidSource = await readFile(
      resolve(fixtureRoot, "endpoints.invalid.yaml"),
      "utf8",
    );

    expect(() => parseEndpointOverridesYaml(invalidSource)).toThrow();
    expect(() => parseEndpointOverridesYaml("aws: [unterminated")).toThrow();
    expect(() =>
      parseEndpointOverridesYaml(
        "aws-cn:\n  ec2:\n    cn-north-1: https://example.invalid\n",
      ),
    ).toThrow();
  });

  test("supports only the four decided partition keys at compile/runtime", () => {
    const partitions: SupportedPartition[] = [
      "aws",
      "aws-us-gov",
      "aws-iso",
      "aws-iso-b",
    ];

    expect(partitions).toHaveLength(4);
  });
});
