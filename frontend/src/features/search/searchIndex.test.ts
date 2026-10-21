import { describe, expect, test } from "@jest/globals";
import type { Graph, Node } from "@aws-diagrammer/shared";

import { searchNodes } from "./searchIndex.js";

const node = (id: string, name: string, extra: Partial<Node> = {}): Node => ({
  id,
  type: "ec2:instance",
  name,
  region: "us-gov-west-1",
  attachments: [],
  tags: {},
  tagReadState: "known",
  attrs: {},
  ...extra,
});

const graph: Graph = {
  nodes: [
    node("region:aws-us-gov:us-gov-west-1", "us-gov-west-1", { type: "container:region" }),
    node("arn:web-01", "egis-web-01", { attrs: { resourceId: "i-fixture-web-01" }, tags: { Role: "web" } }),
    node("arn:web-02", "egis-web-02", { tags: { "EGIS.Subsystem": "Maritime" } }),
    node("arn:portal", "egis-portal-01", { tags: { Role: "egis-web adaptor host" } }),
    node("arn:exact", "egis-web", {}),
  ],
  edges: [],
};

const ids = (query: string): string[] => searchNodes(graph, query).map((match) => match.node.id);

describe("searchNodes", () => {
  test("ranks exact ID, then exact name, then prefix, then tag value", () => {
    expect(ids("egis-web")).toEqual(["arn:exact", "arn:web-01", "arn:web-02", "arn:portal"]);
    expect(searchNodes(graph, "egis-web").map((match) => match.reason)).toEqual(["name", "prefix", "prefix", "tag"]);
    expect(ids("i-fixture-web-01")).toEqual(["arn:web-01"]);
    expect(ids("ARN:PORTAL")).toEqual(["arn:portal"]);
  });

  test("matches a specific tag with key=value", () => {
    expect(ids("egis.subsystem=maritime")).toEqual(["arn:web-02"]);
    expect(ids("Role=web")).toEqual(["arn:web-01"]);
    expect(ids("Role=nothing")).toEqual([]);
  });

  test("breaks ties by node ID and ignores region and AZ containers", () => {
    expect(ids("egis")).toEqual(["arn:exact", "arn:portal", "arn:web-01", "arn:web-02"]);
    expect(ids("us-gov-west-1")).toEqual([]);
  });

  test("returns nothing for blank or unmatched queries and honors the limit", () => {
    expect(ids("   ")).toEqual([]);
    expect(ids("no-such-resource")).toEqual([]);
    expect(searchNodes(graph, "egis", 2)).toHaveLength(2);
  });

  test("falls back to name and ID substrings after every other tier", () => {
    expect(ids("web-02")).toEqual(["arn:web-02"]);
    expect(searchNodes(graph, "web-02")[0]?.reason).toBe("contains");
    expect(ids("portal-01")).toEqual(["arn:portal"]);
  });
});
