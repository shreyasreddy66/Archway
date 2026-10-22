import { afterEach, describe, expect, jest, test } from "@jest/globals";
import { exportStamp, type UnassignedRow } from "@aws-diagrammer/shared";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { fixtureRules } from "../../test/rulesFixture.js";
import UnassignedList from "./UnassignedList.js";

const rows: UnassignedRow[] = [
  { id: "arn:a", type: "ec2:instance", name: "zeta", region: "us-gov-west-1", createdAt: "2026-03-01T08:00:00.000Z", category: "orphaned" },
  { id: "arn:b", type: "ec2:instance", name: "alpha", region: "us-gov-west-1", category: "orphaned" },
  { id: "arn:c", type: "rds:db-instance", name: "mid", region: "us-gov-east-1", createdAt: "2026-01-01T08:00:00.000Z", category: "untagged" },
];

const names = (): string[] =>
  within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.querySelectorAll("td")[1]?.textContent ?? "");

/** jsdom's Blob has no `text()`; FileReader reads it. */
const readBlob = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("unreadable blob"));
    reader.readAsText(blob);
  });

const stamp = exportStamp({ ...fixtureRules, markings: { enabled: true, text: "UNCLASSIFIED", color: "#007a33" } }, []);

afterEach(() => {
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
  jest.restoreAllMocks();
});

describe("UnassignedList", () => {
  test("shows type labels, names, regions, dates or unknown, and category in the default order", () => {
    render(<UnassignedList rows={rows} onShowNode={() => undefined} stamp={stamp} fileName="u.csv" />);
    expect(screen.getByRole("table").querySelector("caption")?.textContent).toBe("Unassigned resources (3)");
    expect(names()).toEqual(["alpha", "zeta", "mid"]);
    const cells = [...screen.getAllByRole("row")[1]!.querySelectorAll("td")].map((cell) => cell.textContent);
    expect(cells).toEqual(["EC2 instance", "alpha", "us-gov-west-1", "unknown", "Orphaned"]);
  });

  test("header buttons sort by a column and toggle direction, with aria-sort", () => {
    render(<UnassignedList rows={rows} onShowNode={() => undefined} stamp={stamp} fileName="u.csv" />);
    const created = screen.getByRole("button", { name: "Created" });
    fireEvent.click(created);
    expect(names()).toEqual(["mid", "zeta", "alpha"]);
    expect(created.closest("th")?.getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(created);
    expect(names()).toEqual(["zeta", "mid", "alpha"]);
    expect(created.closest("th")?.getAttribute("aria-sort")).toBe("descending");
    expect(screen.getByRole("button", { name: "Name" }).closest("th")?.getAttribute("aria-sort")).toBe("none");
  });

  test("each row's name centers its resource", () => {
    const shown: string[] = [];
    render(<UnassignedList rows={rows} onShowNode={(id) => shown.push(id)} stamp={stamp} fileName="u.csv" />);
    fireEvent.click(screen.getByRole("button", { name: "mid" }));
    expect(shown).toEqual(["arn:c"]);
  });

  test("exports the rows in the current sort order through the shared stamp", async () => {
    const blobs: Blob[] = [];
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: (blob: Blob) => {
        blobs.push(blob);
        return "blob:local/u";
      },
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    const names: string[] = [];
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    render(<UnassignedList rows={rows} onShowNode={() => undefined} stamp={stamp} fileName="u.csv" />);
    fireEvent.click(screen.getByRole("button", { name: "Created" }));
    fireEvent.click(screen.getByRole("button", { name: "Export Unassigned CSV" }));
    expect(names).toEqual(["u.csv"]);
    const blob = blobs[0];
    const csv = blob === undefined ? "" : await readBlob(blob);
    expect(csv.startsWith("UNCLASSIFIED")).toBe(true);
    expect(csv.indexOf(",mid,")).toBeLessThan(csv.indexOf(",zeta,"));
    expect(csv.indexOf(",zeta,")).toBeLessThan(csv.indexOf(",alpha,"));
    expect(csv).toContain("ec2:instance,arn:b,alpha,us-gov-west-1,unknown,orphaned");
  });
});
