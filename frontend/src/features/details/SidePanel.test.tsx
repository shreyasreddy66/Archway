import { beforeAll, describe, expect, test } from "@jest/globals";
import type { Graph, Node } from "@aws-diagrammer/shared";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ElkNode } from "elkjs";

import ArchitectureCanvas from "../../diagram/ArchitectureCanvas.js";
import type { ElkLayout } from "../../diagram/layout.js";
import { installReactFlowEnvironment } from "../../test/reactFlowEnvironment.js";
import SidePanel, { attributeText } from "./SidePanel.js";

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
    const node = await screen.findByLabelText("ec2:instance fixture-web-01");

    fireEvent.click(node);
    act(() => {
      node.focus();
    });
    fireEvent.keyDown(node, { key: "Enter" });

    expect(selected).toEqual(["arn:web", "arn:web"]);
  });
});
