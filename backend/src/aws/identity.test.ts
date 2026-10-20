import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { IAMClient, ListAccountAliasesCommand } from "@aws-sdk/client-iam";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { resolveCredentialProvider } from "./credentials.js";
import {
  confirmIdentity,
  IdentityConfirmationError,
  type IdentityDependencies,
} from "./identity.js";

const fixtureRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../fixtures/aws");
const loadFixture = async (path: string): Promise<Record<string, unknown>> =>
  JSON.parse(await readFile(resolve(fixtureRoot, path), "utf8")) as Record<string, unknown>;

const secret = "fixture-secret-value";
const noNetwork = { handle: () => Promise.reject(new Error("network disabled")) };

type CredentialCall = Parameters<typeof resolveCredentialProvider>[0];

let sts: AwsClientStub<STSClient>;
let iam: AwsClientStub<IAMClient>;
let credentialCalls: CredentialCall[];
let clientRegions: string[];
let stsEndpoints: Array<string | undefined>;

const dependencies = (overrides: Partial<IdentityDependencies> = {}): IdentityDependencies => ({
  environment: { AWS_USE_FIPS_ENDPOINT: "false" },
  loadOverrides: () =>
    Promise.resolve({ "aws-us-gov": { sts: { "us-gov-west-1": "https://sts.example.invalid" } } }),
  resolveCredentials: (input) => {
    credentialCalls.push(input);
    return {
      baseSource: "profile",
      source: input.roleArn === undefined ? "profile" : "assume-role",
      provider: () => Promise.resolve({ accessKeyId: "fixture-key", secretAccessKey: secret }),
    };
  },
  createStsClient: (config) => {
    clientRegions.push(config.region);
    stsEndpoints.push(config.endpoint);
    return new STSClient({ ...config, maxAttempts: 1, requestHandler: noNetwork });
  },
  createIamClient: (config) => {
    clientRegions.push(config.region);
    return new IAMClient({ ...config, maxAttempts: 1, requestHandler: noNetwork });
  },
  ...overrides,
});

beforeEach(async () => {
  credentialCalls = [];
  clientRegions = [];
  stsEndpoints = [];
  sts = mockClient(STSClient);
  iam = mockClient(IAMClient);
  sts.on(GetCallerIdentityCommand).resolves(await loadFixture("sts/get-caller-identity.json"));
  iam.on(ListAccountAliasesCommand).resolves(await loadFixture("iam/list-account-aliases.json"));
});

afterEach(() => {
  sts.restore();
  iam.restore();
});

describe("confirmIdentity", () => {
  test("returns account ID, principal ARN, derived partition, and alias", async () => {
    const identity = await confirmIdentity({ region: "us-gov-west-1", profile: "gov" }, dependencies());

    expect(identity).toEqual({
      accountId: "111122223333",
      alias: "fixture-account",
      principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
      partition: "aws-us-gov",
    });
    expect(credentialCalls).toEqual([
      { environment: { AWS_USE_FIPS_ENDPOINT: "false" }, profile: "gov" },
    ]);
    expect(clientRegions).toEqual(["us-gov-west-1", "us-gov-west-1"]);
    expect(stsEndpoints).toEqual(["https://sts.example.invalid"]);
    expect(sts.commandCalls(GetCallerIdentityCommand)).toHaveLength(1);
    expect(iam.commandCalls(ListAccountAliasesCommand)).toHaveLength(1);
  });

  test("passes role ARN and external ID only to the credential resolver", async () => {
    const roleArn = "arn:aws-us-gov:iam::111122223333:role/ExampleRole";
    const identity = await confirmIdentity(
      { region: "us-gov-west-1", roleArn, externalId: "fixture-external-id" },
      dependencies(),
    );

    expect(credentialCalls[0]).toMatchObject({ roleArn, externalId: "fixture-external-id" });
    expect(JSON.stringify(identity)).not.toContain("fixture-external-id");
  });

  test.each([
    ["denied", () => iam.on(ListAccountAliasesCommand).rejects(new Error("AccessDenied"))],
    ["empty", () => iam.on(ListAccountAliasesCommand).resolves({ AccountAliases: [] })],
    ["malformed", () => iam.on(ListAccountAliasesCommand).resolves({ AccountAliases: [""] })],
  ])("omits the alias without an error when lookup is %s", async (_label, arrange) => {
    arrange();
    const identity = await confirmIdentity({ region: "us-gov-west-1" }, dependencies());

    expect(identity).not.toHaveProperty("alias");
    expect(identity.accountId).toBe("111122223333");
  });

  test.each([
    ["missing account", { Arn: "arn:aws-us-gov:sts::111122223333:assumed-role/R/s" }],
    ["malformed account", { Account: "12", Arn: "arn:aws-us-gov:sts::111122223333:assumed-role/R/s" }],
    ["unsupported partition", { Account: "111122223333", Arn: "arn:aws-cn:sts::111122223333:assumed-role/R/s" }],
    ["malformed ARN", { Account: "111122223333", Arn: "not-an-arn" }],
  ])("rejects malformed SDK output: %s", async (_label, output) => {
    sts.on(GetCallerIdentityCommand).resolves(output);
    await expect(confirmIdentity({ region: "us-gov-west-1" }, dependencies())).rejects.toBeInstanceOf(
      IdentityConfirmationError,
    );
  });

  test("converts STS and credential failures to a sanitized error", async () => {
    sts.on(GetCallerIdentityCommand).rejects(new Error(`ExpiredToken ${secret}`));
    const stsFailure = confirmIdentity({ region: "us-gov-west-1" }, dependencies());
    await expect(stsFailure).rejects.toThrow("Unable to confirm the AWS identity");
    await expect(stsFailure).rejects.not.toThrow(secret);

    const credentialFailure = confirmIdentity(
      { region: "us-gov-west-1" },
      dependencies({
        resolveCredentials: () => {
          throw new Error(`bad profile ${secret}`);
        },
      }),
    );
    await expect(credentialFailure).rejects.toBeInstanceOf(IdentityConfirmationError);
  });

  test("never returns credential fields", async () => {
    const identity = await confirmIdentity({ region: "us-gov-west-1" }, dependencies());
    const text = JSON.stringify(identity);

    expect(Object.keys(identity).sort()).toEqual(["accountId", "alias", "partition", "principalArn"]);
    expect(text).not.toContain(secret);
    expect(text).not.toContain("fixture-key");
    expect(text).not.toMatch(/secret|sessionToken|accessKey/iu);
  });
});
