import { describe, expect, test } from "@jest/globals";
import { edgeLayoutId, exportGeometry, externalContainerId, scanSchema, withDeclaredDependencies, type Graph } from "@aws-diagrammer/shared";
import type { ElkNode } from "elkjs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fixtureRules } from "../test/rulesFixture.js";
import { layoutForExport, layoutNetworkGraph, toElkGraph, type ElkLayout } from "./layout.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(currentDirectory, "../../..");

const loadGraph = async (): Promise<Graph> => {
  const scan = scanSchema.parse(
    JSON.parse(
      await readFile(
        resolve(repositoryRoot, "fixtures/scans/minimal-network-scan.json"),
        "utf8",
      ),
    ) as unknown,
  );
  return scan.graph;
};

const deterministicLayout: ElkLayout = (graph) => {
  const place = (node: ElkNode): ElkNode => {
    const children = node.children?.map((child, index) => ({
      ...place(child),
      x: 24 + index * 220,
      y: 36 + index * 160,
    }));
    return {
      ...node,
      ...(children === undefined ? {} : { children }),
    };
  };
  return Promise.resolve(place(graph));
};

describe("deterministic ELK layout adapter", () => {
  test("matches the minimal network layout golden", async () => {
    const expected: unknown = JSON.parse(
      await readFile(
        resolve(repositoryRoot, "fixtures/golden/minimal-network-layout.json"),
        "utf8",
      ),
    );

    await expect(layoutNetworkGraph(await loadGraph(), deterministicLayout)).resolves.toEqual(
      expected,
    );
  });

  test("preserves Region, VPC, AZ, and subnet hierarchy with fixed options", async () => {
    const elkGraph = toElkGraph(await loadGraph());
    const region = elkGraph.children?.[0];
    const vpc = region?.children?.[0];
    const az = vpc?.children?.[0];
    const subnet = az?.children?.[0];

    expect(region?.id).toMatch(/^region:/u);
    expect(vpc?.id).toContain(":vpc/");
    expect(az?.id).toMatch(/^az:/u);
    expect(subnet?.id).toContain(":subnet/");
    expect(elkGraph.layoutOptions).toEqual(
      expect.objectContaining({
        "elk.algorithm": "layered",
        "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      }),
    );
  });

  test("keeps the subnet header and its 36px top padding, and makes room for the one-line label (H3, H4)", async () => {
    const elkGraph = toElkGraph(await loadGraph());
    const subnet = elkGraph.children?.[0]?.children?.[0]?.children?.[0]?.children?.[0];
    expect(subnet?.layoutOptions?.["elk.padding"]).toBe("[top=36,left=12,bottom=12,right=12]");
    // "fixture-subnet · Private · 192.0.2.0/28" is 39 characters: 40 + ceil(39 * 7.5).
    expect(subnet?.layoutOptions?.["elk.nodeSize.constraints"]).toBe("MINIMUM_SIZE");
    expect(subnet?.layoutOptions?.["elk.nodeSize.minimum"]).toBe("(333,0)");
  });
  test("produces identical coordinates from shuffled graph input", async () => {
    const graph = await loadGraph();
    const shuffled: Graph = {
      nodes: [...graph.nodes].reverse(),
      edges: [...graph.edges].reverse(),
    };

    await expect(layoutNetworkGraph(shuffled, deterministicLayout)).resolves.toEqual(
      await layoutNetworkGraph(graph, deterministicLayout),
    );
  });

  test("produces finite positive container bounds", async () => {
    const graph = await loadGraph();
    const layout = await layoutNetworkGraph(graph, deterministicLayout);
    const containerIds = new Set(
      graph.nodes
        .filter((node) => node.type.startsWith("container:") || node.type === "ec2:vpc")
        .map((node) => node.id),
    );
    const containers = layout.filter((node) => containerIds.has(node.id));

    expect(containers).not.toHaveLength(0);
    expect(
      containers.every(
        ({ height, width, x, y }) =>
          [height, width, x, y].every(Number.isFinite) && height > 0 && width > 0,
      ),
    ).toBe(true);
  });

  test("runs the real bundled ELK engine without a worker package", async () => {
    const layout = await layoutNetworkGraph(await loadGraph());

    expect(layout.map((node) => node.id)).toContain("region:aws-us-gov:us-gov-west-1");
    expect(layout.every((node) => [node.x, node.y, node.width, node.height].every(Number.isFinite))).toBe(true);
  });

  test("imports ELK only through its self-contained browser build", async () => {
    const source = await readFile(resolve(currentDirectory, "layout.ts"), "utf8");

    // The package root optionally requires `web-worker`, which breaks the browser bundle.
    expect(source).toMatch(/from "elkjs\/lib\/elk\.bundled\.js"/u);
    expect(source).not.toMatch(/^import ELK[^;]*from "elkjs";/mu);
  });

  test("lays the regional-services band out after the Region's VPCs, never overlapping them", async () => {
    const base = await loadGraph();
    const regionId = "region:aws-us-gov:us-gov-west-1";
    const band = {
      id: "band:aws-us-gov:us-gov-west-1",
      type: "container:regional-services",
      name: "Regional services",
      region: "us-gov-west-1",
      parentId: regionId,
      attachments: [],
      tags: {},
      tagReadState: "known" as const,
      attrs: {},
    };
    const bucket = {
      ...band,
      id: "arn:aws-us-gov:s3:::fixture-bucket",
      type: "s3:bucket",
      name: "fixture-bucket",
      parentId: band.id,
      tagReadState: "unknown" as const,
    };
    const graph: Graph = { nodes: [...base.nodes, band, bucket], edges: base.edges };
    const elk = toElkGraph(graph);
    const region = elk.children?.find((child) => child.id === regionId);
    const elkBand = region?.children?.find((child) => child.id === band.id);

    expect(region?.layoutOptions).toEqual({ "elk.partitioning.activate": "true" });
    expect(elkBand?.layoutOptions).toEqual({ "elk.partitioning.partition": "1" });
    expect(region?.children?.filter((child) => child.id !== band.id).map((child) => child.layoutOptions)).toEqual([
      { "elk.partitioning.partition": "0" },
    ]);

    const layout = await layoutNetworkGraph(graph);
    const shuffled = await layoutNetworkGraph({ nodes: [...graph.nodes].reverse(), edges: graph.edges });
    const byId = new Map(layout.map((node) => [node.id, node]));
    const vpc = layout.find((node) => node.id.includes(":vpc/"));

    expect(shuffled).toEqual(layout);
    expect(byId.get(band.id)?.parentId).toBe(regionId);
    expect(byId.get(bucket.id)?.parentId).toBe(band.id);
    const box = byId.get(band.id);
    const overlaps =
      box !== undefined &&
      vpc !== undefined &&
      box.x < vpc.x + vpc.width &&
      vpc.x < box.x + box.width &&
      box.y < vpc.y + vpc.height &&
      vpc.y < box.y + box.height;
    expect(box).toBeDefined();
    expect(overlaps).toBe(false);
  });

  test("lays the Outside-this-account container beside the Regions, never overlapping them", async () => {
    const base = await loadGraph();
    const subnet = base.nodes.find((node) => node.type === "ec2:subnet");
    if (subnet === undefined) {
      throw new Error("fixture has no subnet");
    }
    const caller = {
      ...subnet,
      id: "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-fixture-caller",
      type: "ec2:instance",
      name: "caller",
      parentId: subnet.id,
      tags: { "Fixture.ConnectsTo": "license-server" },
      tagReadState: "known" as const,
    };
    const { graph } = withDeclaredDependencies({ nodes: [...base.nodes, caller], edges: base.edges }, fixtureRules);
    const elk = toElkGraph(graph);
    expect(elk.layoutOptions?.["elk.partitioning.activate"]).toBe("true");
    expect(elk.children?.map((child) => [child.id, child.layoutOptions?.["elk.partitioning.partition"]])).toEqual([
      [externalContainerId, "1"],
      ["region:aws-us-gov:us-gov-west-1", "0"],
    ]);

    const layout = await layoutNetworkGraph(graph);
    const shuffled = await layoutNetworkGraph({ nodes: [...graph.nodes].reverse(), edges: [...graph.edges].reverse() });
    expect(shuffled).toEqual(layout);
    const byId = new Map(layout.map((node) => [node.id, node]));
    const outside = byId.get(externalContainerId);
    const region = byId.get("region:aws-us-gov:us-gov-west-1");
    if (outside === undefined || region === undefined) {
      throw new Error("missing layout boxes");
    }
    const overlaps =
      outside.x < region.x + region.width &&
      region.x < outside.x + outside.width &&
      outside.y < region.y + region.height &&
      region.y < outside.y + outside.height;
    expect(overlaps).toBe(false);
    expect(byId.get("external:declared:license-server")?.parentId).toBe(externalContainerId);
  });

  test("keeps the Milestone 1 root options when there is no external container", async () => {
    expect(toElkGraph(await loadGraph()).layoutOptions?.["elk.partitioning.activate"]).toBeUndefined();
  });

  test("export layout keeps the canvas positions and adds absolute edge routes that touch both ends", async () => {
    const base = await loadGraph();
    const subnet = base.nodes.find((node) => node.type === "ec2:subnet");
    const vpc = base.nodes.find((node) => node.type === "ec2:vpc");
    if (subnet === undefined || vpc === undefined) {
      throw new Error("fixture lacks a subnet or VPC");
    }
    const gateway = { ...subnet, id: "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:internet-gateway/igw-x", type: "ec2:internet-gateway", name: "igw-x", parentId: vpc.id };
    const edge = { source: subnet.id, target: gateway.id, kind: "route" as const, origin: "discovered" as const, label: "0.0.0.0/0" };
    const graph: Graph = { nodes: [...base.nodes, gateway], edges: [edge] };

    const exported = await layoutForExport(graph);
    expect(exported.nodes).toEqual(await layoutNetworkGraph(graph));
    const route = exported.routes.find((entry) => entry.id === edgeLayoutId(edge));
    expect(route?.points.length).toBeGreaterThanOrEqual(2);

    const geometry = exportGeometry(graph, exported.nodes, exported.routes);
    const box = (id: string) => geometry.boxes.find((entry) => entry.node.id === id);
    const touches = (point: { x: number; y: number } | undefined, id: string): boolean => {
      const target = box(id);
      return (
        point !== undefined &&
        target !== undefined &&
        point.x >= target.x - 1 &&
        point.x <= target.x + target.width + 1 &&
        point.y >= target.y - 1 &&
        point.y <= target.y + target.height + 1
      );
    };
    expect(touches(route?.points[0], subnet.id)).toBe(true);
    expect(touches(route?.points.at(-1), gateway.id)).toBe(true);
    expect(await layoutForExport({ nodes: [...graph.nodes].reverse(), edges: graph.edges })).toEqual(exported);
  });
});
