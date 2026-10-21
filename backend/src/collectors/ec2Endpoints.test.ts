import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { DescribeVpcEndpointsCommand } from "@aws-sdk/client-ec2";
import { type CollectorResult } from "@aws-diagrammer/shared";

import { buildNetworkGraph } from "../graph/buildNetworkGraph.js";
import { collectEc2Region, ec2Collector } from "./ec2.js";
import { normalizeEndpoints } from "./ec2Endpoints.js";
import { externalStubId } from "./ec2Routes.js";
import { createIsolatedEc2Client, loadEc2RegionFixture, mockEc2Fixtures } from "./test/ec2Mock.js";

const west = "us-gov-west-1";
const context = { partition: "aws-us-gov", accountId: "111122223333", region: west } as const;
const arn = (resource: string): string => `arn:aws-us-gov:ec2:${west}:111122223333:${resource}`;

const vpcA = arn("vpc/vpc-fixture-a");
const subnetA1 = arn("subnet/subnet-fixture-a1");
const subnetA2 = arn("subnet/subnet-fixture-a2");
const subnetA3 = arn("subnet/subnet-fixture-a3");
const s3Endpoint = arn("vpc-endpoint/vpce-fixture-s3");
const stsEndpoint = arn("vpc-endpoint/vpce-fixture-sts");

let mock: ReturnType<typeof mockEc2Fixtures>;

beforeEach(async () => {
  mock = mockEc2Fixtures({ [west]: await loadEc2RegionFixture(west) });
});

afterEach(() => {
  mock.restore();
});

const collect = (): Promise<CollectorResult> => collectEc2Region(createIsolatedEc2Client(west), context);
const edgesOfKind = (result: CollectorResult, kind: string) =>
  result.edges.filter((edge) => edge.kind === kind).map((edge) => [edge.source, edge.target, edge.label]);

describe("VPC endpoints", () => {
  test("normalizes gateway and interface endpoint fixtures", async () => {
    const result = await collect();
    const byId = new Map(result.nodes.map((node) => [node.id, node]));

    expect(byId.get(s3Endpoint)).toMatchObject({
      type: "ec2:vpc-endpoint",
      parentId: vpcA,
      attachments: [],
      tagReadState: "unknown",
      attrs: { endpointType: "Gateway", serviceName: "fixture.service.s3", routeTableIds: ["rtb-fixture-main-a"] },
    });
    expect(byId.get(stsEndpoint)).toMatchObject({
      name: "fixture-sts-endpoint",
      parentId: vpcA,
      attachments: [subnetA2, subnetA3],
      attrs: { endpointType: "Interface", subnetIds: ["subnet-fixture-a2", "subnet-fixture-a3"] },
    });
  });

  test("emits endpoint and subnet-attachment edges in the correct direction", async () => {
    const result = await collect();

    // Traffic flows from subnets that route to the gateway endpoint.
    expect(edgesOfKind(result, "endpoint")).toEqual([
      [subnetA2, s3Endpoint, "pl-fixture-s3"],
      [subnetA3, s3Endpoint, "pl-fixture-s3"],
    ]);
    // Multi-subnet interface endpoints point at the subnets they have interfaces in.
    expect(edgesOfKind(result, "subnet-attachment")).toEqual([
      [stsEndpoint, subnetA2, undefined],
      [stsEndpoint, subnetA3, undefined],
    ]);
    expect(result.edges.some((edge) => edge.kind === "route" && edge.target === s3Endpoint)).toBe(false);
  });

  test("handles endpoints spanning multiple subnets without duplicating the resource", async () => {
    const result = await collect();
    const { graph } = buildNetworkGraph({ partition: "aws-us-gov", regions: [west], results: [result] });

    expect(graph.nodes.filter((node) => node.id === stsEndpoint)).toHaveLength(1);
    expect(graph.nodes.find((node) => node.id === stsEndpoint)?.parentId).toBe(vpcA);
  });

  test("places a single-subnet interface endpoint inside that subnet", () => {
    const result = normalizeEndpoints({
      context,
      vpcNodeIds: new Map([["vpc-fixture-a", vpcA]]),
      subnets: [{ subnetId: "subnet-fixture-a1", vpcId: "vpc-fixture-a", nodeId: subnetA1, az: "us-gov-west-1a" }],
      routeTables: [],
      endpoints: [
        {
          VpcEndpointId: "vpce-fixture-one",
          VpcEndpointType: "Interface",
          VpcId: "vpc-fixture-a",
          SubnetIds: ["subnet-fixture-a1", "subnet-fixture-a1"],
        },
      ],
    });

    expect(result.nodes).toEqual([
      expect.objectContaining({ parentId: subnetA1, az: "us-gov-west-1a", attachments: [] }),
    ]);
    expect(result.edges).toEqual([]);
  });

  test("warns, rather than crashes, on denied endpoint discovery", async () => {
    mock
      .on(DescribeVpcEndpointsCommand)
      .rejects(Object.assign(new Error("denied"), { name: "UnauthorizedOperation" }));
    const result = await collect();
    const stub = externalStubId(context, "vpce-fixture-s3");

    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: "access-denied", message: expect.stringContaining("DescribeVpcEndpoints") }),
    );
    expect(result.nodes.some((node) => node.type === "ec2:vpc-endpoint")).toBe(false);
    expect(result.nodes.find((node) => node.id === stub)?.type).toBe("external:vpc-endpoint");
    expect(edgesOfKind(result, "endpoint")).toEqual([
      [subnetA2, stub, "pl-fixture-s3"],
      [subnetA3, stub, "pl-fixture-s3"],
    ]);
    expect(() => buildNetworkGraph({ partition: "aws-us-gov", regions: [west], results: [result] })).not.toThrow();
  });

  test("exposes all network discovery through the single EC2 collector contract", async () => {
    const result = await collect();
    const types = new Set(result.nodes.map((node) => node.type));

    expect([...types].filter((type) => type.startsWith("ec2:")).sort()).toEqual([
      "ec2:instance",
      "ec2:internet-gateway",
      "ec2:nat-gateway",
      "ec2:route-table",
      "ec2:subnet",
      "ec2:transit-gateway",
      "ec2:vpc",
      "ec2:vpc-endpoint",
      "ec2:vpc-peering-connection",
    ]);
    expect(ec2Collector.iamActions).toContain("ec2:DescribeVpcEndpoints");
  });
});
