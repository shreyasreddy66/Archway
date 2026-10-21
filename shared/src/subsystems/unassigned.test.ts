import { describe, expect, test } from "@jest/globals";

import type { RulesConfig } from "../schema/rulesConfig.js";
import type { Graph } from "../schema/scan.js";
import { bucketArn, ec2Arn, edge, elbArn, node, rdsArn, shuffledGraph } from "../test/graphFixture.js";
import { rulesWith } from "../test/rulesFixture.js";
import { unassigned, unassignedIds } from "./unassigned.js";

const rules = (prefix = "Fixture"): RulesConfig => ({ ...rulesWith(prefix), exempt: { types: ["s3:*"] } });
const keys = (prefix = "Fixture") => ({ subsystem: `${prefix}.Subsystem` });

const alb = elbArn("loadbalancer/app/alb/x");
const tg = elbArn("targetgroup/tg/x");
const web = ec2Arn("instance/i-web");
const app = ec2Arn("instance/i-app");
const db = rdsArn("db");
const lonely = ec2Arn("instance/i-lonely");
const caller = ec2Arn("instance/i-caller");
const unknown = ec2Arn("instance/i-unknown");
const reachedUnknown = ec2Arn("instance/i-reached-unknown");
const logs = bucketArn("logs");
const vpc = ec2Arn("vpc/vpc-a");
const homedDb = rdsArn("homed-db");

const graph: Graph = {
  nodes: [
    node({ id: alb, type: "elb:load-balancer", tags: { "Fixture.Subsystem": "Maritime", "Acme.Subsystem": "Ops" } }),
    node({ id: tg, type: "elb:target-group" }),
    node({ id: web, type: "ec2:instance" }),
    node({ id: app, type: "ec2:instance", tags: { "Fixture.Subsystem": "Maritime" } }),
    node({ id: db, type: "rds:db-instance" }),
    node({ id: lonely, type: "ec2:instance" }),
    node({ id: caller, type: "ec2:instance" }),
    node({ id: unknown, type: "ec2:instance", tagReadState: "unknown" }),
    node({ id: reachedUnknown, type: "ec2:instance", tagReadState: "unknown" }),
    node({ id: logs, type: "s3:bucket" }),
    node({ id: vpc, type: "ec2:vpc" }),
    node({ id: homedDb, type: "rds:db-instance", tags: { "Fixture.Subsystem": "Shared" } }),
    node({ id: "region:aws-us-gov:us-gov-west-1", type: "container:region" }),
    node({ id: "external:declared:typo", type: "external:declared" }),
  ],
  edges: [
    edge(alb, tg, "lb-target"),
    edge(tg, web, "lb-target"),
    edge(app, db, "connects-to", "declared"),
    edge(app, reachedUnknown, "connects-to", "declared"),
    edge(caller, homedDb, "connects-to", "declared"),
    edge(app, logs, "connects-to", "declared"),
    edge(lonely, vpc, "route"),
    edge(app, "external:declared:typo", "connects-to", "declared"),
  ],
};

describe("unassigned", () => {
  test("splits resources without a home into Orphaned, Untagged, and unreadable", () => {
    expect(unassigned(graph, keys(), rules())).toEqual({
      orphaned: [caller, lonely].sort(),
      untagged: [db, tg, web].sort(),
      unreadable: [reachedUnknown, unknown].sort(),
    });
  });

  test("follows discovered and declared dependencies, through resources without a home", () => {
    const result = unassigned(graph, keys(), rules());
    expect(result.untagged).toContain(web);
    expect(result.untagged).toContain(db);
  });

  test("excludes exempt types, context infrastructure, containers, and stubs", () => {
    const all = Object.values(unassigned(graph, keys(), rules())).flat();
    for (const id of [logs, vpc, "region:aws-us-gov:us-gov-west-1", "external:declared:typo"]) {
      expect(all).not.toContain(id);
    }
  });

  test("a resource that only calls a homed resource is still Orphaned", () => {
    expect(unassigned(graph, keys(), rules()).orphaned).toContain(caller);
  });

  test("a second prefix changes the result", () => {
    expect(unassigned(graph, keys("Acme"), rules("Acme"))).toEqual({
      orphaned: [app, caller, db, homedDb, lonely].sort(),
      untagged: [tg, web].sort(),
      unreadable: [reachedUnknown, unknown].sort(),
    });
  });

  test("filters by category", () => {
    const result = unassigned(graph, keys(), rules());
    expect(unassignedIds(result, "orphaned")).toEqual([caller, lonely].sort());
    expect(unassignedIds(result, "both")).toEqual([caller, db, lonely, tg, web].sort());
  });

  test("is deterministic under shuffled input", () => {
    expect(unassigned(shuffledGraph(graph), keys(), rules())).toEqual(unassigned(graph, keys(), rules()));
  });
});
