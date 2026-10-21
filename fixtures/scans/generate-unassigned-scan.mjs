// Generates fixtures/scans/unassigned-scan.json: a hand-designed graph with
// one resource of every Unassigned and compliance kind (Milestone 4 Task 5.0).
// Edit this script, then run `node fixtures/scans/generate-unassigned-scan.mjs`
// and review the golden diffs. EGIS.* tags are read by the example rules;
// Acme.* tags by fixtures/config/tag-rules.acme.yaml (Task 5.1).
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const A = "111122223333";
const R = "us-gov-west-1";
const ec2 = (resource) => `arn:aws-us-gov:ec2:${R}:${A}:${resource}`;
const elb = (resource) => `arn:aws-us-gov:elasticloadbalancing:${R}:${A}:${resource}`;
const region = `region:aws-us-gov:${R}`;
const vpc = ec2("vpc/vpc-fixture-ua");
const az = `az:aws-us-gov:${R}a:vpc-fixture-ua`;
const subnet = ec2("subnet/subnet-fixture-ua");
const band = `band:aws-us-gov:${R}`;

const node = (id, type, name, parentId, tags, extra = {}) => ({
  id,
  type,
  name,
  region: R,
  ...(parentId === undefined ? {} : { parentId }),
  attachments: [],
  tags: tags ?? {},
  tagReadState: tags === null ? "unknown" : "known",
  attrs: {},
  ...extra,
});

const egis = (subsystem, more = {}) => ({
  ...(subsystem === undefined ? {} : { "EGIS.Subsystem": subsystem }),
  Owner: "gis-team",
  Environment: "prod",
  ...more,
});

const nodes = [
  node(region, "container:region", R, undefined, {}),
  node(vpc, "ec2:vpc", "ua-vpc", region, { Name: "ua-vpc" }, { attrs: { resourceId: "vpc-fixture-ua" } }),
  node(az, "container:availability-zone", `${R}a`, vpc, {}),
  node(subnet, "ec2:subnet", "ua-subnet", az, { Name: "ua-subnet" }, { attrs: { resourceId: "subnet-fixture-ua", vpcId: "vpc-fixture-ua" } }),
  node(band, "container:regional-services", "Regional services", region, {}),
  // Context and exempt: never Unassigned, never evaluated.
  node(ec2("route-table/rtb-fixture-ua"), "ec2:route-table", "ua-rtb", vpc, {}, { attrs: { resourceId: "rtb-fixture-ua", vpcId: "vpc-fixture-ua", main: true } }),
  node(ec2("network-acl/acl-fixture-ua"), "ec2:network-acl", "ua-acl", vpc, {}),
  // Homed and compliant under EGIS; Acme sub-system Platform.
  node(elb("loadbalancer/app/ua-alb/fixtureua"), "elb:load-balancer", "ua-alb", vpc, egis("Ops", { "Acme.Subsystem": "Platform", "Acme.Owner": "platform" })),
  node(
    ec2("instance/i-fixture-ua-app-01"),
    "ec2:instance",
    "ua-app-01",
    subnet,
    egis("Maritime", { CostCenter: "1001", Name: "ua-app-01", "EGIS.ConnectsTo": "ua-db-01:i-fixture-ua-unknown-02:ua-license-server" }),
  ),
  // Untagged through a load balancer (discovered): target group, then web host.
  node(elb("targetgroup/ua-tg/fixtureua"), "elb:target-group", "ua-tg", vpc, {}),
  node(ec2("instance/i-fixture-ua-web-01"), "ec2:instance", "ua-web-01", subnet, { Name: "ua-web-01", Owner: "gis-team", "Acme.Subsystem": "Platform" }),
  // Untagged through a declared dependency.
  node(`arn:aws-us-gov:rds:${R}:${A}:db:ua-db-01`, "rds:db-instance", "ua-db-01", vpc, { Owner: "gis-team", Environment: "test" }),
  // Orphaned, and non-compliant: no sub-system, no cost center, Environment outside its list.
  node(ec2("instance/i-fixture-ua-orphan-01"), "ec2:instance", "ua-orphan-01", subnet, { Name: "ua-orphan-01", Owner: "nobody", Environment: "Prod", "Acme.Subsystem": "Legacy" }),
  // Orphaned in the regional band: an untagged bucket.
  node("arn:aws-us-gov:s3:::ua-orphan-bucket", "s3:bucket", "ua-orphan-bucket", band, {}),
  // Tags unreadable: one reached by a declared reference, one not.
  node(ec2("instance/i-fixture-ua-unknown-01"), "ec2:instance", "i-fixture-ua-unknown-01", subnet, null),
  node(ec2("instance/i-fixture-ua-unknown-02"), "ec2:instance", "i-fixture-ua-unknown-02", subnet, null),
];

const edges = [
  { source: subnet, target: ec2("route-table/rtb-fixture-ua"), kind: "route", origin: "discovered", label: "192.0.2.0/24" },
  { source: elb("loadbalancer/app/ua-alb/fixtureua"), target: elb("targetgroup/ua-tg/fixtureua"), kind: "lb-target", origin: "discovered", label: "HTTPS:443" },
  { source: elb("targetgroup/ua-tg/fixtureua"), target: ec2("instance/i-fixture-ua-web-01"), kind: "lb-target", origin: "discovered", label: "443" },
];

const scan = {
  schemaVersion: 1,
  scanId: "00000000-0000-4000-8000-0000000000a4",
  scannedAt: "2026-10-21T12:00:00.000Z",
  appVersion: "0.1.0",
  identity: { accountId: A, alias: "fixture-account", principalArn: `arn:aws-us-gov:sts::${A}:assumed-role/ExampleRole/example-session`, partition: "aws-us-gov" },
  regions: [R],
  graph: { nodes, edges },
  warnings: [{ service: "lambda", region: R, code: "access-denied", message: "ListFunctions was denied" }],
};

writeFileSync(join(here, "unassigned-scan.json"), `${JSON.stringify(scan, null, 2)}\n`);
