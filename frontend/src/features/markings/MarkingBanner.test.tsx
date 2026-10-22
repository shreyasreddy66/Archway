import { describe, expect, test } from "@jest/globals";
import { render, screen } from "@testing-library/react";

import MarkingBanner from "./MarkingBanner.js";

describe("MarkingBanner", () => {
  test("shows the configured text and color with contrasting text, as a named region", () => {
    render(<MarkingBanner markings={{ enabled: true, text: "UNCLASSIFIED", color: "#007a33" }} position="top" />);
    const banner = screen.getByRole("region", { name: "Classification marking, top" });
    expect(banner.textContent).toBe("UNCLASSIFIED");
    expect(banner.style.backgroundColor).toBe("rgb(0, 122, 51)");
    expect(banner.style.color).toBe("rgb(255, 255, 255)");
  });

  test("uses black text on a light marking color", () => {
    render(<MarkingBanner markings={{ enabled: true, text: "CUI", color: "#fce83a" }} position="bottom" />);
    expect(screen.getByRole("region", { name: "Classification marking, bottom" }).style.color).toBe("rgb(0, 0, 0)");
  });

  test("renders nothing when markings are disabled or there are no rules", () => {
    expect(render(<MarkingBanner markings={{ enabled: false, text: "X", color: "#000000" }} position="top" />).container.innerHTML).toBe("");
    expect(render(<MarkingBanner markings={undefined} position="top" />).container.innerHTML).toBe("");
  });
});
