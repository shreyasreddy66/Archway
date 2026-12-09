import { beforeAll, describe, expect, test } from "@jest/globals";
import type { Graph, Node, ReferenceResolution } from "@aws-diagrammer/shared";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ElkNode } from "elkjs";

import ArchitectureCanvas from "../../diagram/ArchitectureCanvas.js";
import type { ElkLayout } from "../../diagram/layout.js";
import { installReactFlowEnvironment } from "../../test/reactFlowEnvironment.js";
import SidePanel, { attributeText, type PanelConnections } from "./SidePanel.js";

const region = "us-gov-west-1";
const base = (overrides: Partial<Node>): Node => ({
  id: "arn:web",
  type: "ec2:instance",
  name: "fixture-web-01",
  region,
  az: "us-gov-west-1a",
  attachments: [],
  tags: { Name: "fixture-web-01", Owner: "fixture-team" },
  tagReadState: "known",
  attrs: {
    instanceType: "m5.xlarge",
    securityGroupIds: ["sg-web"],
    reachability: {
      state: "known",
      inbound: [
        { protocol: "tcp", ports: "443", kind: "resource", peer: "arn:alb", peerName: "fixture-alb", viaGroupId: "sg-web" },
        { protocol: "tcp", ports: "22", kind: "prefix-list", peer: "pl-admin", viaGroupId: "sg-web" },
      ],
      outbound: [{ protocol: "all", ports: "all", kind: "cidr", peer: "0.0.0.0/0", viaGroupId: "sg-web" }],
    },
  },
  ...overrides,
});

beforeAll(() => {
  installReactFlowEnvironment();
});

describe("SidePanel", () => {
  test("shows attributes, tags, and reachability tables with ports", () => {
    render(<SidePanel node={base({})} onClose={() => undefined} />);

    expect(screen.getByRole("complementary", { name: "Resource details" })).not.toBeNull();
    expect(screen.getByRole("heading", { name: "fixture-web-01" })).not.toBeNull();
    expect(screen.getByText("m5.xlarge")).not.toBeNull();
    expect(screen.getByText("fixture-team")).not.toBeNull();
    const inbound = screen.getByRole("table", { name: "Inbound" });
    expect(inbound.textContent).toContain("fixture-alb");
    expect(inbound.textContent).toContain("443");
    expect(inbound.textContent).toContain("pl-admin");
    expect(screen.getByRole("table", { name: "Outbound" }).textContent).toContain("0.0.0.0/0");
  });

  test("lists a VPC's ID and CIDR in its attributes", () => {
    render(
      <SidePanel
        node={base({ type: "ec2:vpc", name: "egis-vpc", attrs: { resourceId: "vpc-0abc123", cidr: "10.0.0.0/16" } })}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByText("resourceId")).not.toBeNull();
    expect(screen.getByText("vpc-0abc123")).not.toBeNull();
    expect(screen.getByText("cidr")).not.toBeNull();
    expect(screen.getByText("10.0.0.0/16")).not.toBeNull();
  });
  test("distinguishes unknown tags from no tags", () => {
    const { rerender } = render(<SidePanel node={base({ tags: {}, tagReadState: "unknown" })} onClose={() => undefined} />);
    expect(screen.getByText(/Tags unknown/u)).not.toBeNull();
    expect(screen.queryByText("No tags")).toBeNull();

    rerender(<SidePanel node={base({ tags: {}, tagReadState: "known" })} onClose={() => undefined} />);
    expect(screen.getByText("No tags")).not.toBeNull();
  });

  test("states unknown reachability and lists blackhole routes for route tables", () => {
    render(
      <SidePanel
        node={base({
          type: "ec2:route-table",
          attrs: {
            reachability: { state: "unknown", inbound: [], outbound: [] },
            blackholeRoutes: [{ destination: "203.0.113.128/25", target: "i-fixture-router" }],
          },
        })}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByText(/Reachability unknown/u)).not.toBeNull();
    expect(screen.getByRole("region", { name: "Blackhole routes" }).textContent).toContain(
      "destination: 203.0.113.128/25; target: i-fixture-router",
    );
  });

  test("moves focus to the heading and closes on Escape or the close button", () => {
    const closes: string[] = [];
    render(<SidePanel node={base({})} onClose={() => closes.push("closed")} />);

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "fixture-web-01" }));
    fireEvent.keyDown(screen.getByRole("complementary"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(closes).toEqual(["closed", "closed"]);
  });

  test("formats nested attribute values compactly", () => {
    expect(attributeText([{ port: 443, protocol: "HTTPS" }])).toBe("port: 443; protocol: HTTPS");
    expect(attributeText([])).toBe("—");
    expect(attributeText(true)).toBe("true");
  });
});

describe("canvas selection", () => {
  const graph: Graph = {
    nodes: [
      { ...base({}), id: "region", type: "container:region", name: region, attrs: {}, tags: {} },
      { ...base({}), parentId: "region" },
    ],
    edges: [],
  };
  const layout: ElkLayout = (elkGraph) => {
    const place = (entry: ElkNode): ElkNode => {
      const children = entry.children?.map((child, index) => ({ ...place(child), x: 10 + index * 200, y: 30 }));
      return { ...entry, ...(children === undefined ? {} : { children }) };
    };
    return Promise.resolve(place(elkGraph));
  };

  test("selects a node by click and by Enter on the focused node", async () => {
    const selected: string[] = [];
    render(<ArchitectureCanvas graph={graph} layout={layout} onSelectNode={(id) => selected.push(id)} />);
    const node = await screen.findByLabelText("EC2 instance fixture-web-01");

    fireEvent.click(node);
    act(() => {
      node.focus();
    });
    fireEvent.keyDown(node, { key: "Enter" });

    expect(selected).toEqual(["arn:web", "arn:web"]);
  });
});

describe("SidePanel declared dependencies", () => {
  const resolutions: ReferenceResolution[] = [
    { sourceId: "arn:web", reference: "portal-01", status: "resolved", targetIds: ["arn:portal"], matchedTypes: ["ec2:instance"] },
    { sourceId: "arn:web", reference: "egis-db", status: "ambiguous", targetIds: [], matchedTypes: ["ec2:instance", "rds:db-instance"] },
    { sourceId: "arn:web", reference: "license-server", status: "unresolved", targetIds: [], matchedTypes: [] },
    { sourceId: "arn:web", reference: "elb", status: "malformed", targetIds: [], matchedTypes: [] },
    { sourceId: "arn:other", reference: "license-server", status: "unresolved", targetIds: [], matchedTypes: [] },
  ];
  const names: Record<string, string> = {
    "arn:portal": "fixture-portal-01",
    "arn:web": "fixture-web-01",
    "arn:other": "fixture-other",
    "external:declared:license-server": "license-server",
  };
  const connections = (shown: string[]): PanelConnections => ({
    resolutions,
    nameOf: (id) => names[id] ?? id,
    onShowNode: (id) => shown.push(id),
  });

  test("lists each reference with its status, and a resolved target centers its node", () => {
    const shown: string[] = [];
    render(<SidePanel node={base({})} onClose={() => undefined} connections={connections(shown)} />);
    const section = screen.getByRole("region", { name: "Connects to" });
    expect(section.textContent).toContain("portal-01 (resolved)");
    expect(section.textContent).toContain("egis-db (ambiguous: add a type prefix such as rds: or ec2:; matches ec2:instance, rds:db-instance)");
    expect(section.textContent).toContain("license-server (not found in this account; drawn outside it)");
    expect(section.textContent).toContain("elb (malformed)");
    fireEvent.click(screen.getByText("fixture-portal-01"));
    expect(shown).toEqual(["arn:portal"]);
    expect(screen.queryByRole("region", { name: "Declared references to review" })).toBeNull();
  });

  test("a stub lists every unresolved reference with its callers for review", () => {
    const shown: string[] = [];
    const stub = base({ id: "external:declared:license-server", type: "external:declared", name: "license-server", attrs: {} });
    render(<SidePanel node={stub} onClose={() => undefined} connections={connections(shown)} />);
    const review = screen.getByRole("region", { name: "Declared references to review" });
    expect(review.textContent).toBe("Declared references to reviewlicense-server from fixture-web-01fixture-other");
    fireEvent.click(screen.getByText("fixture-other"));
    expect(shown).toEqual(["arn:other"]);
  });

  test("omits both sections without rules", () => {
    render(<SidePanel node={base({})} onClose={() => undefined} />);
    expect(screen.queryByRole("region", { name: "Connects to" })).toBeNull();
  });
});

describe("SidePanel tag compliance", () => {
  test("lists violations and references to review", () => {
    render(
      <SidePanel
        node={base({})}
        onClose={() => undefined}
        compliance={{
          nodeId: "arn:web",
          state: "non-compliant",
          violations: [
            { kind: "missing", key: "CostCenter" },
            { kind: "not-allowed", key: "Environment", value: "Prod", allowed: ["dev", "prod"] },
          ],
          review: ["typo-host"],
        }}
      />,
    );
    const section = screen.getByRole("region", { name: "Tag compliance" });
    expect([...section.querySelectorAll("li")].map((item) => item.textContent)).toEqual([
      "missing CostCenter",
      "Environment=Prod not in [dev, prod]",
    ]);
    expect(section.textContent).toContain("Declared references to review: typo-host");
  });

  test("says Compliant or Unknown, and is omitted without a result", () => {
    const { rerender } = render(
      <SidePanel node={base({})} onClose={() => undefined} compliance={{ nodeId: "arn:web", state: "compliant", violations: [], review: [] }} />,
    );
    expect(screen.getByRole("region", { name: "Tag compliance" }).textContent).toBe("Tag complianceCompliant");
    rerender(
      <SidePanel node={base({})} onClose={() => undefined} compliance={{ nodeId: "arn:web", state: "unknown", violations: [], review: [] }} />,
    );
    expect(screen.getByRole("region", { name: "Tag compliance" }).textContent).toContain("Unknown: tags could not be read");
    rerender(<SidePanel node={base({})} onClose={() => undefined} />);
    expect(screen.queryByRole("region", { name: "Tag compliance" })).toBeNull();
  });
});
