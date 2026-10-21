import { describe, expect, test } from "@jest/globals";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { evaluateCompliance, violationText } from "../compliance/evaluateCompliance.js";
import { withDeclaredDependencies } from "../dependencies/withDeclaredDependencies.js";
import { deriveTagKeys, parseRulesConfigYaml, type RulesConfig } from "../schema/rulesConfig.js";
import { scanSchema, type Graph } from "../schema/scan.js";
import { shuffledGraph } from "../test/graphFixture.js";
import { unassigned } from "./unassigned.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (path: string): Promise<string> => readFile(resolve(repositoryRoot, path), "utf8");
const golden = async (path: string, content: string): Promise<string> => {
  if (process.env.WRITE_GOLDEN === "1") {
    await writeFile(resolve(repositoryRoot, path), content);
  }
  return read(path);
};
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const R = "us-gov-west-1";
const A = "111122223333";
const ec2 = (resource: string): string => `arn:aws-us-gov:ec2:${R}:${A}:${resource}`;
const ids = {
  alb: `arn:aws-us-gov:elasticloadbalancing:${R}:${A}:loadbalancer/app/ua-alb/fixtureua`,
  tg: `arn:aws-us-gov:elasticloadbalancing:${R}:${A}:targetgroup/ua-tg/fixtureua`,
  app: ec2("instance/i-fixture-ua-app-01"),
  web: ec2("instance/i-fixture-ua-web-01"),
  db: `arn:aws-us-gov:rds:${R}:${A}:db:ua-db-01`,
  orphan: ec2("instance/i-fixture-ua-orphan-01"),
  bucket: "arn:aws-us-gov:s3:::ua-orphan-bucket",
  unknown1: ec2("instance/i-fixture-ua-unknown-01"),
  unknown2: ec2("instance/i-fixture-ua-unknown-02"),
};
const sorted = (...values: string[]): string[] => [...values].sort();

/** The rules-dependent results the Unassigned view and compliance overlay draw from. */
const evaluate = (graph: Graph, rules: RulesConfig) => {
  const declared = withDeclaredDependencies(graph, rules).graph;
  return {
    unassigned: unassigned(declared, deriveTagKeys(rules), rules),
    compliance: evaluateCompliance(declared, rules).map((result) => ({
      nodeId: result.nodeId,
      state: result.state,
      violations: result.violations.map(violationText),
      review: result.review,
    })),
  };
};

describe("Unassigned and compliance on the dedicated fixture scan (EGIS rules)", () => {
  const load = async () => {
    const scan = scanSchema.parse(JSON.parse(await read("fixtures/scans/unassigned-scan.json")));
    const rules = parseRulesConfigYaml(await read("fixtures/config/tag-rules.egis.yaml"));
    return { scan, rules, result: evaluate(scan.graph, rules) };
  };

  test("finds the exact Orphaned, Untagged, and unreadable sets", async () => {
    const { result } = await load();
    expect(result.unassigned).toEqual({
      orphaned: sorted(ids.orphan, ids.bucket),
      untagged: sorted(ids.tg, ids.web, ids.db),
      unreadable: sorted(ids.unknown1, ids.unknown2),
    });
  });

  test("evaluates compliance exactly, excluding context and exempt types", async () => {
    const { result } = await load();
    const byId = new Map(result.compliance.map((entry) => [entry.nodeId, entry]));
    expect([...byId.keys()]).toEqual(sorted(...Object.values(ids)));
    expect(byId.get(ids.alb)).toMatchObject({ state: "compliant", violations: [], review: [] });
    expect(byId.get(ids.app)).toMatchObject({ state: "compliant", review: ["ua-license-server"] });
    expect(byId.get(ids.orphan)?.violations).toEqual([
      "missing CostCenter",
      "missing EGIS.Subsystem",
      "Environment=Prod not in [dev, test, prod]",
    ]);
    expect(byId.get(ids.db)?.violations).toEqual(["missing CostCenter", "missing EGIS.Subsystem"]);
    expect(byId.get(ids.unknown1)).toMatchObject({ state: "unknown", violations: [] });
  });

  test("matches the Unassigned and compliance goldens byte for byte", async () => {
    const { result } = await load();
    expect(json(result.unassigned)).toBe(await golden("fixtures/golden/unassigned.egis.json", json(result.unassigned)));
    expect(json(result.compliance)).toBe(await golden("fixtures/golden/compliance.egis.json", json(result.compliance)));
  });

  test("is identical for shuffled input", async () => {
    const { scan, rules, result } = await load();
    expect(evaluate(shuffledGraph(scan.graph), rules)).toEqual(result);
  });
});

describe("the same scan re-evaluated under a second rules file with another prefix (Acme)", () => {
  const load = async () => {
    const scan = scanSchema.parse(JSON.parse(await read("fixtures/scans/unassigned-scan.json")));
    const egis = parseRulesConfigYaml(await read("fixtures/config/tag-rules.egis.yaml"));
    const acme = parseRulesConfigYaml(await read("fixtures/config/tag-rules.acme.yaml"));
    return { scan, egis: evaluate(scan.graph, egis), acme: evaluate(scan.graph, acme) };
  };
  const acl = ec2("network-acl/acl-fixture-ua");

  test("finds the exact Acme sets: different homes, the ACL no longer exempt, the bucket now exempt", async () => {
    const { acme } = await load();
    expect(acme.unassigned).toEqual({
      orphaned: sorted(ids.app, ids.db, acl),
      untagged: [ids.tg],
      unreadable: sorted(ids.unknown1, ids.unknown2),
    });
  });

  test("evaluates Acme compliance from Acme keys only", async () => {
    const { acme } = await load();
    const byId = new Map(acme.compliance.map((entry) => [entry.nodeId, entry]));
    expect(byId.has(ids.bucket)).toBe(false);
    expect(byId.get(ids.alb)?.violations).toEqual(["missing CostCenter"]);
    expect(byId.get(ids.web)?.violations).toEqual(["missing Acme.Owner"]);
    expect(byId.get(ids.app)?.review).toEqual([]);
    expect(byId.get(ids.orphan)?.violations).toEqual(["missing Acme.Owner", "Environment=Prod not in [prod, test]"]);
  });

  test("differs from the EGIS results, and matches the Acme goldens byte for byte", async () => {
    const { egis, acme } = await load();
    expect(acme.unassigned).not.toEqual(egis.unassigned);
    expect(json(acme.unassigned)).toBe(await golden("fixtures/golden/unassigned.acme.json", json(acme.unassigned)));
    expect(json(acme.compliance)).toBe(await golden("fixtures/golden/compliance.acme.json", json(acme.compliance)));
  });
});
