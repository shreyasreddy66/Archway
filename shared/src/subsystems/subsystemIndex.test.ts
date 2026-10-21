import { describe, expect, test } from "@jest/globals";

import type { Graph } from "../schema/scan.js";
import { ec2Arn, node, shuffledGraph } from "../test/graphFixture.js";
import { isContextNode, subsystemIndex, subsystemOf } from "./subsystemIndex.js";

const keys = { subsystem: "Fixture.Subsystem" };
const tagged = (id: string, value: string | undefined, type = "ec2:instance") =>
  node({ id: ec2Arn(id), type, tags: value === undefined ? {} : { "Fixture.Subsystem": value } });

const graph: Graph = {
  nodes: [
    tagged("instance/i-a", "Maritime"),
    tagged("instance/i-b", " Maritime "),
    tagged("instance/i-c", "maritime"),
    tagged("instance/i-d", "Imagery"),
    tagged("instance/i-e", ""),
    tagged("instance/i-f", undefined),
    { ...tagged("instance/i-g", "Maritime"), tagReadState: "unknown" },
    tagged("vpc/vpc-a", "Maritime", "ec2:vpc"),
    tagged("subnet/subnet-a", "Maritime", "ec2:subnet"),
    node({ id: "region:aws-us-gov:us-gov-west-1", type: "container:region", tags: { "Fixture.Subsystem": "Maritime" } }),
    node({ id: "external:declared:x", type: "external:declared", tags: { "Fixture.Subsystem": "Maritime" } }),
  ],
  edges: [],
};

describe("subsystemIndex", () => {
  test("counts trimmed, case-sensitive values sorted by value (D10)", () => {
    expect(subsystemIndex(graph, keys).values).toEqual([
      { value: "Imagery", count: 1 },
      { value: "Maritime", count: 2 },
      { value: "maritime", count: 1 },
    ]);
  });

  test("excludes containers, stubs, and routing infrastructure; counts unreadable tags separately", () => {
    expect(subsystemIndex(graph, keys).unreadable).toBe(1);
    expect(isContextNode({ type: "ec2:route-table" })).toBe(true);
    expect(isContextNode({ type: "rds:db-instance" })).toBe(false);
  });

  test("reads only the configured key", () => {
    expect(subsystemIndex(graph, { subsystem: "Other.Subsystem" }).values).toEqual([]);
  });

  test("blank values and unknown tags have no sub-system", () => {
    expect(subsystemOf(tagged("instance/i-e", "  "), keys)).toBeUndefined();
    expect(subsystemOf({ ...tagged("instance/i-a", "Maritime"), tagReadState: "unknown" }, keys)).toBeUndefined();
  });

  test("is deterministic under shuffled input", () => {
    expect(subsystemIndex(shuffledGraph(graph), keys)).toEqual(subsystemIndex(graph, keys));
  });
});
