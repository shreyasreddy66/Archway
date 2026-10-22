import { describe, expect, test } from "@jest/globals";

import type { Graph } from "../schema/scan.js";
import { ec2Arn, node, shuffledGraph } from "../test/graphFixture.js";
import { rulesWith } from "../test/rulesFixture.js";
import { toDrawio, type DrawioExportInput } from "./drawio.js";
import { exportStamp } from "./exportStamp.js";
import { exportGeometry, type LayoutBox } from "./geometry.js";

/** Minimal well-formedness: every start tag is closed in order (DOMParser checks run in the frontend suite). */
export const balancedXml = (xml: string): boolean => {
  const stack: string[] = [];
  for (const match of xml.matchAll(/<(\/?)([A-Za-z][\w:.-]*)(?:\s[^<>]*?)?(\/?)>/gu)) {
    const [, closing, name = "", selfClosing] = match;
    if (selfClosing === "/") {
      continue;
    }
    if (closing === "/") {
      if (stack.pop() !== name) {
        return false;
      }
    } else {
      stack.push(name);
    }
  }
  return stack.length === 0;
};

const attribute = (cell: string, name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`, "u").exec(cell)?.[1];
export const cells = (xml: string): string[] => [...xml.matchAll(/<mxCell [^>]*>(?:<mxGeometry [^>]*\/>)?(?:<\/mxCell>)?/gu)].map((m) => m[0]);
export const cellFor = (xml: string, id: string): string | undefined => cells(xml).find((cell) => attribute(cell, "id") === id);
export { attribute };

const region = "region:aws-us-gov:us-gov-west-1";
const vpc = ec2Arn("vpc/vpc-a");
const az = "az:aws-us-gov:us-gov-west-1a:vpc-a";
const subnet = ec2Arn("subnet/subnet-a");
const web = ec2Arn("instance/i-web");

export const drawioView: Graph = {
  nodes: [
    node({ id: region, type: "container:region", name: "us-gov-west-1" }),
    node({ id: vpc, type: "ec2:vpc", name: "egis <vpc>", parentId: region }),
    node({ id: az, type: "container:availability-zone", name: "us-gov-west-1a", parentId: vpc }),
    node({ id: subnet, type: "ec2:subnet", name: "app", parentId: az, attrs: { mapPublicIpOnLaunch: true } }),
    node({ id: web, type: "ec2:instance", name: "web", parentId: subnet }),
  ],
  edges: [],
};
export const drawioBoxes: LayoutBox[] = [
  { id: region, x: 0, y: 0, width: 900, height: 600 },
  { id: vpc, x: 30, y: 40, width: 800, height: 500, parentId: region },
  { id: az, x: 20, y: 30, width: 600, height: 400, parentId: vpc },
  { id: subnet, x: 10, y: 50, width: 300, height: 200, parentId: az },
  { id: web, x: 20, y: 40, width: 168, height: 72, parentId: subnet },
];
const marked = { ...rulesWith(), markings: { enabled: true, text: "UNCLASSIFIED", color: "#007a33" } };

const input = (overrides: Partial<DrawioExportInput> = {}): DrawioExportInput => ({
  geometry: exportGeometry(drawioView, drawioBoxes, []),
  stamp: exportStamp(rulesWith(), []),
  typeLabel: (type) => type,
  ...overrides,
});

describe("toDrawio containers", () => {
  test("writes an uncompressed, balanced mxfile with the two root cells", () => {
    const xml = toDrawio(input());
    expect(xml.startsWith('<mxfile host="aws-diagrammer" type="device">')).toBe(true);
    expect(xml).toContain('<mxCell id="0"/>\n<mxCell id="1" parent="0"/>');
    expect(balancedXml(xml)).toBe(true);
    expect(xml).not.toContain("compressed");
  });

  test("nests Region > VPC > AZ > subnet as container cells with parent-relative geometry", () => {
    const xml = toDrawio(input());
    expect([region, vpc, az, subnet].map((id) => attribute(cellFor(xml, id) ?? "", "parent"))).toEqual(["1", region, vpc, az]);
    expect(cellFor(xml, subnet)).toContain('<mxGeometry x="10" y="50" width="300" height="200" as="geometry"/>');
    // Labels are HTML (html=1): escaped once for HTML, then again for the XML attribute.
    expect(cellFor(xml, vpc)).toContain('value="egis &amp;lt;vpc&amp;gt;"');
    expect([region, vpc, az, subnet].every((id) => (cellFor(xml, id) ?? "").includes("container=1;"))).toBe(true);
  });

  test("root cells sit below the marking rows and coverage note", () => {
    const plain = toDrawio(input());
    const stamped = toDrawio(input({ stamp: exportStamp(marked, [{ service: "es", code: "access-denied", message: "x" }]) }));
    expect(cellFor(plain, region)).toContain('<mxGeometry x="16" y="16"');
    expect(cellFor(stamped, region)).toContain(`<mxGeometry x="16" y="${28 + 22 + 16}"`);
  });

  test("uses node IDs as stable cell IDs and is deterministic", () => {
    const shuffled = exportGeometry(shuffledGraph(drawioView), [...drawioBoxes].reverse(), []);
    expect(toDrawio(input({ geometry: shuffled }))).toBe(toDrawio(input()));
    expect(cellFor(toDrawio(input()), region)).toBeDefined();
  });
});

describe("toDrawio resources", () => {
  const roles = new Map([
    [web, { id: web, role: "shared" as const, subsystem: "Imagery & Co" }],
    [subnet, { id: subnet, role: "context" as const }],
  ]);

  test("every view node has exactly one cell, resources inside their container", () => {
    const xml = toDrawio(input());
    for (const entry of drawioView.nodes) {
      expect(cells(xml).filter((cell) => attribute(cell, "id") === entry.id)).toHaveLength(1);
    }
    expect(attribute(cellFor(xml, web) ?? "", "parent")).toBe(subnet);
    expect(cellFor(xml, web)).toContain('<mxGeometry x="20" y="40" width="168" height="72" as="geometry"/>');
    expect(cellFor(xml, web)).toContain("shape=mxgraph.aws4.instance2;");
    expect(cellFor(xml, web)).toContain('value="web&lt;br&gt;ec2:instance"');
  });

  test("styles shared and context roles and labels the shared sub-system, escaped", () => {
    const xml = toDrawio(input({ roles }));
    expect(cellFor(xml, web)).toContain("strokeColor=#4A4A4A;strokeWidth=2;dashed=1;");
    expect(cellFor(xml, web)).not.toContain("strokeColor=none;");
    expect(cellFor(xml, web)).toContain("Shared: Imagery &amp;amp; Co");
    expect(cellFor(xml, subnet)).toContain("opacity=55;");
    expect(balancedXml(xml)).toBe(true);
  });
});
