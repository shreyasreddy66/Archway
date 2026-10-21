import { describe, expect, test } from "@jest/globals";
import { scanSchema, type Graph } from "@aws-diagrammer/shared";
import type { ElkNode } from "elkjs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { layoutNetworkGraph, toElkGraph, type ElkLayout } from "./layout.js";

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
});
