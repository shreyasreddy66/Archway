import { describe, expect, test } from "@jest/globals";

import type { Graph } from "../schema/scan.js";
import { ec2Arn, edge, node, shuffledGraph } from "../test/graphFixture.js";
import { edgeLayoutId, exportGeometry, type LayoutBox } from "./geometry.js";

const region = "region:aws-us-gov:us-gov-west-1";
const vpc = ec2Arn("vpc/vpc-a");
const subnet = ec2Arn("subnet/subnet-a");
const web = ec2Arn("instance/i-web");
const igw = ec2Arn("internet-gateway/igw-a");
const unplaced = ec2Arn("instance/i-unplaced");

const view: Graph = {
  nodes: [
    node({ id: region, type: "container:region" }),
    node({ id: vpc, type: "ec2:vpc", parentId: region }),
    node({ id: subnet, type: "ec2:subnet", parentId: vpc }),
    node({ id: web, type: "ec2:instance", parentId: subnet }),
    node({ id: igw, type: "ec2:internet-gateway", parentId: vpc }),
    node({ id: unplaced, type: "ec2:instance", parentId: subnet }),
  ],
  edges: [edge(subnet, igw, "route"), edge(web, unplaced, "route")],
};
const boxes: LayoutBox[] = [
  { id: web, x: 5, y: 6, width: 168, height: 72, parentId: subnet },
  { id: region, x: 10, y: 20, width: 900, height: 600 },
  { id: subnet, x: 30, y: 40, width: 280, height: 180, parentId: vpc },
  { id: vpc, x: 100, y: 200, width: 700, height: 380, parentId: region },
  { id: igw, x: 500, y: 50, width: 168, height: 72, parentId: vpc },
];
const routeId = edgeLayoutId(edge(subnet, igw, "route"));
const routes = [{ id: routeId, points: [{ x: 420, y: 300 }, { x: 460, y: 300 }, { x: 610, y: 306 }] }];

describe("exportGeometry", () => {
  test("resolves absolute positions through nested parents and keeps relative ones", () => {
    const geometry = exportGeometry(view, boxes, routes);
    const web = geometry.boxes.find((box) => box.node.type === "ec2:instance");
    expect(web).toMatchObject({ x: 10 + 100 + 30 + 5, y: 20 + 200 + 40 + 6, relativeX: 5, relativeY: 6, depth: 3 });
  });

  test("orders parents before children, then by ID, and drops unplaced nodes", () => {
    const geometry = exportGeometry(view, boxes, routes);
    expect(geometry.boxes.map((box) => [box.depth, box.node.id])).toEqual([
      [0, region],
      [1, vpc],
      [2, igw],
      [2, subnet],
      [3, web],
    ]);
  });

  test("attaches routes to edges between placed nodes, and measures the diagram", () => {
    const geometry = exportGeometry(view, boxes, routes);
    expect(geometry.edges).toEqual([
      { id: routeId, source: subnet, target: igw, kind: "route", origin: "discovered", points: routes[0]?.points },
    ]);
    expect([geometry.width, geometry.height]).toEqual([910, 620]);
  });

  test("an edge without a route keeps empty points", () => {
    expect(exportGeometry(view, boxes, []).edges[0]?.points).toEqual([]);
  });

  test("is deterministic under shuffled input", () => {
    expect(exportGeometry(shuffledGraph(view), [...boxes].reverse(), routes)).toEqual(exportGeometry(view, boxes, routes));
  });
});
