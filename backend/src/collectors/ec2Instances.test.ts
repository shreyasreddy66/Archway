import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { DescribeInstancesCommand } from "@aws-sdk/client-ec2";
import type { CollectorResult } from "@aws-diagrammer/shared";

import { allowedAwsCommands } from "../aws/allowedCommands.js";
import { collectEc2Region, ec2Collector } from "./ec2.js";
import { normalizeInstances } from "./ec2Instances.js";
import { externalStubId } from "./ec2Routes.js";
import { createIsolatedEc2Client, loadEc2RegionFixture, mockEc2Fixtures, type Ec2RegionFixture } from "./test/ec2Mock.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333", region: west } as const;
const arn = (resource: string): string => `arn:aws-us-gov:ec2:${west}:111122223333:${resource}`;

let fixtures: Record<string, Ec2RegionFixture>;
let mock: ReturnType<typeof mockEc2Fixtures>;

beforeEach(async () => {
  fixtures = { [west]: await loadEc2RegionFixture(west), [east]: await loadEc2RegionFixture(east) };
  mock = mockEc2Fixtures(fixtures);
});

afterEach(() => {
  mock.restore();
});

const collect = (region = west): Promise<CollectorResult> =>
  collectEc2Region(createIsolatedEc2Client(region), { ...context, region });
const instances = (result: CollectorResult) => result.nodes.filter((node) => node.type === "ec2:instance");

describe("EC2 instances", () => {
  test("normalizes paginated reservations into instances in their subnets", async () => {
    const result = await collect();
    const web = instances(result).find((node) => node.id === arn("instance/i-fixture-web-01"));

    expect(instances(result).map((node) => node.id)).toEqual([
      arn("instance/i-fixture-appliance"),
      arn("instance/i-fixture-router"),
      arn("instance/i-fixture-stopped"),
      arn("instance/i-fixture-web-01"),
    ]);
    expect(web).toMatchObject({
      name: "fixture-web-01",
      parentId: arn("subnet/subnet-fixture-a2"),
      az: "us-gov-west-1a",
      tagReadState: "known",
      attrs: {
        resourceId: "i-fixture-web-01",
        instanceType: "m5.xlarge",
        state: "running",
        privateIp: "192.0.2.70",
        instanceProfileArn: "arn:aws-us-gov:iam::111122223333:instance-profile/fixture-web-profile",
        securityGroupIds: ["sg-fixture-web"],
        networkInterfaceIds: ["eni-fixture-web-01"],
      },
    });
  });

  test("omits terminated instances and keeps stopped ones with their state", async () => {
    const result = await collect();
    const ids = instances(result).map((node) => node.id);

    expect(ids).not.toContain(arn("instance/i-fixture-terminated"));
    expect(instances(result).find((node) => node.id === arn("instance/i-fixture-stopped"))).toMatchObject({
      name: "i-fixture-stopped",
      tagReadState: "unknown",
      attrs: { state: "stopped" },
    });
  });

  test("routes to a collected instance's ENI target the instance, with no stub", async () => {
    const result = await collect();
    const edge = result.edges.find((entry) => entry.label === "198.51.100.128/25");

    expect(edge?.target).toBe(arn("instance/i-fixture-appliance"));
    expect(result.nodes.some((node) => node.id === externalStubId(context, "eni-fixture-appliance"))).toBe(false);
  });

  test("keeps blackhole routes to a collected instance as attributes only", async () => {
    const result = await collect();
    expect(result.edges.some((edge) => edge.target === arn("instance/i-fixture-router"))).toBe(false);
  });

  test("an instance whose subnet and VPC were not returned is reported, not placed", () => {
    const result = normalizeInstances({
      context,
      vpcNodeIds: new Map(),
      subnetNodeIds: new Map(),
      instances: [{ InstanceId: "i-fixture-lost", SubnetId: "subnet-gone", VpcId: "vpc-gone" }],
    });
    expect(result.nodes).toEqual([]);
    expect(result.warnings).toEqual([expect.objectContaining({ code: "missing-parent" })]);
  });

  test("returns no instances for an empty region", async () => {
    expect(instances(await collect(east))).toEqual([]);
  });

  test.each([
    ["UnauthorizedOperation", "access-denied"],
    ["RequestLimitExceeded", "throttled"],
    ["InternalError", "region-failed"],
  ])("turns a %s DescribeInstances failure into a %s warning and keeps the network", async (name, code) => {
    mock.on(DescribeInstancesCommand).rejects(Object.assign(new Error(`${name} arn:secret`), { name }));
    const result = await collect();

    expect(instances(result)).toEqual([]);
    expect(result.nodes.some((node) => node.type === "ec2:vpc")).toBe(true);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code, message: expect.stringContaining("DescribeInstances") }),
    );
    expect(JSON.stringify(result.warnings)).not.toContain("arn:secret");
  });

  test("warns on a malformed reservation page", async () => {
    mock.on(DescribeInstancesCommand).resolves({ Reservations: [{ Instances: [{ InstanceType: "m5.large" }] }] });
    const result = await collect();
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: "invalid-response" }));
  });

  test("produces identical instances when reservation pages arrive in reverse order", async () => {
    const ordered = instances(await collect());
    mock.restore();
    const pages = fixtures[west]?.DescribeInstances ?? [];
    const reversed = [
      { ...pages[1], NextToken: "reversed-2" },
      { ...pages[0], NextToken: undefined },
    ];
    mock = mockEc2Fixtures({ [west]: { ...(fixtures[west] as Ec2RegionFixture), DescribeInstances: reversed } });

    expect(instances(await collect())).toEqual(ordered);
  });

  test("declares DescribeInstances, which is allowlisted, and never requests user data", () => {
    const actions: readonly string[] = allowedAwsCommands.map(({ action }) => action);

    expect(ec2Collector.iamActions).toContain("ec2:DescribeInstances");
    expect(actions).toContain("ec2:DescribeInstances");
    expect(actions.filter((action) => /Attribute|ConsoleOutput|PasswordData|UserData/u.test(action))).toEqual([]);
  });
});

describe("ec2Instances created dates", () => {
  test("records createdAt as an ISO string from the response (decision E6)", async () => {
    const { nodes } = await collect();
    for (const type of ["ec2:instance"]) {
      const created = nodes.filter((node) => node.type === type).map((node) => node.attrs.createdAt);
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((value) => typeof value === "string" && /^2026-\d{2}-\d{2}T08:00:00\.000Z$/u.test(value))).toBe(true);
    }
  });
});
