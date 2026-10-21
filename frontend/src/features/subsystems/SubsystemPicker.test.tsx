import { describe, expect, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";

import SubsystemPicker, { allResources, unassignedValue } from "./SubsystemPicker.js";

const index = {
  values: [
    { value: "Imagery", count: 1 },
    { value: "Maritime", count: 12 },
  ],
  unreadable: 2,
};

describe("SubsystemPicker", () => {
  test("lists All resources first, then values with counts", () => {
    render(<SubsystemPicker index={index} value={allResources} onChange={() => undefined} />);
    const select = screen.getByRole("combobox", { name: "Sub-system" });
    expect([...select.querySelectorAll("option")].map((option) => option.textContent)).toEqual([
      "All resources",
      "Imagery (1)",
      "Maritime (12)",
    ]);
    expect(screen.getByText("2 resources have unreadable tags and cannot be placed in a sub-system.")).not.toBeNull();
  });

  test("reports the selection to the parent and is keyboard operable", () => {
    const chosen: string[] = [];
    render(<SubsystemPicker index={index} value="Imagery" onChange={(value) => chosen.push(value)} />);
    const select = screen.getByRole("combobox", { name: "Sub-system" });
    select.focus();
    expect(document.activeElement).toBe(select);
    fireEvent.change(select, { target: { value: "Maritime" } });
    fireEvent.change(select, { target: { value: allResources } });
    expect(chosen).toEqual(["Maritime", allResources]);
  });

  test("hides the note when every resource's tags were read", () => {
    render(<SubsystemPicker index={{ values: [], unreadable: 0 }} value={allResources} onChange={() => undefined} />);
    expect(screen.queryByText(/unreadable tags/u)).toBeNull();
  });

  test("puts Unassigned with its count at the top, and shows its filter only when selected", () => {
    const chosen: string[] = [];
    const filters: string[] = [];
    const { rerender } = render(
      <SubsystemPicker
        index={index}
        value={allResources}
        onChange={(value) => chosen.push(value)}
        unassignedCount={4}
        onUnassignedFilterChange={(filter) => filters.push(filter)}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Sub-system" });
    expect([...select.querySelectorAll("option")].map((option) => option.textContent)).toEqual([
      "Unassigned (4)",
      "All resources",
      "Imagery (1)",
      "Maritime (12)",
    ]);
    expect(screen.queryByRole("combobox", { name: "Unassigned filter" })).toBeNull();
    fireEvent.change(select, { target: { value: unassignedValue } });
    expect(chosen).toEqual([unassignedValue]);

    rerender(
      <SubsystemPicker
        index={index}
        value={unassignedValue}
        onChange={(value) => chosen.push(value)}
        unassignedCount={4}
        unassignedFilter="both"
        onUnassignedFilterChange={(filter) => filters.push(filter)}
      />,
    );
    const filter = screen.getByRole("combobox", { name: "Unassigned filter" });
    expect([...filter.querySelectorAll("option")].map((option) => option.textContent)).toEqual([
      "Orphaned and Untagged",
      "Orphaned",
      "Untagged",
    ]);
    fireEvent.change(filter, { target: { value: "orphaned" } });
    fireEvent.change(filter, { target: { value: "untagged" } });
    expect(filters).toEqual(["orphaned", "untagged"]);
  });
});
