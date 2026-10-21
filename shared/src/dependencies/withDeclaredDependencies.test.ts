import { describe, expect, test } from "@jest/globals";

import { graphSchema, type Graph } from "../schema/scan.js";
import { ec2Arn, edge, node, shuffledGraph } from "../test/graphFixture.js";
import { rulesWith } from "../test/rulesFixture.js";
import {
  declaredStubId,
  externalContainerId,
  withDeclaredDependencies,
} from "./withDeclaredDependencies.js";

const rules = rulesWith();
const region = node({ id: "region:aws-us-gov:us-gov-west-1", type: "container:region", name: "us-gov-west-1" });
const web = ec2Arn("instance/i-fixture-web-01");
const web2 = ec2Arn("instance/i-fixture-web-02");
const portal = ec2Arn("instance/i-fixture-portal-01");

const graph: Graph = {
  nodes: [
    region,
    node({ id: web, type: "ec2:instance", parentId: region.id, tags: { Name: "web-01", "Fixture.ConnectsTo": "portal-01:license-server" } }),
    node({ id: web2, type: "ec2:instance", parentId: region.id, tags: { Name: "web-02", "Fixture.ConnectsTo": "license-server:ldap.example" } }),
    node({ id: portal, type: "ec2:instance", parentId: region.id, tags: { Name: "portal-01" } }),
  ],
  edges: [edge(web, portal, "route")],
};

describe("withDeclaredDependencies", () => {
  test("adds declared edges and one shared stub per unresolved reference outside the account", () => {
    const result = withDeclaredDependencies(graph, rules);
    const added = result.graph.nodes.slice(graph.nodes.length);
    expect(added.map((entry) => [entry.id, entry.type, entry.parentId])).toEqual([
      [externalContainerId, "container:external", undefined],
      [declaredStubId("ldap.example"), "external:declared", externalContainerId],
      [declaredStubId("license-server"), "external:declared", externalContainerId],
    ]);
    expect(result.graph.edges.slice(1)).toEqual([
      { source: web, target: portal, kind: "connects-to", origin: "declared" },
      { source: web, target: declaredStubId("license-server"), kind: "connects-to", origin: "declared" },
      { source: web2, target: declaredStubId("ldap.example"), kind: "connects-to", origin: "declared" },
      { source: web2, target: declaredStubId("license-server"), kind: "connects-to", origin: "declared" },
    ]);
    expect(result.graph.edges[0]).toEqual(graph.edges[0]);
    expect(result.resolutions.filter((entry) => entry.status === "unresolved")).toHaveLength(3);
  });

  test("keeps the graph valid and leaves the input untouched", () => {
    const before = JSON.stringify(graph);
    const result = withDeclaredDependencies(graph, rules);
    expect(graphSchema.parse(result.graph)).toEqual(result.graph);
    expect(JSON.stringify(graph)).toBe(before);
  });

  test("adds no container when everything resolves", () => {
    const resolved: Graph = { nodes: graph.nodes.slice(0, 1).concat(graph.nodes.slice(3)), edges: [] };
    expect(withDeclaredDependencies(resolved, rules).graph).toEqual(resolved);
  });

  test("is deterministic under shuffled input", () => {
    const ordered = withDeclaredDependencies(graph, rules);
    const shuffled = withDeclaredDependencies(shuffledGraph(graph), rules);
    const byId = (left: { id: string }, right: { id: string }) => (left.id < right.id ? -1 : 1);
    expect([...shuffled.graph.nodes].sort(byId)).toEqual([...ordered.graph.nodes].sort(byId));
    expect(shuffled.graph.edges.slice(1)).toEqual(ordered.graph.edges.slice(1));
    expect(shuffled.resolutions).toEqual(ordered.resolutions);
  });
});
