import { describe, expect, test } from "@jest/globals";

import { rulesWith } from "../test/rulesFixture.js";
import { csvCell, toCsv } from "./csv.js";
import { exportStamp } from "./exportStamp.js";

const marked = { ...rulesWith(), markings: { enabled: true, text: "UNCLASSIFIED", color: "#007a33" } };
const denied = [{ service: "es", region: "us-gov-west-1", code: "access-denied" as const, message: "denied arn:secret" }];

describe("exportStamp", () => {
  test("carries the marking when enabled and the coverage note when partial", () => {
    expect(exportStamp(marked, denied)).toEqual({
      marking: { text: "UNCLASSIFIED", color: "#007a33" },
      coverageNote: expect.stringContaining("es") as unknown as string,
    });
    expect(JSON.stringify(exportStamp(marked, denied))).not.toContain("arn:secret");
  });

  test("is empty without markings, rules, or gaps", () => {
    expect(exportStamp(rulesWith(), [])).toEqual({});
    expect(exportStamp(undefined, [])).toEqual({});
    expect(exportStamp(undefined, [{ service: "ec2", code: "route-blackhole", message: "x" }])).toEqual({});
  });
});

describe("CSV", () => {
  test("quotes per RFC 4180", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell('a "quoted", value')).toBe('"a ""quoted"", value"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
  });

  test("neutralizes formula-like cells (E7)", () => {
    expect(["=1+1", "+cmd", "-2", "@SUM(A1)", "\tx"].map(csvCell)).toEqual(["'=1+1", "'+cmd", "'-2", "'@SUM(A1)", "'\tx"]);
    expect(csvCell("=a,b")).toBe("\"'=a,b\"");
  });

  test("stamps the marking first and last and the coverage note second, with CRLF", () => {
    const csv = toCsv(["type", "name"], [["ec2:instance", "web"]], exportStamp(marked, denied));
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("UNCLASSIFIED");
    expect(lines[1]).toContain("es");
    expect(lines.slice(2, 4)).toEqual(["type,name", "ec2:instance,web"]);
    expect(lines.slice(4)).toEqual(["UNCLASSIFIED", ""]);
    expect(csv.charCodeAt(0)).not.toBe(0xfeff);
  });

  test("an unstamped CSV is just the header and rows", () => {
    expect(toCsv(["a"], [["1"], ["2"]], exportStamp(undefined, []))).toBe("a\r\n1\r\n2\r\n");
  });
});
