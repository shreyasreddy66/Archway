import { describe, expect, test } from "@jest/globals";

import type { RulesConfig } from "../schema/rulesConfig.js";
import type { Graph } from "../schema/scan.js";
import { ec2Arn, node, rdsArn, shuffledGraph } from "../test/graphFixture.js";
import { rulesWith } from "../test/rulesFixture.js";
import { inventoryCsv, inventoryHeader, inventoryRows, tagsText } from "./inventory.js";

const rules: RulesConfig = { ...rulesWith(), defaults: { required: ["{prefix}.Subsystem", "Owner"] } };
const region = "region:aws-us-gov:us-gov-west-1";
const vpc = ec2Arn("vpc/vpc-a");
const az = "az:aws-us-gov:us-gov-west-1a:vpc-a";
const subnetA = ec2Arn("subnet/subnet-a");
const subnetB = ec2Arn("subnet/subnet-b");
const web = ec2Arn("instance/i-web");
const db = rdsArn("db");
const unknown = ec2Arn("instance/i-unknown");

const graph: Graph = {
  nodes: [
    node({ id: region, type: "container:region" }),
    node({ id: vpc, type: "ec2:vpc", parentId: region, attrs: { resourceId: "vpc-a" } }),
    node({ id: az, type: "container:availability-zone", parentId: vpc }),
    node({ id: subnetA, type: "ec2:subnet", parentId: az, attrs: { resourceId: "subnet-a" } }),
    node({ id: subnetB, type: "ec2:subnet", parentId: az, attrs: { resourceId: "subnet-b" } }),
    node({
      id: web,
      type: "ec2:instance",
      name: "web",
      az: "us-gov-west-1a",
      parentId: subnetA,
      tags: { Owner: "gis", "Fixture.Subsystem": "Maritime", Note: "a;b=c" },
    }),
    node({ id: db, type: "rds:db-instance", name: "db", parentId: vpc, attachments: [subnetB, subnetA], tags: { Owner: "gis" } }),
    node({ id: unknown, type: "ec2:instance", name: "unknown", parentId: subnetA, tagReadState: "unknown" }),
  ],
  edges: [],
};

describe("inventory", () => {
  test("one row per claimable resource with the spec's columns", () => {
    expect(inventoryHeader).toEqual(["type", "id", "name", "region", "az", "vpc", "subnet", "tags", "compliance"]);
    expect(inventoryRows(graph, rules)).toEqual([
      ["ec2:instance", unknown, "unknown", "us-gov-west-1", "", "vpc-a", "subnet-a", "unknown", "unknown"],
      ["ec2:instance", web, "web", "us-gov-west-1", "us-gov-west-1a", "vpc-a", "subnet-a", "Fixture.Subsystem=Maritime; Note=a\\;b\\=c; Owner=gis", "compliant"],
      ["rds:db-instance", db, "db", "us-gov-west-1", "", "vpc-a", "subnet-a subnet-b", "Owner=gis", "missing Fixture.Subsystem"],
    ]);
  });

  test("tags text sorts keys and escapes separators (E9)", () => {
    expect(tagsText(node({ id: "x", type: "ec2:instance", tags: { b: "2", a: "x=y" } }))).toBe("a=x\\=y; b=2");
  });

  test("the CSV is stamped and safe, and stable under shuffled input", () => {
    const marked = { ...rules, markings: { enabled: true, text: "UNCLASSIFIED", color: "#007a33" } };
    const csv = inventoryCsv(graph, marked, []);
    expect(csv.split("\r\n")[0]).toBe("UNCLASSIFIED");
    expect(csv.split("\r\n")[1]).toBe(inventoryHeader.join(","));
    expect(inventoryCsv(shuffledGraph(graph), marked, [])).toBe(csv);
  });
});
