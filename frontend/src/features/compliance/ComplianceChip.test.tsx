import { describe, expect, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";

import ComplianceChip from "./ComplianceChip.js";

describe("ComplianceChip", () => {
  test("shows the counts as a status without an action", () => {
    render(<ComplianceChip nonCompliant={3} unknown={1} />);
    expect(screen.getByRole("status").textContent).toBe("3 non-compliant, 1 unknown");
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("omits the unknown count when zero", () => {
    render(<ComplianceChip nonCompliant={0} unknown={0} />);
    expect(screen.getByRole("status").textContent).toBe("0 non-compliant");
  });

  test("becomes a labelled button that activates the overlay", () => {
    const activated: number[] = [];
    render(<ComplianceChip nonCompliant={2} unknown={0} onActivate={() => activated.push(1)} />);
    const button = screen.getByRole("button", { name: "2 non-compliant: show the tag overlay" });
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(activated).toEqual([1]);
  });
});
