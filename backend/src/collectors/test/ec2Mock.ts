import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DescribeInternetGatewaysCommand,
  DescribeNatGatewaysCommand,
  DescribeRouteTablesCommand,
  DescribeSubnetsCommand,
  DescribeVpcEndpointsCommand,
  DescribeVpcsCommand,
  EC2Client,
} from "@aws-sdk/client-ec2";
import { mockClient } from "aws-sdk-client-mock";
import { z } from "zod";

export const ec2FixtureOperations = [
  "DescribeVpcs",
  "DescribeSubnets",
  "DescribeRouteTables",
  "DescribeInternetGateways",
  "DescribeNatGateways",
  "DescribeVpcEndpoints",
] as const;

export type Ec2FixtureOperation = (typeof ec2FixtureOperations)[number];

const fixturePageSchema = z
  .record(z.string(), z.unknown())
  .refine((page) => !("$metadata" in page), "fixture pages must not contain $metadata")
  .refine(
    (page) => page.NextToken === undefined || typeof page.NextToken === "string",
    "NextToken must be a string",
  );

export type FixturePage = Readonly<Record<string, unknown>>;

const fixtureFileSchema = z.object({ pages: z.array(fixturePageSchema).min(1) }).strict();

const emptyRegionSchema = z
  .object({
    DescribeVpcs: fixtureFileSchema,
    DescribeSubnets: fixtureFileSchema,
    DescribeRouteTables: fixtureFileSchema,
    DescribeInternetGateways: fixtureFileSchema,
    DescribeNatGateways: fixtureFileSchema,
    DescribeVpcEndpoints: fixtureFileSchema,
  })
  .strict();

export type Ec2RegionFixture = Readonly<Record<Ec2FixtureOperation, readonly FixturePage[]>>;

const fixtureFileNames: Readonly<Record<Ec2FixtureOperation, string>> = {
  DescribeVpcs: "vpcs.json",
  DescribeSubnets: "subnets.json",
  DescribeRouteTables: "route-tables.json",
  DescribeInternetGateways: "internet-gateways.json",
  DescribeNatGateways: "nat-gateways.json",
  DescribeVpcEndpoints: "vpc-endpoints.json",
};

export const ec2FixtureRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../fixtures/aws/ec2",
);

const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, "utf8")) as unknown;

const fileExists = async (path: string): Promise<boolean> =>
  readFile(path).then(
    () => true,
    () => false,
  );

/**
 * Loads one region's fixtures: either an `empty.json` holding every operation
 * or one file per operation.
 */
export const loadEc2RegionFixture = async (
  region: string,
  root: string = ec2FixtureRoot,
): Promise<Ec2RegionFixture> => {
  const regionRoot = join(root, region);
  const emptyPath = join(regionRoot, "empty.json");
  if (await fileExists(emptyPath)) {
    const empty = emptyRegionSchema.parse(await readJson(emptyPath));
    return {
      DescribeVpcs: empty.DescribeVpcs.pages,
      DescribeSubnets: empty.DescribeSubnets.pages,
      DescribeRouteTables: empty.DescribeRouteTables.pages,
      DescribeInternetGateways: empty.DescribeInternetGateways.pages,
      DescribeNatGateways: empty.DescribeNatGateways.pages,
      DescribeVpcEndpoints: empty.DescribeVpcEndpoints.pages,
    };
  }
  const entries = await Promise.all(
    ec2FixtureOperations.map(
      async (operation) =>
        [
          operation,
          fixtureFileSchema.parse(await readJson(join(regionRoot, fixtureFileNames[operation])))
            .pages,
        ] as const,
    ),
  );
  return Object.fromEntries(entries) as Record<Ec2FixtureOperation, FixturePage[]>;
};

/** Returns the page requested by `NextToken`, following the fixture's token chain. */
export const pageForToken = (
  pages: readonly FixturePage[],
  nextToken: string | undefined,
): FixturePage => {
  const index =
    nextToken === undefined ? 0 : pages.findIndex((page) => page.NextToken === nextToken) + 1;
  const page = index === 0 && nextToken !== undefined ? undefined : pages[index];
  if (page === undefined) {
    throw new Error(`fixture has no page for NextToken ${String(nextToken)}`);
  }
  return page;
};

const networkDisabled = (): Promise<never> =>
  Promise.reject(new Error("network access is disabled in collector tests"));

/**
 * Builds an EC2 client that cannot reach the network or the default credential
 * chain, even if the SDK mock is not installed.
 */
export const createIsolatedEc2Client = (region: string): EC2Client =>
  new EC2Client({
    credentials: { accessKeyId: "fixture-key-id", secretAccessKey: "fixture-secret" },
    maxAttempts: 1,
    region,
    requestHandler: { handle: networkDisabled },
  });

type PagedInput = Readonly<{ NextToken?: string | undefined }>;

/**
 * Installs an `aws-sdk-client-mock` stub on every EC2 client that replays the
 * given per-region fixtures. Any other command, or an unknown region, rejects.
 */
export const mockEc2Fixtures = (fixtures: Readonly<Record<string, Ec2RegionFixture>>) => {
  const mock = mockClient(EC2Client);
  mock.onAnyCommand().rejects(new Error("unmocked EC2 command"));

  const replay =
    (operation: Ec2FixtureOperation) =>
    async (input: PagedInput, getClient: () => EC2Client): Promise<FixturePage> => {
      const region = await getClient().config.region();
      const fixture = fixtures[region];
      if (fixture === undefined) {
        throw new Error(`no EC2 fixture for region ${region}`);
      }
      return structuredClone(pageForToken(fixture[operation], input.NextToken));
    };

  mock.on(DescribeVpcsCommand).callsFake(replay("DescribeVpcs"));
  mock.on(DescribeSubnetsCommand).callsFake(replay("DescribeSubnets"));
  mock.on(DescribeRouteTablesCommand).callsFake(replay("DescribeRouteTables"));
  mock.on(DescribeInternetGatewaysCommand).callsFake(replay("DescribeInternetGateways"));
  mock.on(DescribeNatGatewaysCommand).callsFake(replay("DescribeNatGateways"));
  mock.on(DescribeVpcEndpointsCommand).callsFake(replay("DescribeVpcEndpoints"));
  return mock;
};

export type FixtureViolation = Readonly<{ path: string; reason: string }>;

const credentialKeyPattern =
  /^(?:accesskeyid|secretaccesskey|sessiontoken|aws_access_key_id|aws_secret_access_key|aws_session_token|credentials|password|secretstring|externalid)$/i;
const accessKeyPattern = /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/;
// Real EC2 resource IDs: a known prefix and 8 or 17 lowercase hex characters.
const realResourceIdPattern =
  /\b(?:vpc|subnet|rtb|rtbassoc|igw|nat|vpce|eni|eipalloc|vgw|tgw|pl|i|sg|acl)-(?:[0-9a-f]{17}|[0-9a-f]{8})\b/;
const accountIdPattern = /(?<!\d)\d{12}(?!\d)/g;
const ipv4Pattern = /(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\d.])/g;

export const syntheticAccountIds: readonly string[] = ["111122223333", "123456789012"];

// RFC 5737 documentation ranges, plus the default route.
const isDocumentationAddress = (octets: readonly number[]): boolean => {
  const [a, b, c, d] = octets;
  return (
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    (a === 0 && b === 0 && c === 0 && d === 0)
  );
};

const auditString = (value: string, path: string): FixtureViolation[] => {
  const violations: FixtureViolation[] = [];
  if (accessKeyPattern.test(value)) {
    violations.push({ path, reason: "access-key-shaped value" });
  }
  if (realResourceIdPattern.test(value)) {
    violations.push({ path, reason: "real AWS resource ID shape" });
  }
  for (const [accountId] of value.matchAll(accountIdPattern)) {
    if (!syntheticAccountIds.includes(accountId)) {
      violations.push({ path, reason: `non-synthetic account ID ${accountId}` });
    }
  }
  for (const match of value.matchAll(ipv4Pattern)) {
    if (!isDocumentationAddress(match.slice(1, 5).map(Number))) {
      violations.push({ path, reason: `non-documentation IPv4 address ${match[0]}` });
    }
  }
  return violations;
};

/** Recursively finds credential-shaped keys and non-synthetic identifiers. */
export const findFixtureViolations = (value: unknown, path = "$"): FixtureViolation[] => {
  if (typeof value === "string") {
    return auditString(value, path);
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findFixtureViolations(item, `${path}[${index}]`));
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => [
      ...(credentialKeyPattern.test(key)
        ? [{ path: `${path}.${key}`, reason: "credential-shaped key" }]
        : []),
      ...auditString(key, `${path}.${key}`),
      ...findFixtureViolations(item, `${path}.${key}`),
    ]);
  }
  return [];
};
