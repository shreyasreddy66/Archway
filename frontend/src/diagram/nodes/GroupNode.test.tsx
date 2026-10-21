import { beforeAll, describe, expect, test } from "@jest/globals";
import type { Graph, Node } from "@aws-diagrammer/shared";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ElkNode } from "elkjs";

import { installReactFlowEnvironment } from "../../test/reactFlowEnvironment.js";
import ArchitectureCanvas from "../ArchitectureCanvas.js";
import { collapseGroups, memberCountOf } from "../groups.js";
import type { ElkLayout } from "../layout.js";

const region = "us-gov-west-1";
const node = (id: string, type: string, extra: Partial<Node> = {}): Node => ({
  id,
  type,
  name: id,
  region,
  attachments: [],
  tags: {},
  tagReadState: "known",
  attrs: {},
  ...extra,
});

const graph: Graph = {
  nodes: [
    node("region", "container:region"),
    node("vpc", "ec2:vpc", { parentId: "region" }),
    node("subnet", "ec2:subnet", { parentId: "vpc" }),
    node("web-asg", "autoscaling:group", { parentId: "vpc", attrs: { memberCount: 2 } }),
    node("i-1", "ec2:instance", { parentId: "subnet", groupId: "web-asg" }),
    node("i-2", "ec2:instance", { parentId: "subnet", groupId: "web-asg" }),
    node("tg", "elb:target-group", { parentId: "vpc" }),
  ],
  edges: [
    { source: "tg", target: "i-1", kind: "lb-target", origin: "discovered", label: "443" },
    { source: "tg", target: "i-2", kind: "lb-target", origin: "discovered", label: "443" },
    { source: "i-1", target: "i-2", kind: "connects-to", origin: "declared" },
  ],
};

const deterministicLayout: ElkLayout = (elkGraph) => {
  const place = (entry: ElkNode): ElkNode => {
    const children = entry.children?.map((child, index) => ({ ...place(child), x: 10 + index * 200, y: 30 }));
    return { ...entry, ...(children === undefined ? {} : { children }) };
  };
  return Promise.resolve(place(elkGraph));
};

beforeAll(() => {
  installReactFlowEnvironment();
});

describe("collapseGroups", () => {
  test("hides members and reroutes their edges to the group without duplicates or self-loops", () => {
    const collapsed = collapseGroups(graph, new Set());

    expect(collapsed.nodes.map((entry) => entry.id)).toEqual(["region", "vpc", "subnet", "web-asg", "tg"]);
    expect(collapsed.edges).toEqual([{ source: "tg", target: "web-asg", kind: "lb-target", origin: "discovered", label: "443" }]);
  });

  test("restores members and their edges when expanded", () => {
    expect(collapseGroups(graph, new Set(["web-asg"]))).toBe(graph);
  });

  test("reads the recorded member count, falling back to members present", () => {
    expect(memberCountOf(graph, "web-asg")).toBe(2);
    expect(memberCountOf({ ...graph, nodes: graph.nodes.map((entry) => ({ ...entry, attrs: {} })) }, "web-asg")).toBe(2);
  });
});

describe("GroupNode on the canvas", () => {
  test("renders collapsed by default with the count in its accessible name", async () => {
    render(<ArchitectureCanvas graph={graph} layout={deterministicLayout} />);

    expect(await screen.findByLabelText("Auto Scaling group web-asg, 2 instances")).not.toBeNull();
    expect(screen.queryByLabelText("EC2 instance i-1")).toBeNull();
    const toggle = screen.getByRole("button", { name: "Expand web-asg, 2 instances" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  test("Enter or Space on the focused toggle expands and collapses the group", async () => {
    render(<ArchitectureCanvas graph={graph} layout={deterministicLayout} />);
    const toggle = await screen.findByRole("button", { name: "Expand web-asg, 2 instances" });

    act(() => {
      toggle.focus();
    });
    expect(document.activeElement).toBe(toggle);
    // Native buttons activate on Enter and Space by dispatching click.
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByText("i-1")).not.toBeNull());
    expect(screen.getByLabelText("EC2 instance i-1")).not.toBeNull();
    const collapse = screen.getByRole("button", { name: "Collapse web-asg, 2 instances" });
    expect(collapse.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(collapse);
    await waitFor(() => expect(screen.queryByText("i-1")).toBeNull());
  });
});
