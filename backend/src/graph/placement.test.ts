import { describe, expect, test } from "@jest/globals";
import { graphSchema, type Node } from "@aws-diagrammer/shared";

import { normalizeEndpoints } from "../collectors/ec2Endpoints.js";
import { azContainerId, buildNetworkGraph } from "./buildNetworkGraph.js";
import { placeResources } from "./placement.js";

const region = "us-gov-west-1";
const partition = "aws-us-gov";
const arn = (resource: string): string => `arn:aws-us-gov:ec2:${region}:111122223333:${resource}`;
const vpcA = arn("vpc/vpc-a");
const vpcB = arn("vpc/vpc-b");
const subnet1 = arn("subnet/subnet-1");
const subnet2 = arn("subnet/subnet-2");
const subnetB = arn("subnet/subnet-b");

const node = (id: string, type: string, attrs: Node["attrs"], extra: Partial<Node> = {}): Node => ({
  id,
  type,
  name: id.slice(id.lastIndexOf("/") + 1),
  region,
  attachments: [],
  tags: {},
  tagReadState: "unknown",
  attrs,
  ...extra,
});

const network = (): Node[] => [
  node(vpcA, "ec2:vpc", { resourceId: "vpc-a" }),
  node(vpcB, "ec2:vpc", { resourceId: "vpc-b" }),
  node(subnet1, "ec2:subnet", { resourceId: "subnet-1" }, { parentId: vpcA, az: "us-gov-west-1a" }),
  node(subnet2, "ec2:subnet", { resourceId: "subnet-2" }, { parentId: vpcA, az: "us-gov-west-1b" }),
  node(subnetB, "ec2:subnet", { resourceId: "subnet-b" }, { parentId: vpcB, az: "us-gov-west-1a" }),
];

const place = (resources: Node[]) =>
  placeResources([...network(), ...resources], (az, vpcNodeId) => azContainerId(partition, az, vpcNodeId));
const byId = (nodes: readonly Node[]) => new Map(nodes.map((entry) => [entry.id, entry]));

describe("placeResources", () => {
  test.each([
    ["ALB", "elb:load-balancer"],
    ["Multi-AZ RDS", "rds:db-instance"],
    ["EFS", "efs:file-system"],
    ["interface endpoint", "ec2:vpc-endpoint"],
  ])("puts a %s across subnets at VPC level with one attachment edge per subnet", (_label, type) => {
    const { nodes, edges } = place([node("arn:resource", type, { subnetIds: ["subnet-2", "subnet-1"] })]);
    const placed = byId(nodes).get("arn:resource");

    expect(placed).toMatchObject({ parentId: vpcA, attachments: [subnet1, subnet2] });
    expect(placed?.az).toBeUndefined();
    expect(edges).toEqual([
      { source: "arn:resource", target: subnet1, kind: "subnet-attachment", origin: "discovered" },
      { source: "arn:resource", target: subnet2, kind: "subnet-attachment", origin: "discovered" },
    ]);
  });

  test("keeps two instances in different AZs separate, each in its own subnet", () => {
    const { nodes, edges } = place([
      node("arn:i-1", "rds:db-instance", { subnetIds: ["subnet-1"] }, { az: "us-gov-west-1a" }),
      node("arn:i-2", "rds:db-instance", { subnetIds: ["subnet-2"] }, { az: "us-gov-west-1b" }),
    ]);
    expect(byId(nodes).get("arn:i-1")).toMatchObject({ parentId: subnet1, az: "us-gov-west-1a", attachments: [] });
    expect(byId(nodes).get("arn:i-2")).toMatchObject({ parentId: subnet2, az: "us-gov-west-1b" });
    expect(edges).toEqual([]);
  });

  test("falls back to the AZ container, then the VPC, when no subnet resolves", () => {
    const { nodes } = place([
      node("arn:ambiguous", "rds:db-instance", { subnetIds: [], vpcId: "vpc-a" }, { az: "us-gov-west-1a" }),
      node("arn:tg", "elb:target-group", { vpcId: "vpc-a" }),
      node("arn:no-az-container", "rds:db-instance", { vpcId: "vpc-a" }, { az: "us-gov-west-1c" }),
    ]);
    expect(byId(nodes).get("arn:ambiguous")?.parentId).toBe(azContainerId(partition, "us-gov-west-1a", vpcA));
    expect(byId(nodes).get("arn:tg")?.parentId).toBe(vpcA);
    expect(byId(nodes).get("arn:no-az-container")?.parentId).toBe(vpcA);
  });

  test("warns and leaves Region-level placement when subnets span two VPCs", () => {
    const { nodes, warnings, edges } = place([
      node("arn:split", "elb:load-balancer", { subnetIds: ["subnet-1", "subnet-b"] }, { name: "fixture-split-alb" }),
    ]);
    expect(byId(nodes).get("arn:split")?.parentId).toBeUndefined();
    expect(edges).toEqual([]);
    expect(warnings).toEqual([
      {
        service: "elb",
        region,
        code: "placement-conflict",
        message: "fixture-split-alb has subnets in more than one VPC",
      },
    ]);
  });

  test("leaves already-placed nodes and resources without network attributes unchanged", () => {
    const instance = node("arn:i", "ec2:instance", { subnetIds: ["subnet-1", "subnet-2"] }, { parentId: subnet1 });
    const bucket = node("arn:bucket", "s3:bucket", {});
    const { nodes } = place([instance, bucket]);

    expect(byId(nodes).get("arn:i")).toBe(instance);
    expect(byId(nodes).get("arn:bucket")).toBe(bucket);
  });

  test("matches the interface-endpoint placement the EC2 collector already applies", () => {
    const context = { partition, accountId: "111122223333", region } as const;
    const collected = normalizeEndpoints({
      context,
      vpcNodeIds: new Map([["vpc-a", vpcA]]),
      subnets: [
        { subnetId: "subnet-1", vpcId: "vpc-a", nodeId: subnet1, az: "us-gov-west-1a" },
        { subnetId: "subnet-2", vpcId: "vpc-a", nodeId: subnet2, az: "us-gov-west-1b" },
      ],
      routeTables: [],
      endpoints: [{ VpcEndpointId: "vpce-x", VpcEndpointType: "Interface", VpcId: "vpc-a", SubnetIds: ["subnet-2", "subnet-1"] }],
    });
    const viaPass = place([node("arn:vpce-x", "ec2:vpc-endpoint", { subnetIds: ["subnet-1", "subnet-2"] })]);

    expect(collected.nodes[0]).toMatchObject({ parentId: vpcA, attachments: [subnet1, subnet2] });
    expect(byId(viaPass.nodes).get("arn:vpce-x")).toMatchObject({ parentId: vpcA, attachments: [subnet1, subnet2] });
    expect(collected.edges.map((edge) => [edge.kind, edge.target])).toEqual(viaPass.edges.map((edge) => [edge.kind, edge.target]));
  });

  test("produces a valid graph inside graph building", () => {
    const { graph } = buildNetworkGraph({
      partition,
      regions: [region],
      results: [{ nodes: [...network(), node("arn:alb", "elb:load-balancer", { subnetIds: ["subnet-1", "subnet-2"] })], edges: [], warnings: [] }],
    });
    expect(graphSchema.safeParse(graph).success).toBe(true);
    expect(graph.nodes.find((entry) => entry.id === "arn:alb")?.parentId).toBe(vpcA);
  });

  test("puts unplaced regional services in the Region's band and leaves VPC resources alone", () => {
    const { graph } = buildNetworkGraph({
      partition,
      regions: [region],
      results: [
        {
          nodes: [
            ...network(),
            node("arn:bucket", "s3:bucket", {}),
            node("arn:table", "dynamodb:table", {}),
            node("arn:public-fn", "lambda:function", {}),
            node("arn:vpc-fn", "lambda:function", { subnetIds: ["subnet-1", "subnet-2"] }),
            node("arn:public-search", "opensearch:domain", {}),
            node("arn:tgw", "ec2:transit-gateway", {}),
          ],
          edges: [],
          warnings: [],
        },
      ],
    });
    const nodes = byId(graph.nodes);
    const band = `band:${partition}:${region}`;

    expect(nodes.get(band)).toMatchObject({
      type: "container:regional-services",
      name: "Regional services",
      parentId: `region:${partition}:${region}`,
    });
    for (const id of ["arn:bucket", "arn:table", "arn:public-fn", "arn:public-search"]) {
      expect(nodes.get(id)?.parentId).toBe(band);
    }
    expect(nodes.get("arn:vpc-fn")?.parentId).toBe(vpcA);
    expect(nodes.get("arn:tgw")?.parentId).toBe(`region:${partition}:${region}`);
    expect(graphSchema.safeParse(graph).success).toBe(true);
  });

  test("creates no band when every regional service is inside a VPC", () => {
    const { graph } = buildNetworkGraph({
      partition,
      regions: [region],
      results: [{ nodes: [...network(), node("arn:vpc-fn", "lambda:function", { subnetIds: ["subnet-1"] })], edges: [], warnings: [] }],
    });
    expect(graph.nodes.some((entry) => entry.type === "container:regional-services")).toBe(false);
  });
});
