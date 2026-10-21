import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { DescribeSecurityGroupsCommand } from "@aws-sdk/client-ec2";
import { scanSchema, securityGroupSchema } from "@aws-diagrammer/shared";

import { buildNetworkGraph } from "../graph/buildNetworkGraph.js";
import { collectEc2Region, ec2Collector } from "./ec2.js";
import { normalizeSecurityGroups } from "./ec2SecurityGroups.js";
import { createIsolatedEc2Client, loadEc2RegionFixture, mockEc2Fixtures } from "./test/ec2Mock.js";

const west = "us-gov-west-1";
const context = { partition: "aws-us-gov", accountId: "111122223333", region: west } as const;

let mock: ReturnType<typeof mockEc2Fixtures>;

beforeEach(async () => {
  mock = mockEc2Fixtures({ [west]: await loadEc2RegionFixture(west) });
});

afterEach(() => {
  mock.restore();
});

const collect = () => collectEc2Region(createIsolatedEc2Client(west), context);

describe("security groups", () => {
  test("pages DescribeSecurityGroups into a sorted, schema-valid table", async () => {
    const result = await collect();
    const groups = result.securityGroups ?? [];

    expect(groups.map((group) => group.groupId)).toEqual(["sg-fixture-alb", "sg-fixture-db", "sg-fixture-web"]);
    expect(groups.every((group) => securityGroupSchema.safeParse(group).success)).toBe(true);
    expect(groups.find((group) => group.groupId === "sg-fixture-alb")).toEqual({
      groupId: "sg-fixture-alb",
      name: "fixture-alb",
      region: west,
      vpcId: "vpc-fixture-a",
      ingress: [{ protocol: "tcp", fromPort: 443, toPort: 443, cidrs: ["0.0.0.0/0"], ipv6Cidrs: ["::/0"], prefixListIds: [], groupIds: [] }],
      egress: [{ protocol: "-1", cidrs: ["0.0.0.0/0"], ipv6Cidrs: [], prefixListIds: [], groupIds: [] }],
    });
  });

  test("parses CIDR, IPv6, prefix-list, referenced-group, and self rules", async () => {
    const web = ((await collect()).securityGroups ?? []).find((group) => group.groupId === "sg-fixture-web");

    expect(web?.ingress).toEqual([
      { protocol: "tcp", fromPort: 22, toPort: 22, cidrs: [], ipv6Cidrs: [], prefixListIds: ["pl-fixture-admin"], groupIds: [] },
      { protocol: "tcp", fromPort: 443, toPort: 443, cidrs: [], ipv6Cidrs: [], prefixListIds: [], groupIds: ["sg-fixture-alb"] },
      { protocol: "tcp", fromPort: 9000, toPort: 9100, cidrs: [], ipv6Cidrs: [], prefixListIds: [], groupIds: ["sg-fixture-web"] },
    ]);
  });

  test("drops and reports a rule with no recognizable source", () => {
    const { securityGroups, warnings } = normalizeSecurityGroups(
      [{ GroupId: "sg-x", IpPermissions: [{ IpProtocol: "tcp", FromPort: 1, ToPort: 1 }], IpPermissionsEgress: [] }],
      context,
    );
    expect(securityGroups[0]?.ingress).toEqual([]);
    expect(warnings).toEqual([
      {
        service: "ec2",
        region: west,
        code: "unknown-rule",
        message: "1 security group rule(s) have no recognizable source or destination",
      },
    ]);
  });

  test("never produces canvas nodes or edges for security groups", async () => {
    const result = await collect();
    expect(result.nodes.some((node) => node.type.includes("security-group"))).toBe(false);
    expect(result.edges.some((edge) => edge.source.includes("sg-") || edge.target.includes("sg-"))).toBe(false);
  });

  test("a denied read warns and omits the table", async () => {
    mock.on(DescribeSecurityGroupsCommand).rejects(Object.assign(new Error("x"), { name: "UnauthorizedOperation" }));
    const result = await collect();

    expect(result.securityGroups).toBeUndefined();
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: "access-denied", message: expect.stringContaining("DescribeSecurityGroups") }),
    );
  });

  test("flows through graph building into a valid scan and stays optional for old scans", async () => {
    const built = buildNetworkGraph({ partition: "aws-us-gov", regions: [west], results: [await collect()] });
    const scan = {
      schemaVersion: 1,
      scanId: "00000000-0000-4000-8000-000000000001",
      scannedAt: "2026-10-21T00:00:00Z",
      appVersion: "0.1.0",
      identity: {
        accountId: "111122223333",
        principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/R/s",
        partition: "aws-us-gov",
      },
      regions: [west],
      graph: built.graph,
      warnings: built.warnings,
    };

    expect(built.securityGroups).toHaveLength(3);
    expect(scanSchema.safeParse({ ...scan, securityGroups: built.securityGroups }).success).toBe(true);
    expect(scanSchema.safeParse(scan).success).toBe(true);
    expect(ec2Collector.iamActions).toContain("ec2:DescribeSecurityGroups");
  });
});
