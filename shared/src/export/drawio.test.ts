import { describe, expect, test } from "@jest/globals";

import type { Graph } from "../schema/scan.js";
import { ec2Arn, node, shuffledGraph } from "../test/graphFixture.js";
import { rulesWith } from "../test/rulesFixture.js";
import { toDrawio, type DrawioExportInput } from "./drawio.js";
import { exportStamp } from "./exportStamp.js";
import { edgeLayoutId, exportGeometry, type LayoutBox } from "./geometry.js";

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

  test("labels the subnet Public or Private and the instance with its ID", () => {
    const withId: Graph = {
      nodes: drawioView.nodes.map((entry) =>
        entry.id === web ? { ...entry, name: "web-01", attrs: { resourceId: "i-0abc123" } } : entry,
      ),
      edges: [],
    };
    const xml = toDrawio(input({ geometry: exportGeometry(withId, drawioBoxes, []), typeLabel: () => "EC2 instance" }));
    expect(cellFor(xml, subnet)).toContain('value="app \u00b7 Public"');
    expect(cellFor(xml, web)).toContain('value="web-01&lt;br&gt;i-0abc123"');
    const cidrView: Graph = {
      nodes: drawioView.nodes.map((entry) => (entry.id === subnet ? { ...entry, attrs: { ...entry.attrs, cidr: "10.0.1.0/24" } } : entry)),
      edges: [],
    };
    expect(cellFor(toDrawio(input({ geometry: exportGeometry(cidrView, drawioBoxes, []) })), subnet)).toContain(
      'value="app \u00b7 Public \u00b7 10.0.1.0/24"',
    );
    const privateView: Graph = {
      nodes: drawioView.nodes.map((entry) => (entry.id === subnet ? { ...entry, attrs: {} } : entry)),
      edges: [],
    };
    expect(cellFor(toDrawio(input({ geometry: exportGeometry(privateView, drawioBoxes, []) })), subnet)).toContain(
      'value="app \u00b7 Private"',
    );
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

describe("toDrawio edges", () => {
  const db = ec2Arn("instance/i-db");
  const declared = { source: web, target: db, kind: "connects-to" as const, origin: "declared" as const, label: "5432 <pg>" };
  const route = { source: subnet, target: web, kind: "route" as const, origin: "discovered" as const };
  const graph: Graph = {
    nodes: [...drawioView.nodes, node({ id: db, type: "ec2:instance", name: "db", parentId: subnet })],
    edges: [declared, route],
  };
  const boxes = [...drawioBoxes, { id: db, x: 220, y: 40, width: 60, height: 60, parentId: subnet }];
  const routes = [
    { id: edgeLayoutId(declared), points: [{ x: 248, y: 196 }, { x: 260, y: 196 }, { x: 260, y: 230 }, { x: 280, y: 230 }] },
  ];
  const edgeCells = (xml: string): string[] => [...xml.matchAll(/<mxCell [^>]*edge="1"[^>]*>.*?<\/mxCell>/gu)].map((m) => m[0]);

  test("every view edge has one cell whose source and target cells exist", () => {
    const xml = toDrawio(input({ geometry: exportGeometry(graph, boxes, routes) }));
    const ids = new Set(cells(xml).map((cell) => attribute(cell, "id")));
    expect(edgeCells(xml)).toHaveLength(2);
    for (const cell of edgeCells(xml)) {
      expect(ids.has(attribute(cell, "source"))).toBe(true);
      expect(ids.has(attribute(cell, "target"))).toBe(true);
      expect(cell).toContain("edgeStyle=orthogonalEdgeStyle;");
    }
    expect(balancedXml(xml)).toBe(true);
  });

  test("declared edges are dashed, with escaped labels and waypoints in page coordinates", () => {
    const xml = toDrawio(input({ geometry: exportGeometry(graph, boxes, routes) }));
    const cell = edgeCells(xml).find((entry) => entry.includes("connects-to")) ?? "";
    expect(cell).toContain("dashed=1;");
    expect(cell).toContain('value="5432 &amp;lt;pg&amp;gt;"');
    expect(cell).toContain('<Array as="points"><mxPoint x="276" y="212"/><mxPoint x="276" y="246"/></Array>');
    const plain = edgeCells(xml).find((entry) => entry.includes("|route|")) ?? "";
    expect(plain).not.toContain("dashed=1;");
    expect(plain).toContain('<mxGeometry relative="1" as="geometry"></mxGeometry>');
  });
});

describe("toDrawio markings and coverage note", () => {
  const stamp = exportStamp(
    { ...rulesWith(), markings: { enabled: true, text: "SECRET//REL <TEST>", color: "#c8102e" } },
    [{ service: "es", region: "us-gov-west-1", code: "access-denied", message: "denied" }],
  );

  test("adds locked marking cells at the top and bottom of the page in the marking color, with contrasting text", () => {
    const xml = toDrawio(input({ stamp }));
    const top = cellFor(xml, "marking-top") ?? "";
    const bottom = cellFor(xml, "marking-bottom") ?? "";
    for (const cell of [top, bottom]) {
      expect(cell).toContain("fillColor=#c8102e;fontColor=#ffffff;");
      expect(cell).toContain("locked=1;");
      expect(cell).toContain("editable=0;");
      expect(cell).toContain('value="SECRET//REL &amp;lt;TEST&amp;gt;"');
    }
    expect(top).toContain('<mxGeometry x="0" y="0" width="932" height="28" as="geometry"/>');
    expect(bottom).toContain(`<mxGeometry x="0" y="${28 + 22 + 16 + 600 + 16}" width="932" height="28" as="geometry"/>`);
  });

  test("puts the coverage note just below the top marking, before any diagram cell", () => {
    const xml = toDrawio(input({ stamp }));
    const note = cellFor(xml, "coverage-note") ?? "";
    expect(note).toContain("Partial scan. Not scanned: es: us-gov-west-1 (access denied)");
    expect(note).toContain('<mxGeometry x="16" y="28"');
    expect(xml.indexOf('id="coverage-note"')).toBeLessThan(xml.indexOf(`id="${region}"`));
    expect(xml.lastIndexOf('id="marking-bottom"')).toBeGreaterThan(xml.indexOf(`id="${web}"`));
  });

  test("contains no http(s) URL anywhere", () => {
    expect(toDrawio(input({ stamp }))).not.toMatch(/https?:/u);
  });
});

describe("toDrawio VPC label", () => {
  const withVpc = (name: string, attrs: Record<string, string | number | boolean>): string => {
    const view: Graph = { nodes: drawioView.nodes.map((entry) => (entry.id === vpc ? { ...entry, name, attrs } : entry)), edges: [] };
    return cellFor(toDrawio(input({ geometry: exportGeometry(view, drawioBoxes, []) })), vpc) ?? "";
  };

  test("shows the name, VPC ID, and CIDR", () => {
    expect(withVpc("egis-vpc", { resourceId: "vpc-0abc123", cidr: "10.0.0.0/16" })).toContain(
      'value="egis-vpc \u00b7 vpc-0abc123 \u00b7 10.0.0.0/16"',
    );
  });

  test("does not repeat the ID without a Name tag, and omits a missing CIDR", () => {
    expect(withVpc("vpc-0abc123", { resourceId: "vpc-0abc123", cidr: "10.0.0.0/16" })).toContain('value="vpc-0abc123 \u00b7 10.0.0.0/16"');
    expect(withVpc("egis-vpc", { resourceId: "vpc-0abc123" })).toContain('value="egis-vpc \u00b7 vpc-0abc123"');
    expect(withVpc("egis-vpc", {})).toContain('value="egis-vpc"');
  });

  test("escapes the name once for HTML and once for XML", () => {
    expect(withVpc("a <b>", { resourceId: "vpc-1" })).toContain('value="a &amp;lt;b&amp;gt; \u00b7 vpc-1"');
  });
});

describe("toDrawio Name tag only", () => {
  const sentinelTags = (): Record<string, string> =>
    Object.fromEntries([...Array(45).keys()].map((i) => [`SENTINEL-KEY-${i}`, `SENTINEL-VALUE-${i}`]));
  const named = ec2Arn("instance/i-named");
  const bare = ec2Arn("instance/i-0fallback");
  const tagView: Graph = {
    nodes: [
      node({ id: region, type: "container:region", name: "us-gov-west-1" }),
      node({ id: vpc, type: "ec2:vpc", name: "vpc-named", parentId: region, tags: { ...sentinelTags(), Name: "vpc-named" } }),
      node({ id: az, type: "container:availability-zone", name: "us-gov-west-1a", parentId: vpc }),
      node({ id: subnet, type: "ec2:subnet", name: "subnet-named", parentId: az, tags: { ...sentinelTags(), Name: "subnet-named" } }),
      node({ id: named, type: "ec2:instance", name: "web-named", parentId: subnet, tags: { ...sentinelTags(), Name: "web-named" } }),
      node({ id: bare, type: "ec2:instance", name: "i-0fallback", parentId: subnet, tags: sentinelTags() }),
    ],
    edges: [],
  };
  const tagBoxes: LayoutBox[] = [
    ...drawioBoxes.filter((box) => box.id !== web),
    { id: named, x: 20, y: 40, width: 168, height: 72, parentId: subnet },
    { id: bare, x: 200, y: 40, width: 168, height: 72, parentId: subnet },
  ];

  test("labels cells with the Name tag, falls back to the resource ID, and writes no other tag key or value", () => {
    const xml = toDrawio(input({ geometry: exportGeometry(tagView, tagBoxes, []) }));
    expect(cellFor(xml, named)).toContain('value="web-named&lt;br&gt;ec2:instance"');
    expect(cellFor(xml, bare)).toContain('value="i-0fallback&lt;br&gt;ec2:instance"');
    expect(cellFor(xml, vpc)).toContain("vpc-named");
    for (const [key, value] of Object.entries(sentinelTags())) {
      expect(xml).not.toContain(key);
      expect(xml).not.toContain(value);
    }
  });
});
