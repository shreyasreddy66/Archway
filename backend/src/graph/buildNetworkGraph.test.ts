import { describe, expect, test } from "@jest/globals";
import { scanSchema, type CollectorResult, type Node } from "@aws-diagrammer/shared";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ZodError } from "zod";

import { azContainerId, buildNetworkGraph, regionContainerId } from "./buildNetworkGraph.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const readRepoFile = (path: string): Promise<string> =>
  readFile(resolve(repositoryRoot, path), "utf8");

const partition = "aws-us-gov";
const region = "us-gov-west-1";
const arn = (resource: string): string =>
  `arn:aws-us-gov:ec2:${region}:111122223333:${resource}`;

const resource = (fields: Partial<Node> & Pick<Node, "id" | "type">): Node => ({
  name: fields.id.slice(fields.id.lastIndexOf("/") + 1),
  region,
  attachments: [],
  tags: {},
  tagReadState: "unknown",
  attrs: {},
  ...fields,
});

const vpcA = arn("vpc/vpc-fixture-a");
const vpcB = arn("vpc/vpc-fixture-b");
const subnetA1 = arn("subnet/subnet-fixture-a1");
const subnetA2 = arn("subnet/subnet-fixture-a2");
const subnetA3 = arn("subnet/subnet-fixture-a3");
const subnetB1 = arn("subnet/subnet-fixture-b1");
const igw = arn("internet-gateway/igw-fixture-a");
const nat = arn("natgateway/nat-fixture-a");
const endpoint = arn("vpc-endpoint/vpce-fixture-sts");

const networkResult: CollectorResult = {
  nodes: [
    resource({ id: vpcA, type: "ec2:vpc", tags: { Name: "a", Fixture: "x" } }),
    resource({ id: vpcB, type: "ec2:vpc" }),
    resource({ id: subnetA1, type: "ec2:subnet", az: "us-gov-west-1a", parentId: vpcA }),
    resource({ id: subnetA2, type: "ec2:subnet", az: "us-gov-west-1a", parentId: vpcA }),
    resource({ id: subnetA3, type: "ec2:subnet", az: "us-gov-west-1b", parentId: vpcA }),
    resource({ id: subnetB1, type: "ec2:subnet", az: "us-gov-west-1b", parentId: vpcB }),
    resource({ id: igw, type: "ec2:internet-gateway", parentId: vpcA }),
    resource({ id: nat, type: "ec2:nat-gateway", az: "us-gov-west-1a", parentId: subnetA1 }),
    resource({
      id: endpoint,
      type: "ec2:vpc-endpoint",
      parentId: vpcA,
      attachments: [subnetA3, subnetA2],
    }),
  ],
  edges: [
    { source: subnetA1, target: igw, kind: "route", origin: "discovered", label: "0.0.0.0/0" },
    { source: subnetA2, target: nat, kind: "route", origin: "discovered", label: "0.0.0.0/0" },
    { source: endpoint, target: subnetA2, kind: "subnet-attachment", origin: "discovered" },
    { source: endpoint, target: subnetA3, kind: "subnet-attachment", origin: "discovered" },
  ],
  warnings: [
    { service: "ec2", region, code: "route-blackhole", message: "blackhole route" },
    { service: "ec2", region: "us-gov-east-1", code: "access-denied", message: "denied" },
  ],
};

const parentOf = (nodes: readonly Node[], id: string): string | undefined =>
  nodes.find((node) => node.id === id)?.parentId;

const shuffled = (result: CollectorResult): CollectorResult => ({
  nodes: [...result.nodes].reverse().map((node) => ({
    ...node,
    attachments: [...node.attachments].reverse(),
    tags: Object.fromEntries(Object.entries(node.tags).reverse()),
  })),
  edges: [...result.edges].reverse(),
  warnings: [...result.warnings].reverse(),
});

describe("buildNetworkGraph", () => {
  test("matches the minimal network graph golden and the minimal scan fixture", async () => {
    const scan = scanSchema.parse(JSON.parse(await readRepoFile("fixtures/scans/minimal-network-scan.json")));
    const vpc = scan.graph.nodes.find((node) => node.type === "ec2:vpc");
    const collectorNodes = scan.graph.nodes
      .filter((node) => !node.type.startsWith("container:"))
      .map((node): Node => {
        const collected = { ...node };
        delete collected.parentId;
        return node.type === "ec2:subnet" && vpc !== undefined
          ? { ...collected, parentId: vpc.id }
          : collected;
      });

    const { graph } = buildNetworkGraph({
      partition: scan.identity.partition,
      regions: scan.regions,
      results: [{ nodes: collectorNodes, edges: [], warnings: [] }],
    });

    expect(`${JSON.stringify(graph, null, 2)}\n`).toBe(
      await readRepoFile("fixtures/golden/minimal-network-graph.json"),
    );
    const byId = (left: Node, right: Node): number => (left.id < right.id ? -1 : 1);
    expect(graph.nodes).toEqual([...scan.graph.nodes].sort(byId));
  });

  test("places VPCs under Regions, AZs under VPCs, and subnets under AZs", () => {
    const { graph } = buildNetworkGraph({ partition, regions: [region], results: [networkResult] });
    const regionId = regionContainerId(partition, region);
    const azA = azContainerId(partition, "us-gov-west-1a", vpcA);
    const azB = azContainerId(partition, "us-gov-west-1b", vpcA);
    const azBInVpcB = azContainerId(partition, "us-gov-west-1b", vpcB);

    expect(azA).toBe("az:aws-us-gov:us-gov-west-1a:vpc-fixture-a");
    expect(parentOf(graph.nodes, regionId)).toBeUndefined();
    expect(parentOf(graph.nodes, vpcA)).toBe(regionId);
    expect(parentOf(graph.nodes, vpcB)).toBe(regionId);
    expect(parentOf(graph.nodes, azA)).toBe(vpcA);
    expect(parentOf(graph.nodes, azB)).toBe(vpcA);
    expect(parentOf(graph.nodes, azBInVpcB)).toBe(vpcB);
    expect(parentOf(graph.nodes, subnetA1)).toBe(azA);
    expect(parentOf(graph.nodes, subnetA2)).toBe(azA);
    expect(parentOf(graph.nodes, subnetA3)).toBe(azB);
    expect(parentOf(graph.nodes, subnetB1)).toBe(azBInVpcB);
    expect(graph.nodes.filter((node) => node.type === "container:availability-zone")).toHaveLength(3);
  });

  test("keeps multi-AZ and VPC-level resources at their collector-assigned parent", () => {
    const { graph } = buildNetworkGraph({ partition, regions: [region], results: [networkResult] });

    expect(parentOf(graph.nodes, igw)).toBe(vpcA);
    expect(parentOf(graph.nodes, endpoint)).toBe(vpcA);
    expect(parentOf(graph.nodes, nat)).toBe(subnetA1);
    expect(graph.nodes.find((node) => node.id === endpoint)?.attachments).toEqual([
      subnetA2,
      subnetA3,
    ]);
  });

  test("creates a Region container for every selected region, even an empty one", () => {
    const { graph } = buildNetworkGraph({
      partition,
      regions: ["us-gov-east-1", region],
      results: [networkResult],
    });

    expect(graph.nodes.filter((node) => node.type === "container:region").map((node) => node.id)).toEqual([
      "region:aws-us-gov:us-gov-east-1",
      "region:aws-us-gov:us-gov-west-1",
    ]);
  });

  test("produces byte-equivalent JSON from shuffled collector input", () => {
    const ordered = buildNetworkGraph({ partition, regions: [region], results: [networkResult] });
    const split = shuffled(networkResult);
    const reordered = buildNetworkGraph({
      partition,
      regions: [region],
      results: [
        { nodes: split.nodes.slice(4), edges: split.edges.slice(2), warnings: [] },
        { nodes: split.nodes.slice(0, 4), edges: split.edges.slice(0, 2), warnings: split.warnings },
      ],
    });

    expect(JSON.stringify(reordered)).toBe(JSON.stringify(ordered));
    expect(ordered.warnings.map((warning) => warning.code)).toEqual(["access-denied", "route-blackhole"]);
    expect(ordered.graph.nodes.map((node) => node.id)).toEqual(
      [...ordered.graph.nodes.map((node) => node.id)].sort(),
    );
  });

  test("rejects duplicate IDs at the schema boundary", () => {
    const duplicate = networkResult.nodes[0];
    expect(duplicate).toBeDefined();
    expect(() =>
      buildNetworkGraph({
        partition,
        regions: [region],
        results: [networkResult, { nodes: duplicate === undefined ? [] : [duplicate], edges: [], warnings: [] }],
      }),
    ).toThrow(ZodError);
  });

  test("rejects dangling parent and edge references at the schema boundary", () => {
    const orphan = resource({ id: arn("subnet/subnet-orphan"), type: "ec2:subnet", parentId: arn("vpc/vpc-missing") });
    expect(() =>
      buildNetworkGraph({
        partition,
        regions: [region],
        results: [{ ...networkResult, nodes: [...networkResult.nodes, orphan] }],
      }),
    ).toThrow(ZodError);
    expect(() =>
      buildNetworkGraph({
        partition,
        regions: [region],
        results: [
          {
            ...networkResult,
            edges: [{ source: subnetA1, target: arn("vpc-endpoint/vpce-missing"), kind: "endpoint", origin: "discovered" }],
          },
        ],
      }),
    ).toThrow(ZodError);
  });
});
