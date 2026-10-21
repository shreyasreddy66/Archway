import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { DescribeTransitGatewaysCommand, DescribeVpcPeeringConnectionsCommand } from "@aws-sdk/client-ec2";
import { graphSchema, type CollectorResult } from "@aws-diagrammer/shared";

import { buildNetworkGraph } from "../graph/buildNetworkGraph.js";
import { collectEc2Region, ec2Collector } from "./ec2.js";
import { externalStubId } from "./ec2Routes.js";
import { createIsolatedEc2Client, loadEc2RegionFixture, mockEc2Fixtures, type Ec2RegionFixture } from "./test/ec2Mock.js";

const west = "us-gov-west-1";
const context = { partition: "aws-us-gov", accountId: "111122223333", region: west } as const;
const arn = (resource: string): string => `arn:aws-us-gov:ec2:${west}:111122223333:${resource}`;
const hub = arn("transit-gateway/tgw-fixture-hub");
const peering = arn("vpc-peering-connection/pcx-fixture-ab");

let fixtures: Ec2RegionFixture;
let mock: ReturnType<typeof mockEc2Fixtures>;

beforeEach(async () => {
  fixtures = await loadEc2RegionFixture(west);
  mock = mockEc2Fixtures({ [west]: fixtures });
});

afterEach(() => {
  mock.restore();
});

const collect = (): Promise<CollectorResult> => collectEc2Region(createIsolatedEc2Client(west), context);
const edgesOf = (result: CollectorResult, kind: string) =>
  result.edges.filter((edge) => edge.kind === kind).map((edge) => [edge.source, edge.target, edge.label]);

describe("transit gateways and VPC peering", () => {
  test("normalizes collected transit gateways and active peering connections", async () => {
    const result = await collect();
    const byId = new Map(result.nodes.map((node) => [node.id, node]));

    expect(byId.get(hub)).toMatchObject({ type: "ec2:transit-gateway", name: "fixture-hub" });
    expect(byId.get(hub)?.parentId).toBeUndefined();
    expect(byId.has(arn("transit-gateway/tgw-fixture-old"))).toBe(false);
    expect(byId.get(peering)).toMatchObject({
      type: "ec2:vpc-peering-connection",
      name: "fixture-a-to-b",
      attrs: { status: "active", requesterVpcId: "vpc-fixture-a", accepterVpcId: "vpc-fixture-b" },
    });
    expect(byId.has(arn("vpc-peering-connection/pcx-fixture-rejected"))).toBe(false);
  });

  test("emits VPC → transit gateway attachment edges and skips non-VPC attachments", async () => {
    const result = await collect();
    const sharedStub = externalStubId(context, "tgw-fixture-shared");

    expect(edgesOf(result, "tgw-attachment")).toEqual([
      [arn("vpc/vpc-fixture-a"), hub, "tgw-attach-fixture-a"],
      [arn("vpc/vpc-fixture-b"), sharedStub, "tgw-attach-fixture-b"],
    ]);
  });

  test("cross-account transit gateways and peers become stubs with the owner recorded", async () => {
    const result = await collect();
    const byId = new Map(result.nodes.map((node) => [node.id, node]));
    const remote = externalStubId({ ...context, region: "us-gov-east-1" }, "vpc-fixture-remote");

    expect(byId.get(externalStubId(context, "tgw-fixture-shared"))).toMatchObject({
      type: "external:transit-gateway",
      attrs: { ownerAccountId: "123456789012", crossAccount: true },
    });
    expect(byId.get(remote)).toMatchObject({
      type: "external:vpc",
      attrs: { ownerAccountId: "123456789012", crossAccount: true, remoteRegion: "us-gov-east-1" },
    });
    expect(edgesOf(result, "peering")).toEqual([
      [arn("vpc/vpc-fixture-a"), arn("vpc/vpc-fixture-b"), "pcx-fixture-ab"],
      [arn("vpc/vpc-fixture-b"), remote, "pcx-fixture-xacct"],
    ]);
  });

  test("routes to collected transit gateways and peerings target the real nodes", async () => {
    const result = await collect();
    const routeTargets = result.edges.filter((edge) => edge.kind === "route").map((edge) => edge.target);

    expect(routeTargets).toContain(hub);
    expect(routeTargets).toContain(peering);
    expect(result.nodes.some((node) => node.id === externalStubId(context, "tgw-fixture-hub"))).toBe(false);
    expect(result.nodes.some((node) => node.id === externalStubId(context, "pcx-fixture-ab"))).toBe(false);
  });

  test("denied transit and peering reads warn and fall back to route stubs", async () => {
    const denied = Object.assign(new Error("denied"), { name: "UnauthorizedOperation" });
    mock.on(DescribeTransitGatewaysCommand).rejects(denied);
    mock.on(DescribeVpcPeeringConnectionsCommand).rejects(denied);
    const result = await collect();

    expect(result.warnings.filter((warning) => warning.code === "access-denied")).toHaveLength(2);
    expect(result.nodes.some((node) => node.id === externalStubId(context, "tgw-fixture-hub"))).toBe(true);
    expect(edgesOf(result, "peering")).toEqual([]);
  });

  test("builds a valid graph and declares the new actions", async () => {
    const { graph } = buildNetworkGraph({ partition: "aws-us-gov", regions: [west], results: [await collect()] });

    expect(graphSchema.safeParse(graph).success).toBe(true);
    expect(ec2Collector.iamActions).toEqual(
      expect.arrayContaining([
        "ec2:DescribeTransitGateways",
        "ec2:DescribeTransitGatewayAttachments",
        "ec2:DescribeVpcPeeringConnections",
      ]),
    );
  });
});
