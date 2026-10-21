import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  DescribeInternetGatewaysCommand,
  DescribeNatGatewaysCommand,
  DescribeRouteTablesCommand,
} from "@aws-sdk/client-ec2";
import { graphSchema, type CollectorResult } from "@aws-diagrammer/shared";

import { buildNetworkGraph } from "../graph/buildNetworkGraph.js";
import { collectEc2Region } from "./ec2.js";
import { type CollectedSubnet, externalStubId, normalizeRouteNetwork, type RouteInventory, type RouteTable, routeTableForSubnet, routeTarget, withRouteTableIds } from "./ec2Routes.js";
import {
  createIsolatedEc2Client,
  loadEc2RegionFixture,
  mockEc2Fixtures,
  type Ec2RegionFixture,
} from "./test/ec2Mock.js";

const west = "us-gov-west-1";
const context = { partition: "aws-us-gov", accountId: "111122223333", region: west } as const;
const arn = (resource: string): string => `arn:aws-us-gov:ec2:${west}:111122223333:${resource}`;
const stub = (id: string): string => externalStubId(context, id);

const subnetA1 = arn("subnet/subnet-fixture-a1");
const subnetA2 = arn("subnet/subnet-fixture-a2");
const subnetA3 = arn("subnet/subnet-fixture-a3");
const subnetB1 = arn("subnet/subnet-fixture-b1");
const igw = arn("internet-gateway/igw-fixture-a");
const nat = arn("natgateway/nat-fixture-a");

let fixtures: Record<string, Ec2RegionFixture>;
let mock: ReturnType<typeof mockEc2Fixtures>;

beforeEach(async () => {
  fixtures = { [west]: await loadEc2RegionFixture(west) };
  mock = mockEc2Fixtures(fixtures);
});

afterEach(() => {
  mock.restore();
});

const collect = (): Promise<CollectorResult> => collectEc2Region(createIsolatedEc2Client(west), context);
const routeEdges = (result: CollectorResult) =>
  result.edges
    .filter((edge) => edge.kind === "route")
    .map((edge) => `${edge.source} -> ${edge.target} [${edge.label ?? ""}]`);

describe("route table association", () => {
  const subnet = (subnetId: string, vpcId: string): CollectedSubnet => ({
    subnetId,
    vpcId,
    nodeId: subnetId,
    az: "us-gov-west-1a",
  });
  const tables: RouteTable[] = [
    { RouteTableId: "rtb-main", VpcId: "vpc-a", Associations: [{ Main: true }] },
    { RouteTableId: "rtb-explicit", VpcId: "vpc-a", Associations: [{ SubnetId: "subnet-1" }] },
    {
      RouteTableId: "rtb-old",
      VpcId: "vpc-a",
      Associations: [{ SubnetId: "subnet-2", AssociationState: { State: "disassociated" } }],
    },
  ];

  test("maps explicit and main route tables to subnets", () => {
    expect(routeTableForSubnet(subnet("subnet-1", "vpc-a"), tables)?.RouteTableId).toBe("rtb-explicit");
    expect(routeTableForSubnet(subnet("subnet-2", "vpc-a"), tables)?.RouteTableId).toBe("rtb-main");
    expect(routeTableForSubnet(subnet("subnet-3", "vpc-b"), tables)).toBeUndefined();
  });

  test("maps fixture subnets through explicit and main associations", async () => {
    const edges = routeEdges(await collect());

    expect(edges).toContain(`${subnetA1} -> ${igw} [0.0.0.0/0]`);
    expect(edges).toContain(`${subnetA2} -> ${nat} [0.0.0.0/0]`);
    expect(edges).toContain(`${subnetA3} -> ${nat} [0.0.0.0/0]`);
    expect(edges.some((edge) => edge.startsWith(`${subnetA1} -> ${nat}`))).toBe(false);
    expect(edges.some((edge) => edge.startsWith(subnetB1))).toBe(false);
  });
});

describe("route targets", () => {
  test("omits local and endpoint routes and prefers the instance over its ENI", () => {
    expect(routeTarget({ GatewayId: "local" })).toBeUndefined();
    expect(routeTarget({ GatewayId: "vpce-fixture-s3" })).toBeUndefined();
    expect(routeTarget({ InstanceId: "i-fixture", NetworkInterfaceId: "eni-fixture" })).toEqual({
      id: "i-fixture",
      kind: "instance",
    });
    expect(routeTarget({ GatewayId: "vgw-fixture" })).toEqual({ id: "vgw-fixture", kind: "vpn-gateway" });
    expect(routeTarget({ TransitGatewayId: "tgw-fixture" })).toEqual({
      id: "tgw-fixture",
      kind: "transit-gateway",
    });
  });

  test("emits subnet-to-IGW and subnet-to-NAT edges with CIDR labels and omits local routes", async () => {
    const result = await collect();
    const edges = routeEdges(result);

    expect(result.edges.every((edge) => edge.origin === "discovered")).toBe(true);
    expect(edges.some((edge) => edge.includes("[192.0.2.0/24]"))).toBe(false);
    expect(edges).toContain(`${subnetA1} -> ${igw} [0.0.0.0/0]`);
  });

  test("includes propagated routes", async () => {
    expect(routeEdges(await collect())).toContain(`${subnetA2} -> ${stub("vgw-fixture-a")} [203.0.113.0/24]`);
  });

  test("keeps blackhole routes in route-table attributes and warnings without edges", async () => {
    const result = await collect();
    const publicTable = result.nodes.find((node) => node.id === arn("route-table/rtb-fixture-public-a"));

    expect(publicTable?.attrs.blackholeRoutes).toEqual([
      { destination: "203.0.113.128/25", target: "i-fixture-router" },
    ]);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: "route-blackhole", message: expect.stringContaining("rtb-fixture-public-a") }),
    );
    expect(result.nodes.some((node) => node.id === stub("i-fixture-router"))).toBe(false);
    expect(routeEdges(result).some((edge) => edge.includes("203.0.113.128/25"))).toBe(false);
  });

  test("labels prefix-list destinations with the prefix-list ID", () => {
    const inventory: RouteInventory = {
      context,
      vpcNodeIds: new Map([["vpc-fixture-a", arn("vpc/vpc-fixture-a")]]),
      subnets: [{ subnetId: "subnet-fixture-a1", vpcId: "vpc-fixture-a", nodeId: subnetA1, az: "us-gov-west-1a" }],
      routeTables: [
        {
          RouteTableId: "rtb-fixture",
          VpcId: "vpc-fixture-a",
          Associations: [{ SubnetId: "subnet-fixture-a1" }],
          Routes: [{ DestinationPrefixListId: "pl-fixture-list", TransitGatewayId: "tgw-fixture" }],
        },
      ],
      internetGateways: [],
      natGateways: [],
    };
    expect(normalizeRouteNetwork(inventory).edges).toEqual([
      { source: subnetA1, target: stub("tgw-fixture"), kind: "route", origin: "discovered", label: "pl-fixture-list" },
    ]);
  });

  test("creates deterministic external stubs for ENI, VGW, and instance targets", async () => {
    mock.on(DescribeRouteTablesCommand).resolves({
      RouteTables: [
        {
          RouteTableId: "rtb-fixture-stubs",
          VpcId: "vpc-fixture-a",
          Associations: [{ SubnetId: "subnet-fixture-a2" }],
          Routes: [
            { DestinationCidrBlock: "198.51.100.0/25", NetworkInterfaceId: "eni-fixture-x" },
            { DestinationCidrBlock: "198.51.100.128/25", GatewayId: "vgw-fixture-x" },
            { DestinationCidrBlock: "203.0.113.0/25", InstanceId: "i-fixture-x", NetworkInterfaceId: "eni-fixture-y" },
          ],
        },
      ],
    });
    const result = await collect();
    // Transit and peering stubs come from other EC2 sources; this test covers route targets only.
    const routeStubIds = new Set([stub("eni-fixture-x"), stub("i-fixture-x"), stub("vgw-fixture-x")]);
    const stubs = result.nodes.filter((node) => node.type.startsWith("external:") && routeStubIds.has(node.id));

    expect(stubs.map((node) => [node.id, node.type, node.attrs.external])).toEqual([
      [stub("eni-fixture-x"), "external:network-interface", true],
      [stub("i-fixture-x"), "external:instance", true],
      [stub("vgw-fixture-x"), "external:vpn-gateway", true],
    ]);
    expect(stubs.every((node) => node.parentId === undefined && node.tagReadState === "unknown")).toBe(true);
  });
});

describe("gateway nodes and partial failures", () => {
  test("places the IGW in its VPC and the NAT gateway in its subnet", async () => {
    const result = await collect();
    const byId = new Map(result.nodes.map((node) => [node.id, node]));

    expect(byId.get(igw)).toMatchObject({ type: "ec2:internet-gateway", parentId: arn("vpc/vpc-fixture-a") });
    expect(byId.get(nat)).toMatchObject({
      type: "ec2:nat-gateway",
      parentId: subnetA1,
      az: "us-gov-west-1a",
      name: "fixture-nat-a",
    });
    expect(byId.get(arn("route-table/rtb-fixture-main-a"))).toMatchObject({
      parentId: arn("vpc/vpc-fixture-a"),
      attrs: { main: true, propagatingVgws: ["vgw-fixture-a"] },
    });
  });

  test("warns and falls back to stubs when gateway discovery is denied", async () => {
    const denied = Object.assign(new Error("denied"), { name: "UnauthorizedOperation" });
    mock.on(DescribeInternetGatewaysCommand).rejects(denied);
    mock.on(DescribeNatGatewaysCommand).rejects(denied);
    const result = await collect();
    const edges = routeEdges(result);

    expect(result.warnings.filter((warning) => warning.code === "access-denied")).toHaveLength(2);
    expect(edges).toContain(`${subnetA1} -> ${stub("igw-fixture-a")} [0.0.0.0/0]`);
    expect(edges).toContain(`${subnetA2} -> ${stub("nat-fixture-a")} [0.0.0.0/0]`);
  });

  test("keeps the rest of the region when route tables are denied", async () => {
    mock.on(DescribeRouteTablesCommand).rejects(Object.assign(new Error("x"), { name: "AccessDenied" }));
    const result = await collect();

    // Route-table-independent edges (endpoint attachments, transit, peering) remain.
    expect(result.edges.filter((edge) => edge.kind === "route" || edge.kind === "endpoint")).toEqual([]);
    expect(result.nodes.some((node) => node.id === igw)).toBe(true);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: "access-denied", message: expect.stringContaining("DescribeRouteTables") }),
    );
  });

  test("never emits an edge to a resource without a node", async () => {
    const result = await collect();
    const { graph } = buildNetworkGraph({ partition: "aws-us-gov", regions: [west], results: [result] });

    expect(graphSchema.safeParse(graph).success).toBe(true);
    const ids = new Set(result.nodes.map((node) => node.id));
    expect(result.edges.every((edge) => ids.has(edge.source) && ids.has(edge.target))).toBe(true);
  });
});

describe("deterministic ordering", () => {
  test("produces identical output after paginated inputs arrive out of order", async () => {
    const ordered = await collect();
    mock.restore();
    const reversed = Object.fromEntries(
      Object.entries(fixtures[west] ?? {}).map(([operation, pages]) => {
        const items = pages.flatMap((page) =>
          Object.entries(page)
            .filter(([key]) => key !== "NextToken")
            .flatMap(([, value]) => (Array.isArray(value) ? (value as unknown[]) : [])),
        );
        const key = Object.keys(pages[0] ?? {}).find((name) => name !== "NextToken") ?? "Items";
        const reversedItems = [...items].reverse();
        return [
          operation,
          [
            { [key]: reversedItems.slice(0, 1), NextToken: "reversed-2" },
            { [key]: reversedItems.slice(1) },
          ],
        ];
      }),
    ) as unknown as Ec2RegionFixture;
    mock = mockEc2Fixtures({ [west]: reversed });
    const shuffled = await collect();

    const sortById = (result: CollectorResult) => [...result.nodes].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(shuffled.edges).toEqual(ordered.edges);
    expect(sortById(shuffled)).toEqual(sortById(ordered));
    const routeNodes = (result: CollectorResult) => result.nodes.filter((node) => !node.type.match(/^ec2:(vpc|subnet)$/u));
    expect(routeNodes(shuffled)).toEqual(routeNodes(ordered));
  });
});

describe("withRouteTableIds", () => {
  const subnetNode = (subnetId: string) => ({
    id: `arn:aws-us-gov:ec2:us-gov-west-1:111122223333:subnet/${subnetId}`,
    type: "ec2:subnet",
    name: subnetId,
    region: "us-gov-west-1",
    attachments: [],
    tags: {},
    tagReadState: "known" as const,
    attrs: { resourceId: subnetId, vpcId: "vpc-fixture-a" },
  });
  const collected = (subnetId: string, vpcId = "vpc-fixture-a") => ({
    subnetId,
    vpcId,
    nodeId: subnetNode(subnetId).id,
    az: "us-gov-west-1a",
  });
  const explicit = {
    RouteTableId: "rtb-fixture-explicit",
    VpcId: "vpc-fixture-a",
    Associations: [{ Main: false, SubnetId: "subnet-fixture-a1", AssociationState: { State: "associated" } }],
  };
  const main = {
    RouteTableId: "rtb-fixture-main",
    VpcId: "vpc-fixture-a",
    Associations: [{ Main: true, AssociationState: { State: "associated" } }],
  };

  test("records the explicit association, else the VPC's main table", () => {
    const nodes = withRouteTableIds(
      [subnetNode("subnet-fixture-a1"), subnetNode("subnet-fixture-a2")],
      [collected("subnet-fixture-a1"), collected("subnet-fixture-a2")],
      [main, explicit],
    );
    expect(nodes.map((node) => node.attrs.routeTableId)).toEqual(["rtb-fixture-explicit", "rtb-fixture-main"]);
  });

  test("leaves a subnet unchanged when its VPC has no main table", () => {
    const node = subnetNode("subnet-fixture-b1");
    expect(withRouteTableIds([node], [collected("subnet-fixture-b1", "vpc-fixture-b")], [explicit, main])).toEqual([node]);
  });

  test("ignores disassociated associations and input order", () => {
    const stale = {
      ...explicit,
      Associations: [{ Main: false, SubnetId: "subnet-fixture-a1", AssociationState: { State: "disassociated" } }],
    };
    const ordered = withRouteTableIds([subnetNode("subnet-fixture-a1")], [collected("subnet-fixture-a1")], [stale, main]);
    const reversed = withRouteTableIds([subnetNode("subnet-fixture-a1")], [collected("subnet-fixture-a1")], [main, stale]);
    expect(ordered[0]?.attrs.routeTableId).toBe("rtb-fixture-main");
    expect(reversed).toEqual(ordered);
  });
});
