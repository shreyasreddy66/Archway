import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  DescribeSubnetsCommand,
  DescribeVpcsCommand,
  type EC2Client,
} from "@aws-sdk/client-ec2";
import { collectorResultSchema } from "@aws-diagrammer/shared";

import { allowedAwsCommands } from "../aws/allowedCommands.js";
import { collectEc2, collectEc2Region, ec2Collector, normalizeSubnet, normalizeVpc } from "./ec2.js";
import {
  createIsolatedEc2Client,
  loadEc2RegionFixture,
  mockEc2Fixtures,
  type Ec2RegionFixture,
} from "./test/ec2Mock.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333", region: west } as const;
const arn = (resource: string): string => `arn:aws-us-gov:ec2:${west}:111122223333:${resource}`;

const sdkError = (name: string): Error => Object.assign(new Error(`${name}: detail arn:secret`), { name });

let fixtures: Record<string, Ec2RegionFixture>;
let mock: ReturnType<typeof mockEc2Fixtures>;
let clientRegions: string[];

const createClient = (region: string): EC2Client => {
  clientRegions.push(region);
  return createIsolatedEc2Client(region);
};

beforeEach(async () => {
  fixtures = { [west]: await loadEc2RegionFixture(west), [east]: await loadEc2RegionFixture(east) };
  mock = mockEc2Fixtures(fixtures);
  clientRegions = [];
});

afterEach(() => {
  mock.restore();
});

describe("EC2 collector: VPCs and subnets", () => {
  test("normalizes paginated VPC and subnet pages into stable IDs and parents", async () => {
    const result = collectorResultSchema.parse(await collectEc2Region(createClient(west), context));
    const byId = new Map(result.nodes.map((node) => [node.id, node]));
    const vpcAndSubnetIds = result.nodes
      .filter((node) => node.type === "ec2:vpc" || node.type === "ec2:subnet")
      .map((node) => node.id);

    expect(vpcAndSubnetIds).toEqual([
      arn("vpc/vpc-fixture-a"),
      arn("vpc/vpc-fixture-b"),
      arn("subnet/subnet-fixture-a1"),
      arn("subnet/subnet-fixture-a2"),
      arn("subnet/subnet-fixture-a3"),
      arn("subnet/subnet-fixture-b1"),
    ]);
    expect(byId.get(arn("vpc/vpc-fixture-a"))?.parentId).toBeUndefined();
    expect(byId.get(arn("subnet/subnet-fixture-a1"))?.parentId).toBe(arn("vpc/vpc-fixture-a"));
    expect(byId.get(arn("subnet/subnet-fixture-b1"))?.parentId).toBe(arn("vpc/vpc-fixture-b"));
    expect(result.warnings.filter((warning) => warning.code !== "route-blackhole")).toEqual([]);
  });

  test("preserves AZ, CIDR attributes, Name fallback, and tag-read state", async () => {
    const result = await collectEc2Region(createClient(west), context);
    const byId = new Map(result.nodes.map((node) => [node.id, node]));
    const vpcA = byId.get(arn("vpc/vpc-fixture-a"));
    const vpcB = byId.get(arn("vpc/vpc-fixture-b"));
    const subnetA1 = byId.get(arn("subnet/subnet-fixture-a1"));
    const subnetA3 = byId.get(arn("subnet/subnet-fixture-a3"));

    expect(vpcA).toMatchObject({
      name: "fixture-vpc-a",
      tags: { Name: "fixture-vpc-a", "Fixture.Subsystem": "portal" },
      tagReadState: "known",
      attrs: { resourceId: "vpc-fixture-a", cidr: "192.0.2.0/24", isDefault: false },
    });
    expect(vpcB).toMatchObject({ name: "vpc-fixture-b", tags: {}, tagReadState: "unknown" });
    expect(subnetA1).toMatchObject({
      type: "ec2:subnet",
      az: "us-gov-west-1a",
      name: "fixture-public-a",
      attrs: { cidr: "192.0.2.0/26", availabilityZoneId: "usgw1-az1", mapPublicIpOnLaunch: true },
    });
    expect(subnetA3).toMatchObject({ az: "us-gov-west-1b", name: "subnet-fixture-a3", tagReadState: "unknown" });
  });

  test("builds an ARN when the subnet response omits SubnetArn", () => {
    const node = normalizeSubnet(
      { SubnetId: "subnet-fixture-x", VpcId: "vpc-fixture-a", AvailabilityZone: "us-gov-west-1a", Tags: [] },
      arn("vpc/vpc-fixture-a"),
      context,
    );
    expect(node.id).toBe(arn("subnet/subnet-fixture-x"));
    expect(node.tagReadState).toBe("known");
    expect(normalizeVpc({ VpcId: "vpc-fixture-y", Tags: [{ Key: "Name", Value: " " }] }, context).name).toBe(
      "vpc-fixture-y",
    );
  });

  test("returns an empty result for an empty region", async () => {
    const result = await collectEc2Region(createClient(east), { ...context, region: east });
    expect(result).toEqual({ nodes: [], edges: [], warnings: [] });
  });

  test.each([
    ["AccessDenied", "access-denied"],
    ["UnauthorizedOperation", "access-denied"],
    ["RequestLimitExceeded", "throttled"],
    ["ThrottlingException", "throttled"],
    ["InternalError", "region-failed"],
  ])("turns a %s VPC failure into a %s warning", async (name, code) => {
    mock.on(DescribeVpcsCommand).rejects(sdkError(name));
    const result = await collectEc2Region(createClient(west), context);

    expect(result.nodes).toEqual([]);
    expect(result.warnings).toEqual([
      { service: "ec2", region: west, code, message: expect.stringContaining("DescribeVpcs") },
    ]);
    expect(JSON.stringify(result.warnings)).not.toContain("arn:secret");
  });

  test("keeps VPCs when subnet discovery is denied", async () => {
    mock.on(DescribeSubnetsCommand).rejects(sdkError("UnauthorizedOperation"));
    const result = await collectEc2Region(createClient(west), context);

    expect(result.nodes.filter((node) => node.type === "ec2:vpc")).toHaveLength(2);
    expect(result.nodes.filter((node) => node.type === "ec2:subnet")).toEqual([]);
    expect(result.edges.filter((edge) => edge.kind === "route" || edge.kind === "endpoint")).toEqual([]);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: "access-denied", message: expect.stringContaining("DescribeSubnets") }),
    );
  });

  test("warns on a malformed response instead of crashing", async () => {
    mock.on(DescribeVpcsCommand).resolves({ Vpcs: [{ CidrBlock: "192.0.2.0/24" }] });
    const result = await collectEc2Region(createClient(west), context);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["invalid-response"]);
    expect(result.nodes).toEqual([]);
  });

  test("drops and reports subnets whose VPC was not returned", async () => {
    mock.on(DescribeVpcsCommand).resolves({ Vpcs: [{ VpcId: "vpc-fixture-a" }] });
    const result = await collectEc2Region(createClient(west), context);

    expect(result.nodes.some((node) => node.id === arn("subnet/subnet-fixture-b1"))).toBe(false);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: "missing-parent", message: expect.stringContaining("1 subnet(s)") }),
    );
  });

  test("a failed region becomes a warning without rejecting other regions", async () => {
    const result = await collectEc2({
      partition: "aws-us-gov",
      accountId: "111122223333",
      regions: [west, "us-gov-central-9"],
      createClient,
    });

    expect(result.nodes.filter((node) => node.region === west).length).toBeGreaterThan(0);
    expect(result.nodes.filter((node) => node.region === "us-gov-central-9")).toEqual([]);
    expect(result.warnings.filter((warning) => warning.region === "us-gov-central-9")).toEqual([
      expect.objectContaining({ code: "region-failed" }),
    ]);
  });

  test("declared IAM actions and regions match the invoked commands", async () => {
    await collectEc2({
      partition: "aws-us-gov",
      accountId: "111122223333",
      regions: [west, east],
      createClient,
    });
    const invokedActions = [
      ...new Set(mock.calls().map((call) => `ec2:${call.args[0].constructor.name.replace(/Command$/u, "")}`)),
    ].sort();
    const allowedActions = allowedAwsCommands.map(({ action }) => action);

    expect(invokedActions).toEqual([...ec2Collector.iamActions].sort());
    expect(ec2Collector.iamActions.every((action) => allowedActions.includes(action))).toBe(true);
    expect(ec2Collector.regionScope).toBe("regional");
    expect(clientRegions.sort()).toEqual([east, west]);
  });
});
