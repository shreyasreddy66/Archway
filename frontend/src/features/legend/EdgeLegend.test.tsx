import { describe, expect, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";

import EdgeLegend, { presentEdgeKinds } from "./EdgeLegend.js";

const edge = (kind: "route" | "connects-to" | "lb-target") => ({
  source: "a",
  target: "b",
  kind,
  origin: kind === "connects-to" ? ("declared" as const) : ("discovered" as const),
});

describe("EdgeLegend", () => {
  test("lists only kinds present, in legend order", () => {
    expect(presentEdgeKinds({ nodes: [], edges: [edge("connects-to"), edge("route"), edge("route")] })).toEqual([
      "route",
      "connects-to",
    ]);
  });

  test("labels each switch and reports toggles", () => {
    const toggles: Array<[string, boolean]> = [];
    render(
      <EdgeLegend
        kinds={["route", "connects-to"]}
        hidden={new Set(["route"])}
        onToggle={(kind, visible) => toggles.push([kind, visible])}
      />,
    );
    const routes = screen.getByRole("checkbox", { name: "Routes" });
    const declared = screen.getByRole("checkbox", { name: "Declared dependencies (ConnectsTo)" });
    expect((routes as HTMLInputElement).checked).toBe(false);
    expect((declared as HTMLInputElement).checked).toBe(true);
    declared.focus();
    expect(document.activeElement).toBe(declared);
    fireEvent.click(declared);
    fireEvent.click(routes);
    expect(toggles).toEqual([
      ["connects-to", false],
      ["route", true],
    ]);
    expect(screen.getByRole("group", { name: "Edge kinds" })).not.toBeNull();
  });

  test("renders nothing without edges", () => {
    const { container } = render(<EdgeLegend kinds={[]} hidden={new Set()} onToggle={() => undefined} />);
    expect(container.innerHTML).toBe("");
  });
});
