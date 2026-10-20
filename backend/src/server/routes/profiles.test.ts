import { afterEach, describe, expect, test } from "@jest/globals";
import { EC2Client } from "@aws-sdk/client-ec2";
import { STSClient } from "@aws-sdk/client-sts";
import { mockClient } from "aws-sdk-client-mock";
import type { FastifyInstance } from "fastify";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadEndpointOverrides } from "../../aws/endpoints.js";
import { discoverProfiles, type ProfileCatalog } from "../../aws/profiles.js";
import { buildRegionCatalog, type SdkPartitionMetadata } from "../../aws/regions.js";
import { startAuthenticatedApp } from "../test/authenticatedApp.js";
import type { ProfileRouteDependencies } from "./profiles.js";

const fixtureRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../fixtures");
const configPath = resolve(fixtureRoot, "aws/config/config");

const sdkMetadata: SdkPartitionMetadata = {
  aws: ["aws-global", "us-east-1"],
  // us-gov-west-1 comes only from the endpoint override fixture.
  "aws-us-gov": ["aws-us-gov-global", "us-gov-east-1"],
  "aws-iso": ["us-iso-east-1"],
  "aws-iso-b": ["us-isob-east-1"],
};

let apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps = [];
});

const fixtureDependencies = (environment: Record<string, string> = {}): ProfileRouteDependencies => ({
  discoverProfiles: () => discoverProfiles({ environment, path: configPath }),
  regionCatalog: async (partition) =>
    buildRegionCatalog(
      partition,
      sdkMetadata,
      await loadEndpointOverrides({
        path: resolve(fixtureRoot, "config/endpoints.valid.yaml"),
      }),
    ),
});

const start = async (profiles: ProfileRouteDependencies) => {
  const started = await startAuthenticatedApp({ profiles });
  apps.push(started.app);
  return started;
};

describe("GET /api/profiles", () => {
  test("returns only the sanitized profile DTO from the fixture", async () => {
    const { app, headers } = await start(fixtureDependencies());
    const response = await app.inject({ method: "GET", url: "/api/profiles", headers });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      usingEnvironmentCredentials: false,
      profileSelectionEnabled: true,
      profiles: [
        { name: "default", kind: "default", region: "us-gov-west-1", supported: true },
        { name: "process-profile", kind: "credential-process", region: "us-east-1", supported: true },
        { name: "role-profile", kind: "role", region: "us-gov-east-1", supported: true },
        {
          name: "sso-profile",
          kind: "standard",
          region: "us-east-1",
          supported: false,
          unsupportedReason: "IAM Identity Center profiles are not supported in v1",
        },
      ],
    });
    expect(response.body).not.toMatch(/role_arn|credential_process|fixture-provider|sso_|source_profile/u);
  });

  test("reports active environment credentials and disables profile selection", async () => {
    const { app, headers } = await start(
      fixtureDependencies({ AWS_ACCESS_KEY_ID: "fixture-key", AWS_SECRET_ACCESS_KEY: "fixture-secret" }),
    );
    const response = await app.inject({ method: "GET", url: "/api/profiles", headers });

    expect(response.json()).toEqual({
      usingEnvironmentCredentials: true,
      profileSelectionEnabled: false,
      profiles: [],
    });
    expect(response.body).not.toContain("fixture-secret");
    expect(response.body).not.toContain("fixture-key");
  });

  test("never forwards unexpected catalog fields", async () => {
    const leaky = {
      usingEnvironmentCredentials: false,
      profiles: [{ name: "p", kind: "standard", supported: true, aws_secret_access_key: "s" }],
    } as unknown as ProfileCatalog;
    const { app, headers } = await start({
      ...fixtureDependencies(),
      discoverProfiles: () => Promise.resolve(leaky),
    });
    const response = await app.inject({ method: "GET", url: "/api/profiles", headers });

    expect(response.json()).toEqual({
      usingEnvironmentCredentials: false,
      profileSelectionEnabled: true,
      profiles: [{ name: "p", kind: "standard", supported: true }],
    });
  });

  test("returns a sanitized error when config parsing fails", async () => {
    const { app, headers } = await start({
      ...fixtureDependencies(),
      discoverProfiles: () => Promise.reject(new Error("bad line: aws_secret_access_key = s3cr3t")),
    });
    const response = await app.inject({ method: "GET", url: "/api/profiles", headers });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: "Unable to read the AWS profile configuration" });
  });
});

describe("GET /api/regions", () => {
  test("returns SDK metadata plus endpoint-override regions without an AWS call", async () => {
    const sts = mockClient(STSClient);
    const ec2 = mockClient(EC2Client);
    sts.onAnyCommand().rejects(new Error("unexpected AWS call"));
    ec2.onAnyCommand().rejects(new Error("unexpected AWS call"));
    try {
      const { app, headers } = await start(fixtureDependencies());
      const response = await app.inject({
        method: "GET",
        url: "/api/regions?partition=aws-us-gov",
        headers,
      });

      expect(response.json()).toEqual({ regions: ["us-gov-east-1", "us-gov-west-1"] });
      expect(sts.calls()).toHaveLength(0);
      expect(ec2.calls()).toHaveLength(0);
    } finally {
      sts.restore();
      ec2.restore();
    }
  });

  test.each(["/api/regions", "/api/regions?partition=aws-cn", "/api/regions?partition=aws&x=1"])(
    "rejects invalid input: %s",
    async (url) => {
      const { app, headers } = await start(fixtureDependencies());
      expect((await app.inject({ method: "GET", url, headers })).statusCode).toBe(400);
    },
  );
});

describe("profile route protection", () => {
  test.each(["/api/profiles", "/api/regions?partition=aws"])(
    "requires the session cookie and Host/Origin checks: %s",
    async (url) => {
      const { app, headers } = await start(fixtureDependencies());

      expect((await app.inject({ method: "GET", url, headers: { ...headers, cookie: "" } })).statusCode).toBe(401);
      expect(
        (await app.inject({ method: "GET", url, headers: { ...headers, origin: "http://attacker.test" } }))
          .statusCode,
      ).toBe(403);
      expect(
        (await app.inject({ method: "GET", url, headers: { ...headers, host: "attacker.test:80" } })).statusCode,
      ).toBe(403);
    },
  );
});
