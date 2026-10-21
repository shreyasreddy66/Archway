import { describe, expect, test } from "@jest/globals";

import type { RulesConfig } from "../schema/rulesConfig.js";
import type { Graph } from "../schema/scan.js";
import { bucketArn, ec2Arn, node, rdsArn, shuffledGraph } from "../test/graphFixture.js";
import { rulesWith } from "../test/rulesFixture.js";
import { evaluateCompliance, isClaimable, requiredKeysFor, violationText } from "./evaluateCompliance.js";
import { matchesTypeGlob } from "./typeGlob.js";

const rules = (prefix = "Fixture"): RulesConfig => ({
  ...rulesWith(prefix),
  defaults: { required: ["{prefix}.Subsystem", "Owner"] },
  rules: [
    { types: ["ec2:*", "rds:*"], required: ["CostCenter"] },
    { types: ["lambda:function"], required: ["CostCenter", "Runtime"] },
    { key: "Environment", allowed: ["dev", "test", "prod"] },
    { key: "{prefix}.Tier", allowed: ["web", "data"] },
  ],
  exempt: { types: ["ec2:route-table", "s3:*"] },
});

const web = ec2Arn("instance/i-web");
const db = rdsArn("db");
const bad = ec2Arn("instance/i-bad");
const unknown = ec2Arn("instance/i-unknown");
const bucket = bucketArn("logs");
const table = ec2Arn("route-table/rtb-a");
const fn = "arn:aws-us-gov:lambda:us-gov-west-1:111122223333:function:fn";

const graph: Graph = {
  nodes: [
    node({
      id: web,
      type: "ec2:instance",
      tags: { "Fixture.Subsystem": "Maritime", Owner: "gis", CostCenter: "42", Environment: "prod", "Fixture.ConnectsTo": "typo-host" },
    }),
    node({ id: db, type: "rds:db-instance", tags: { "Fixture.Subsystem": "Maritime", Owner: "gis" } }),
    node({ id: bad, type: "ec2:instance", tags: { Owner: "gis", CostCenter: "1", Environment: "Prod", "Fixture.Tier": "app" } }),
    node({ id: unknown, type: "ec2:instance", tagReadState: "unknown" }),
    node({ id: bucket, type: "s3:bucket" }),
    node({ id: table, type: "ec2:route-table" }),
    node({ id: fn, type: "lambda:function", tags: { "Fixture.Subsystem": "Maritime", Owner: "gis", CostCenter: "1" } }),
    node({ id: "region:aws-us-gov:us-gov-west-1", type: "container:region" }),
    node({ id: "external:declared:x", type: "external:declared" }),
    node({ id: ec2Arn("vpc/vpc-a"), type: "ec2:vpc" }),
  ],
  edges: [],
};

const byId = (results: ReturnType<typeof evaluateCompliance>) => new Map(results.map((result) => [result.nodeId, result]));

describe("type globs", () => {
  test("match exact types and wildcards only", () => {
    expect(matchesTypeGlob("ec2:*", "ec2:instance")).toBe(true);
    expect(matchesTypeGlob("ec2:*", "ecs:service")).toBe(false);
    expect(matchesTypeGlob("*", "rds:db-instance")).toBe(true);
    expect(matchesTypeGlob("lambda:function", "lambda:function")).toBe(true);
    expect(matchesTypeGlob("lambda:function", "lambda:functions")).toBe(false);
    expect(matchesTypeGlob("ec2.instance", "ec2:instance")).toBe(false);
  });
});

describe("evaluateCompliance", () => {
  test("combines defaults and matching type rules, with {prefix} expanded", () => {
    expect(requiredKeysFor("ec2:instance", rules())).toEqual(["CostCenter", "Fixture.Subsystem", "Owner"]);
    expect(requiredKeysFor("lambda:function", rules("Acme"))).toEqual(["Acme.Subsystem", "CostCenter", "Owner", "Runtime"]);
    expect(requiredKeysFor("dynamodb:table", rules())).toEqual(["Fixture.Subsystem", "Owner"]);
  });

  test("reports missing keys and values outside their allowed list, case-sensitively", () => {
    const results = byId(evaluateCompliance(graph, rules()));
    expect(results.get(web)).toMatchObject({ state: "compliant", violations: [] });
    expect(results.get(db)?.violations).toEqual([{ kind: "missing", key: "CostCenter" }]);
    expect(results.get(bad)).toMatchObject({ state: "non-compliant" });
    expect(results.get(bad)?.violations.map(violationText)).toEqual([
      "missing Fixture.Subsystem",
      "Environment=Prod not in [dev, test, prod]",
      "Fixture.Tier=app not in [web, data]",
    ]);
    expect(results.get(fn)?.violations).toEqual([{ kind: "missing", key: "Runtime" }]);
  });

  test("unreadable tags are unknown, never violations (E3)", () => {
    expect(byId(evaluateCompliance(graph, rules())).get(unknown)).toEqual({ nodeId: unknown, state: "unknown", violations: [], review: [] });
  });

  test("skips exempt globs, context infrastructure, containers, and stubs", () => {
    expect(evaluateCompliance(graph, rules()).map((result) => result.nodeId)).toEqual([web, bad, unknown, fn, db].sort());
    expect(isClaimable({ type: "s3:bucket" }, rules())).toBe(false);
    expect(isClaimable({ type: "ec2:vpc" }, rules())).toBe(false);
    expect(isClaimable({ type: "ec2:instance" }, rules())).toBe(true);
  });

  test("lists unresolved ConnectsTo references for review without making the resource non-compliant", () => {
    expect(byId(evaluateCompliance(graph, rules())).get(web)).toMatchObject({ state: "compliant", review: ["typo-host"] });
  });

  test("a second prefix re-evaluates the same graph differently", () => {
    const acme = byId(evaluateCompliance(graph, rules("Acme")));
    expect(acme.get(web)?.violations).toEqual([{ kind: "missing", key: "Acme.Subsystem" }]);
    expect(acme.get(web)?.review).toEqual([]);
    expect(acme.get(bad)?.violations.map(violationText)).toEqual(["missing Acme.Subsystem", "Environment=Prod not in [dev, test, prod]"]);
  });

  test("is deterministic under shuffled input", () => {
    expect(evaluateCompliance(shuffledGraph(graph), rules())).toEqual(evaluateCompliance(graph, rules()));
  });
});
