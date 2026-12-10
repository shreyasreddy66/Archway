import { describe, expect, test } from "@jest/globals";

import type { Graph } from "../schema/scan.js";
import type { ViewEntry } from "../subsystems/subsystemView.js";
import { ec2Arn, edge, node, shuffledGraph } from "../test/graphFixture.js";
import { rulesWith } from "../test/rulesFixture.js";
import { exportStamp } from "./exportStamp.js";
import { edgeLayoutId, exportGeometry, type LayoutBox } from "./geometry.js";
import { escapeXml, toSvg, type SvgExportInput } from "./svg.js";

const region = "region:aws-us-gov:us-gov-west-1";
const subnet = ec2Arn("subnet/subnet-a");
const web = ec2Arn("instance/i-web");
const db = ec2Arn("instance/i-db");
const view: Graph = {
  nodes: [
    node({ id: region, type: "container:region", name: "us-gov-west-1" }),
    node({ id: subnet, type: "ec2:subnet", name: "app <subnet>", parentId: region, attrs: { mapPublicIpOnLaunch: false } }),
    node({ id: web, type: "ec2:instance", name: 'web "01" & co', parentId: subnet }),
    node({ id: db, type: "ec2:instance", name: "db", parentId: subnet }),
  ],
  edges: [edge(web, db, "connects-to", "declared"), { ...edge(subnet, db, "route"), label: "0.0.0.0/0" }],
};
const boxes: LayoutBox[] = [
  { id: region, x: 0, y: 0, width: 600, height: 300 },
  { id: subnet, x: 20, y: 40, width: 500, height: 200, parentId: region },
  { id: web, x: 10, y: 40, width: 168, height: 72, parentId: subnet },
  { id: db, x: 300, y: 40, width: 168, height: 72, parentId: subnet },
];
const routes = [
  { id: edgeLayoutId(edge(web, db, "connects-to", "declared")), points: [{ x: 198, y: 156 }, { x: 330, y: 156 }] },
];
const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path d="M0 0h48v48H0z" fill="#ed7100"/></svg>';
const marked = { ...rulesWith(), markings: { enabled: true, text: "UNCLASSIFIED//FOUO", color: "#007a33" } };
const denied = [{ service: "lambda", region: "us-gov-west-1", code: "access-denied" as const, message: "denied" }];

const input = (overrides: Partial<SvgExportInput> = {}): SvgExportInput => ({
  geometry: exportGeometry(view, boxes, routes),
  stamp: exportStamp(marked, denied),
  icons: new Map([["ec2-instance.svg", icon]]),
  iconFor: (entry) => (entry.type === "ec2:instance" ? "ec2-instance.svg" : undefined),
  typeLabel: (type) => (type === "ec2:instance" ? "EC2 instance" : type),
  ...overrides,
});

describe("toSvg", () => {
  test("stamps the marking top and bottom and the coverage note below the top marking", () => {
    const svg = toSvg(input());
    expect(svg.split("UNCLASSIFIED//FOUO")).toHaveLength(3);
    expect(svg.indexOf("marking-top")).toBeLessThan(svg.indexOf("coverage-note"));
    expect(svg.indexOf("coverage-note")).toBeLessThan(svg.indexOf('class="diagram"'));
    expect(svg).toContain("Partial scan. Not scanned: lambda: us-gov-west-1 (access denied)");
    expect(svg).toContain('fill="#ffffff" font-size="14" font-weight="bold"');
  });

  test("an empty stamp adds no marking or note", () => {
    const svg = toSvg(input({ stamp: exportStamp(rulesWith(), []) }));
    expect(svg).not.toContain("marking");
    expect(svg).not.toContain("coverage-note");
  });

  test("escapes names and inlines each icon once, with no remote references", () => {
    const svg = toSvg(input());
    expect(svg).toContain("web &quot;01&quot; &amp; co");
    expect(svg).toContain("app &lt;subnet&gt;");
    expect(svg.split("data:image/svg+xml").length - 1).toBe(1);
    expect(svg.split('href="#icon-ec2-instance-svg"').length - 1).toBe(2);
    expect((svg.match(/https?:\/\/[^"\s]+/gu) ?? []).filter((url) => !url.startsWith("http://www.w3.org/"))).toEqual([]);
    expect(svg).not.toMatch(/href="(?!data:|#)/u);
  });

  test("draws declared edges dashed with an arrow, labels, and roles", () => {
    const roles = new Map<string, ViewEntry>([
      [web, { id: web, role: "member", flag: "needs-subsystem-tag" }],
      [db, { id: db, role: "shared", subsystem: "Imagery" }],
      [subnet, { id: subnet, role: "context" }],
    ]);
    const svg = toSvg(input({ roles }));
    // Points are in diagram coordinates; the diagram group carries the page offset.
    expect(svg).toMatch(/<polyline points="198,156 330,156" fill="none" stroke="#7d8998" stroke-width="1.5" stroke-dasharray="6 4" marker-end="url\(#arrow\)"\/>/u);
    expect(svg).toContain("Needs a sub-system tag");
    expect(svg).toContain(">Imagery</text>");
    expect(svg).toMatch(/class="container" data-id="[^"]*subnet-a" opacity="0.55"/u);
  });

  test("labels subnets Public or Private and shows the instance ID under the name", () => {
    const publicSubnet = ec2Arn("subnet/subnet-pub");
    const named = ec2Arn("instance/i-0abc123");
    const cueView: Graph = {
      nodes: [
        ...view.nodes.filter((entry) => entry.id !== web),
        node({ id: publicSubnet, type: "ec2:subnet", name: "web-a", parentId: region, attrs: { mapPublicIpOnLaunch: true, cidr: "10.0.1.0/24" } }),
        node({ id: named, type: "ec2:instance", name: "web-01", parentId: publicSubnet, attrs: { resourceId: "i-0abc123" } }),
      ],
      edges: [],
    };
    const cueBoxes: LayoutBox[] = [
      ...boxes.filter((box) => box.id !== web),
      { id: publicSubnet, x: 20, y: 250, width: 300, height: 120, parentId: region },
      { id: named, x: 10, y: 40, width: 168, height: 72, parentId: publicSubnet },
    ];
    const svg = toSvg(input({ geometry: exportGeometry(cueView, cueBoxes, []) }));
    expect(svg).toContain("web-a \u00b7 Public \u00b7 10.0.1.0/24</text>");
    expect(svg).toContain("app &lt;subnet&gt; \u00b7 Private</text>");
    expect(svg).toContain(">web-01</text>");
    expect(svg).toContain(">i-0abc123</text>");
  });
  test("is deterministic", () => {
    const shuffled = exportGeometry(shuffledGraph(view), [...boxes].reverse(), routes);
    expect(toSvg(input({ geometry: shuffled }))).toBe(toSvg(input()));
    expect(escapeXml(`a<b>&"c'`)).toBe("a&lt;b&gt;&amp;&quot;c&apos;");
  });
});

describe("toSvg VPC label", () => {
  const vpcId = ec2Arn("vpc/vpc-a");
  const vpcView = (name: string, attrs: Record<string, string | number | boolean>): SvgExportInput => ({
    ...input(),
    geometry: exportGeometry(
      { nodes: [node({ id: region, type: "container:region", name: "us-gov-west-1" }), node({ id: vpcId, type: "ec2:vpc", name, parentId: region, attrs })], edges: [] },
      [
        { id: region, x: 0, y: 0, width: 600, height: 300 },
        { id: vpcId, x: 20, y: 40, width: 500, height: 200, parentId: region },
      ],
      [],
    ),
  });

  test("shows the name, VPC ID, and CIDR", () => {
    expect(toSvg(vpcView("egis-vpc", { resourceId: "vpc-0abc123", cidr: "10.0.0.0/16" }))).toContain(
      "egis-vpc \u00b7 vpc-0abc123 \u00b7 10.0.0.0/16</text>",
    );
  });

  test("does not repeat the ID when the VPC has no Name tag, and escapes names", () => {
    const svg = toSvg(vpcView("vpc-0abc123", { resourceId: "vpc-0abc123", cidr: "10.0.0.0/16" }));
    expect(svg).toContain(">vpc-0abc123 \u00b7 10.0.0.0/16</text>");
    expect(svg).not.toContain("vpc-0abc123 \u00b7 vpc-0abc123");
    expect(toSvg(vpcView("a & <b>", { resourceId: "vpc-1" }))).toContain("a &amp; &lt;b&gt; \u00b7 vpc-1</text>");
  });

  test("shows no CIDR text or separator when the CIDR is unknown", () => {
    expect(toSvg(vpcView("egis-vpc", { resourceId: "vpc-0abc123" }))).toContain(">egis-vpc \u00b7 vpc-0abc123</text>");
  });
});

describe("toSvg Name tag only", () => {
  const sentinelTags = (): Record<string, string> =>
    Object.fromEntries([...Array(45).keys()].map((i) => [`SENTINEL-KEY-${i}`, `SENTINEL-VALUE-${i}`]));
  const vpcId = ec2Arn("vpc/vpc-a");
  const named = ec2Arn("instance/i-named");
  const bare = ec2Arn("instance/i-0fallback");
  const tagView: Graph = {
    nodes: [
      node({ id: region, type: "container:region", name: "us-gov-west-1" }),
      node({ id: vpcId, type: "ec2:vpc", name: "vpc-named", parentId: region, tags: { ...sentinelTags(), Name: "vpc-named" } }),
      node({ id: subnet, type: "ec2:subnet", name: "subnet-named", parentId: vpcId, tags: { ...sentinelTags(), Name: "subnet-named" } }),
      node({ id: named, type: "ec2:instance", name: "web-named", parentId: subnet, tags: { ...sentinelTags(), Name: "web-named" } }),
      node({ id: bare, type: "ec2:instance", name: "i-0fallback", parentId: subnet, tags: sentinelTags() }),
    ],
    edges: [],
  };
  const tagBoxes: LayoutBox[] = [
    { id: region, x: 0, y: 0, width: 700, height: 400 },
    { id: vpcId, x: 20, y: 40, width: 640, height: 320, parentId: region },
    { id: subnet, x: 20, y: 40, width: 560, height: 220, parentId: vpcId },
    { id: named, x: 10, y: 40, width: 168, height: 72, parentId: subnet },
    { id: bare, x: 200, y: 40, width: 168, height: 72, parentId: subnet },
  ];

  test("draws the Name tag, falls back to the resource ID, and prints no other tag key or value", () => {
    const svg = toSvg(input({ geometry: exportGeometry(tagView, tagBoxes, []) }));
    expect(svg).toContain(">web-named</text>");
    expect(svg).toContain(">i-0fallback</text>");
    for (const [key, value] of Object.entries(sentinelTags())) {
      expect(svg).not.toContain(key);
      expect(svg).not.toContain(value);
    }
  });
});
