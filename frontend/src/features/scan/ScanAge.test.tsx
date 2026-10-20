import { describe, expect, test } from "@jest/globals";
import { render, screen } from "@testing-library/react";

import ScanAge, { describeScanAge } from "./ScanAge.js";

const now = new Date("2026-10-20T16:00:00.000Z");

describe("ScanAge", () => {
  test("renders the missing-cache state", () => {
    render(<ScanAge now={now} />);
    expect(screen.getByText("No cached scan")).not.toBeNull();
  });

  test("renders a fresh scan with a machine-readable timestamp", () => {
    render(<ScanAge scannedAt="2026-10-20T15:55:00.000Z" now={now} />);
    const time = screen.getByText("Scanned 5 minutes ago");

    expect(time.getAttribute("datetime")).toBe("2026-10-20T15:55:00.000Z");
    expect(time.parentElement?.className).toContain("scan-age--fresh");
  });

  test("renders an aged scan with a rescan hint", () => {
    render(<ScanAge scannedAt="2026-10-17T16:00:00.000Z" now={now} />);
    const paragraph = screen.getByText("Scanned 3 days ago").parentElement;

    expect(paragraph?.className).toContain("scan-age--aged");
    expect(paragraph?.textContent).toContain("consider rescanning");
  });

  test.each([
    ["2026-10-20T16:00:00.000Z", "Scanned just now", "fresh"],
    ["2026-10-20T15:59:00.000Z", "Scanned 1 minute ago", "fresh"],
    ["2026-10-20T15:00:00.000Z", "Scanned 1 hour ago", "fresh"],
    ["2026-10-19T16:30:00.000Z", "Scanned 23 hours ago", "fresh"],
    ["2026-10-19T16:00:00.000Z", "Scanned 1 day ago", "aged"],
    ["2026-10-20T12:00:00-04:00", "Scanned just now", "fresh"],
    ["2026-10-20T16:05:00.000Z", "Scanned just now", "fresh"],
  ])("describes %s as %s", (scannedAt, text, kind) => {
    expect(describeScanAge(scannedAt, now)).toEqual({ kind, text, scannedAt });
  });
});
