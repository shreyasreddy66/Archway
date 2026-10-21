import { describe, expect, test } from "@jest/globals";

import type { Graph } from "../schema/scan.js";
import { bucketArn, ec2Arn, elbArn, node, rdsArn, shuffledGraph } from "../test/graphFixture.js";
import { rulesWith } from "../test/rulesFixture.js";
import { resolveConnectsTo } from "./resolveConnectsTo.js";

const rules = rulesWith();
const web = ec2Arn("instance/i-fixture-web-01");
const portal = ec2Arn("instance/i-fixture-portal-01");
const server = ec2Arn("instance/i-fixture-server-01");
const db = rdsArn("egis-pg-rds");
const bucket = bucketArn("egis-content");
const alb = elbArn("loadbalancer/app/egis-alb/fixtureegisalb");

const graphOf = (nodes: Graph["nodes"]): Graph => ({ nodes, edges: [] });
const caller = (connectsTo: string, id = web) =>
  node({ id, type: "ec2:instance", tags: { Name: "egis-web-01", "Fixture.ConnectsTo": connectsTo } });

const baseNodes = [
  node({ id: portal, type: "ec2:instance", tags: { Name: "egis-portal-01" } }),
  node({ id: server, type: "ec2:instance", tags: { Name: "egis-server-01" } }),
  node({ id: db, type: "rds:db-instance", name: "egis-pg-rds" }),
  node({ id: bucket, type: "s3:bucket", name: "egis-content" }),
  node({ id: alb, type: "elb:load-balancer", name: "egis-alb" }),
];

const resolve = (connectsTo: string, extra: Graph["nodes"] = []) =>
  resolveConnectsTo(graphOf([caller(connectsTo), ...baseNodes, ...extra]), rules);

describe("resolveConnectsTo", () => {
  test("resolves each tier: ARN, resource ID, Name tag, RDS identifier, bucket name, display name", () => {
    const { edges, resolutions } = resolve(`${portal}:i-fixture-server-01:egis-portal-01:egis-pg-rds:egis-content:egis-alb`);
    expect(edges.map((entry) => entry.target)).toEqual([alb, db, bucket, portal, server].sort());
    expect(edges.every((entry) => entry.kind === "connects-to" && entry.origin === "declared" && entry.source === web)).toBe(true);
    expect(resolutions.map((entry) => entry.status)).toEqual(Array(6).fill("resolved"));
  });

  test("typed references never cross types", () => {
    const named = node({ id: ec2Arn("instance/i-fixture-x"), type: "ec2:instance", tags: { Name: "egis-pg-rds" } });
    const { resolutions } = resolve("rds:egis-pg-rds:ec2:egis-content", [named]);
    expect(resolutions).toEqual([
      expect.objectContaining({ reference: "rds:egis-pg-rds", status: "resolved", targetIds: [db] }),
      expect.objectContaining({ reference: "ec2:egis-content", status: "unresolved", targetIds: [] }),
    ]);
  });

  test("flags a bare reference that matches two types and draws no edge (D4)", () => {
    const named = node({ id: ec2Arn("instance/i-fixture-x"), type: "ec2:instance", tags: { Name: "egis-pg-rds" } });
    const { edges, resolutions } = resolve("egis-pg-rds", [named]);
    expect(edges).toEqual([]);
    expect(resolutions[0]).toMatchObject({ status: "ambiguous", matchedTypes: ["ec2:instance", "rds:db-instance"] });
  });

  test("a Name shared by several nodes of one type fans out to each (ASG members)", () => {
    const members = ["a", "b"].map((suffix) =>
      node({ id: ec2Arn(`instance/i-fixture-app-${suffix}`), type: "ec2:instance", tags: { Name: "egis-app" }, groupId: "asg" }),
    );
    const group = node({ id: "asg", type: "autoscaling:group", name: "egis-app" });
    const { edges, resolutions } = resolve("egis-app", [...members, group]);
    expect(edges.map((entry) => entry.target)).toEqual(members.map((member) => member.id));
    expect(resolutions[0]?.status).toBe("resolved");
  });

  test("ignores self-references, de-duplicates edges, and keeps unresolved and malformed references", () => {
    const { edges, resolutions } = resolve("egis-web-01:egis-portal-01:i-fixture-portal-01:typo-host:elb");
    expect(edges).toEqual([{ source: web, target: portal, kind: "connects-to", origin: "declared" }]);
    expect(resolutions.map((entry) => [entry.reference, entry.status])).toEqual([
      ["egis-portal-01", "resolved"],
      ["i-fixture-portal-01", "resolved"],
      ["typo-host", "unresolved"],
      ["elb", "malformed"],
    ]);
  });

  test("resources with unknown tags produce no references; containers are never targets", () => {
    const unknown = { ...caller("egis-portal-01"), tagReadState: "unknown" as const };
    const container = node({ id: "region:aws-us-gov:us-gov-west-1", type: "container:region", name: "egis-portal-01" });
    expect(resolveConnectsTo(graphOf([unknown, ...baseNodes]), rules).edges).toEqual([]);
    const other = resolveConnectsTo(graphOf([caller("region:aws-us-gov:us-gov-west-1"), container]), rules);
    expect(other.resolutions[0]?.status).toBe("unresolved");
  });

  test("uses the configured prefix only", () => {
    const tagged = node({ id: web, type: "ec2:instance", tags: { "Other.ConnectsTo": "egis-portal-01" } });
    expect(resolveConnectsTo(graphOf([tagged, ...baseNodes]), rules).resolutions).toEqual([]);
    expect(resolveConnectsTo(graphOf([tagged, ...baseNodes]), rulesWith("Other")).edges).toHaveLength(1);
  });

  test("is deterministic under shuffled nodes and tags", () => {
    const graph = graphOf([
      caller("egis-server-01:egis-portal-01"),
      node({ id: server, type: "ec2:instance", tags: { Name: "egis-server-01", "Fixture.ConnectsTo": "egis-pg-rds:egis-content" } }),
      ...baseNodes.filter((entry) => entry.id !== server),
    ]);
    expect(resolveConnectsTo(shuffledGraph(graph), rules)).toEqual(resolveConnectsTo(graph, rules));
  });
});
