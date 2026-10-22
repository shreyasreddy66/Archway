import { describe, expect, test } from "@jest/globals";

import type { Graph } from "../schema/scan.js";
import { exportStamp } from "../export/exportStamp.js";
import { ec2Arn, node, rdsArn } from "../test/graphFixture.js";
import { rulesWith } from "../test/rulesFixture.js";
import { sortUnassignedRows, unassignedCsv, unassignedRows } from "./unassignedRows.js";

const a = ec2Arn("instance/i-a");
const b = ec2Arn("instance/i-b");
const c = rdsArn("c");
const graph: Graph = {
  nodes: [
    node({ id: a, type: "ec2:instance", name: "zeta", attrs: { createdAt: "2026-03-01T00:00:00.000Z" } }),
    node({ id: b, type: "ec2:instance", name: "alpha" }),
    node({ id: c, type: "rds:db-instance", name: "mid", attrs: { createdAt: "2026-01-01T00:00:00.000Z" } }),
  ],
  edges: [],
};
const result = { orphaned: [a, b], untagged: [c], unreadable: [] };

describe("unassignedRows", () => {
  test("builds rows with category and optional created date, per filter", () => {
    expect(unassignedRows(graph, result, "both")).toEqual([
      { id: a, type: "ec2:instance", name: "zeta", region: "us-gov-west-1", createdAt: "2026-03-01T00:00:00.000Z", category: "orphaned" },
      { id: b, type: "ec2:instance", name: "alpha", region: "us-gov-west-1", category: "orphaned" },
      { id: c, type: "rds:db-instance", name: "mid", region: "us-gov-west-1", createdAt: "2026-01-01T00:00:00.000Z", category: "untagged" },
    ]);
    expect(unassignedRows(graph, result, "untagged").map((row) => row.id)).toEqual([c]);
    expect(unassignedRows(graph, result, "orphaned").map((row) => row.id)).toEqual([a, b]);
  });

  test("sorts by default by category, type, then name (E10)", () => {
    expect(sortUnassignedRows(unassignedRows(graph, result, "both")).map((row) => row.name)).toEqual(["alpha", "zeta", "mid"]);
  });

  test("sorts any column both ways, keeping unknown dates last", () => {
    const rows = unassignedRows(graph, result, "both");
    expect(sortUnassignedRows(rows, "createdAt", "ascending").map((row) => row.name)).toEqual(["mid", "zeta", "alpha"]);
    expect(sortUnassignedRows(rows, "createdAt", "descending").map((row) => row.name)).toEqual(["zeta", "mid", "alpha"]);
    expect(sortUnassignedRows(rows, "name", "descending").map((row) => row.name)).toEqual(["zeta", "mid", "alpha"]);
  });

  test("breaks ties by ID regardless of input order", () => {
    const rows = unassignedRows(graph, result, "both");
    expect(sortUnassignedRows([...rows].reverse(), "region")).toEqual(sortUnassignedRows(rows, "region"));
    expect(sortUnassignedRows(rows, "region").map((row) => row.id)).toEqual([a, b, c].sort());
  });
});

describe("unassignedCsv", () => {
  test("writes rows in the given order with unknown dates and the stamp", () => {
    const rows = sortUnassignedRows(unassignedRows(graph, result, "both"), "name", "descending");
    const csv = unassignedCsv(
      rows,
      exportStamp({ ...rulesWith(), markings: { enabled: true, text: "UNCLASSIFIED", color: "#007a33" } }, []),
    );
    expect(csv.split("\r\n")).toEqual([
      "UNCLASSIFIED",
      "type,id,name,region,created,category",
      `ec2:instance,${a},zeta,us-gov-west-1,2026-03-01T00:00:00.000Z,orphaned`,
      `rds:db-instance,${c},mid,us-gov-west-1,2026-01-01T00:00:00.000Z,untagged`,
      `ec2:instance,${b},alpha,us-gov-west-1,unknown,orphaned`,
      "UNCLASSIFIED",
      "",
    ]);
  });
});
