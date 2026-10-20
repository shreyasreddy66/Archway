import { describe, expect, test } from "@jest/globals";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  discoverProfiles,
  getDefaultAwsConfigPath,
  parseProfileMetadata,
} from "./profiles.js";

const fixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures/aws/config/config",
);

describe("profile discovery", () => {
  test("returns sorted safe profile metadata from the injected fixture", async () => {
    const source = await readFile(fixturePath, "utf8");
    const profiles = parseProfileMetadata(source);

    expect(profiles.map(({ name }) => name)).toEqual([
      "default",
      "process-profile",
      "role-profile",
      "sso-profile",
    ]);
    expect(profiles.find(({ name }) => name === "role-profile")).toMatchObject({
      kind: "role",
      region: "us-gov-east-1",
      supported: true,
    });
    expect(profiles.find(({ name }) => name === "sso-profile")).toMatchObject({
      supported: false,
      unsupportedReason: "IAM Identity Center profiles are not supported in v1",
    });
  });

  test("does not expose credential or process values", () => {
    const serialized = JSON.stringify(
      parseProfileMetadata(`
[profile guarded]
region = us-east-1
aws_access_key_id = fixture-access-value
aws_secret_access_key = fixture-secret-value
credential_process = executable --sensitive-argument
source_profile = secret-source-name
role_arn = arn:aws:iam::111122223333:role/FixtureRole
`),
    );

    expect(serialized).not.toContain("fixture-access-value");
    expect(serialized).not.toContain("fixture-secret-value");
    expect(serialized).not.toContain("sensitive-argument");
    expect(serialized).not.toContain("secret-source-name");
    expect(serialized).not.toContain("FixtureRole");
  });

  test("reports environment-credential state without returning values", async () => {
    const source = await readFile(fixturePath, "utf8");
    const catalog = await discoverProfiles(
      {
        environment: {
          AWS_ACCESS_KEY_ID: "fixture-access-value",
          AWS_SECRET_ACCESS_KEY: "fixture-secret-value",
        },
        path: "injected-config",
      },
      () => Promise.resolve(source),
    );

    expect(catalog.usingEnvironmentCredentials).toBe(true);
    expect(JSON.stringify(catalog)).not.toContain("fixture-access-value");
    expect(JSON.stringify(catalog)).not.toContain("fixture-secret-value");
  });

  test("returns a safe empty catalog for a missing config", async () => {
    const missing = Object.assign(new Error("missing"), { code: "ENOENT" });

    await expect(
      discoverProfiles(
        { environment: {}, path: "missing-config" },
        () => Promise.reject(missing),
      ),
    ).resolves.toEqual({
      profiles: [],
      usingEnvironmentCredentials: false,
    });
  });

  test("does not swallow non-missing read errors", async () => {
    await expect(
      discoverProfiles(
        { environment: {}, path: "denied-config" },
        () => Promise.reject(Object.assign(new Error("denied"), { code: "EACCES" })),
      ),
    ).rejects.toThrow("denied");
  });

  test("builds the default path from an injected home directory", () => {
    expect(getDefaultAwsConfigPath("/fixture-home").replaceAll("\\", "/")).toBe(
      "/fixture-home/.aws/config",
    );
  });
});
