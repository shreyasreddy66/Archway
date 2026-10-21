import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DescribeInstancesCommand,
  DescribeInternetGatewaysCommand,
  DescribeNatGatewaysCommand,
  DescribeRouteTablesCommand,
  DescribeSecurityGroupsCommand,
  DescribeSubnetsCommand,
  DescribeTransitGatewayAttachmentsCommand,
  DescribeTransitGatewaysCommand,
  DescribeVpcPeeringConnectionsCommand,
  DescribeVpcEndpointsCommand,
  DescribeVpcsCommand,
  EC2Client,
} from "@aws-sdk/client-ec2";
import { mockClient } from "aws-sdk-client-mock";
import { z } from "zod";

import { isolatedClientConfig, nextTokenFields, replayPages } from "./fixtureHarness.js";

export const ec2FixtureOperations = [
  "DescribeVpcs",
  "DescribeSubnets",
  "DescribeRouteTables",
  "DescribeInternetGateways",
  "DescribeNatGateways",
  "DescribeVpcEndpoints",
  "DescribeInstances",
  "DescribeTransitGateways",
  "DescribeTransitGatewayAttachments",
  "DescribeVpcPeeringConnections",
  "DescribeSecurityGroups",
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
    DescribeInstances: fixtureFileSchema,
    DescribeTransitGateways: fixtureFileSchema,
    DescribeTransitGatewayAttachments: fixtureFileSchema,
    DescribeVpcPeeringConnections: fixtureFileSchema,
    DescribeSecurityGroups: fixtureFileSchema,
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
  DescribeInstances: "instances.json",
  DescribeTransitGateways: "transit-gateways.json",
  DescribeTransitGatewayAttachments: "transit-gateway-attachments.json",
  DescribeVpcPeeringConnections: "vpc-peering-connections.json",
  DescribeSecurityGroups: "security-groups.json",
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
      DescribeInstances: empty.DescribeInstances.pages,
      DescribeTransitGateways: empty.DescribeTransitGateways.pages,
      DescribeTransitGatewayAttachments: empty.DescribeTransitGatewayAttachments.pages,
      DescribeVpcPeeringConnections: empty.DescribeVpcPeeringConnections.pages,
      DescribeSecurityGroups: empty.DescribeSecurityGroups.pages,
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

export { pageForToken } from "./fixtureHarness.js";

/**
 * Builds an EC2 client that cannot reach the network or the default credential
 * chain, even if the SDK mock is not installed.
 */
export const createIsolatedEc2Client = (region: string): EC2Client =>
  new EC2Client(isolatedClientConfig(region));

const commands = {
  DescribeVpcs: DescribeVpcsCommand,
  DescribeSubnets: DescribeSubnetsCommand,
  DescribeRouteTables: DescribeRouteTablesCommand,
  DescribeInternetGateways: DescribeInternetGatewaysCommand,
  DescribeNatGateways: DescribeNatGatewaysCommand,
  DescribeVpcEndpoints: DescribeVpcEndpointsCommand,
  DescribeInstances: DescribeInstancesCommand,
  DescribeTransitGateways: DescribeTransitGatewaysCommand,
  DescribeTransitGatewayAttachments: DescribeTransitGatewayAttachmentsCommand,
  DescribeVpcPeeringConnections: DescribeVpcPeeringConnectionsCommand,
  DescribeSecurityGroups: DescribeSecurityGroupsCommand,
} as const;

/**
 * Installs an `aws-sdk-client-mock` stub on every EC2 client that replays the
 * given per-region fixtures. Any other command, or an unknown region, rejects.
 */
export const mockEc2Fixtures = (fixtures: Readonly<Record<string, Ec2RegionFixture>>) => {
  const mock = mockClient(EC2Client);
  mock.onAnyCommand().rejects(new Error("unmocked EC2 command"));
  for (const operation of ec2FixtureOperations) {
    const pagesByRegion = Object.fromEntries(
      Object.entries(fixtures).map(([region, fixture]) => [region, fixture[operation]]),
    );
    replayPages(mock, commands[operation], pagesByRegion, nextTokenFields, "EC2 fixture");
  }
  return mock;
};

export { findFixtureViolations, syntheticAccountIds, type FixtureViolation } from "./fixtureAudit.js";
