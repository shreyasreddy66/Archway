import { beforeAll, describe, expect, test } from "@jest/globals";
import type { Graph, Node } from "@aws-diagrammer/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ElkNode } from "elkjs";

import ArchitectureCanvas from "../../diagram/ArchitectureCanvas.js";
import type { ElkLayout } from "../../diagram/layout.js";
import { installReactFlowEnvironment } from "../../test/reactFlowEnvironment.js";
import SearchBox from "./SearchBox.js";

const node = (id: string, type: string, extra: Partial<Node> = {}): Node => ({
  id,
  type,
  name: id,
  region: "us-gov-west-1",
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
    node("asg", "autoscaling:group", { parentId: "vpc", attrs: { memberCount: 1 } }),
    node("fixture-web-01", "ec2:instance", { parentId: "vpc", groupId: "asg", tags: { Role: "web" } }),
    node("fixture-db", "rds:db-instance", { parentId: "vpc" }),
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

beforeAll(() => {
  installReactFlowEnvironment();
});

const search = (value: string): void => {
  fireEvent.change(screen.getByLabelText("Search resources", { selector: "input" }), { target: { value } });
};

describe("SearchBox", () => {
  test("shows ranked results and a no-match status", () => {
    const chosen: string[] = [];
    render(<SearchBox graph={graph} onSelect={(id) => chosen.push(id)} />);

    search("fixture");
    expect(screen.getAllByRole("listitem").map((item) => item.textContent?.split(" ·")[0])).toEqual([
      "fixture-db",
      "fixture-web-01",
    ]);
    search("zzz");
    expect(screen.getByRole("status").textContent).toBe("No matching resources");
  });

  test("choosing a result reports it and clears the query", () => {
    const chosen: string[] = [];
    render(<SearchBox graph={graph} onSelect={(id) => chosen.push(id)} />);
    search("Role=web");
    fireEvent.click(screen.getByRole("button", { name: /fixture-web-01/u }));

    expect(chosen).toEqual(["fixture-web-01"]);
    expect(screen.queryByRole("list", { name: "Search results" })).toBeNull();
  });
});

describe("search on the canvas", () => {
  test("expands a collapsed group, highlights, selects, and centers the match", async () => {
    const selected: string[] = [];
    const centered: string[] = [];
    const { container } = render(
      <ArchitectureCanvas
        graph={graph}
        layout={layout}
        onSelectNode={(id) => selected.push(id)}
        onCentered={(id) => centered.push(id)}
      />,
    );
    await screen.findByLabelText("Search resources", { selector: "input" });
    expect(screen.queryByText("fixture-web-01")).toBeNull();

    search("fixture-web");
    fireEvent.click(screen.getByRole("button", { name: /fixture-web-01/u }));

    await waitFor(() => expect(centered).toEqual(["fixture-web-01"]));
    expect(selected).toEqual(["fixture-web-01"]);
    expect(container.querySelector('[data-id="fixture-web-01"]')?.classList.contains("diagram-node--highlight")).toBe(true);
  });
});
