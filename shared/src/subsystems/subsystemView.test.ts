import { describe, expect, test } from "@jest/globals";

import type { Graph } from "../schema/scan.js";
import { bucketArn, ec2Arn, edge, elbArn, node, rdsArn, shuffledGraph } from "../test/graphFixture.js";
import { subsystemView, withContext, type ViewEntry } from "./subsystemView.js";

const keys = { subsystem: "Fixture.Subsystem" };
const tags = (value: string | undefined): Record<string, string> =>
  value === undefined ? {} : { "Fixture.Subsystem": value };

const web = ec2Arn("instance/i-web");
const app = ec2Arn("instance/i-app");
const store = ec2Arn("instance/i-store");
const shared = rdsArn("shared-db");
const beyond = ec2Arn("instance/i-beyond");
const unknown = ec2Arn("instance/i-unknown");
const unrelated = ec2Arn("instance/i-unrelated");
const stub = "external:declared:license-server";
const tg = elbArn("targetgroup/web-tg/x");

/** web → app (untagged) → store; app → shared (Imagery) → beyond; app → unknown-tag host; web → stub. */
const graph: Graph = {
  nodes: [
    node({ id: web, type: "ec2:instance", tags: tags("Maritime") }),
    node({ id: app, type: "ec2:instance", tags: tags(undefined) }),
    node({ id: store, type: "ec2:instance", tags: tags("Maritime") }),
    node({ id: shared, type: "rds:db-instance", tags: tags("Imagery") }),
    node({ id: beyond, type: "ec2:instance", tags: tags(undefined) }),
    node({ id: unknown, type: "ec2:instance", tagReadState: "unknown" }),
    node({ id: unrelated, type: "ec2:instance", tags: tags("Imagery") }),
    node({ id: stub, type: "external:declared", parentId: "outside-account" }),
    node({ id: tg, type: "elb:target-group", tags: tags(undefined) }),
  ],
  edges: [
    edge(web, app, "connects-to", "declared"),
    edge(app, store, "connects-to", "declared"),
    edge(app, shared, "connects-to", "declared"),
    edge(shared, beyond, "connects-to", "declared"),
    edge(app, unknown, "connects-to", "declared"),
    edge(web, stub, "connects-to", "declared"),
    edge(unrelated, web, "route"),
    edge(store, beyond, "route"),
  ],
};

const roles = (entries: readonly ViewEntry[]): Record<string, string> =>
  Object.fromEntries(entries.map((entry) => [entry.id, [entry.role, entry.flag, entry.subsystem].filter(Boolean).join(" ")]));

describe("subsystemView members and the stop rule", () => {
  test("follows dependencies freely inside and through untagged resources, flagged (D7)", () => {
    const view = roles(subsystemView(graph, keys, "Maritime").entries);
    expect(view[web]).toBe("member");
    expect(view[app]).toBe("member needs-subsystem-tag");
    expect(view[store]).toBe("member");
    expect(view[unknown]).toBe("member tags-unreadable");
  });

  test("stops at the first resource of another sub-system, labelled with it", () => {
    const view = roles(subsystemView(graph, keys, "Maritime").entries);
    expect(view[shared]).toBe("shared Imagery");
    expect(view[beyond]).toBeUndefined();
  });

  test("external stubs reached are shared; non-dependency edges are not followed", () => {
    const view = roles(subsystemView(graph, keys, "Maritime").entries);
    expect(view[stub]).toBe("shared");
    expect(view[unrelated]).toBeUndefined();
    expect(view[tg]).toBeUndefined();
  });

  test("terminates on cycles", () => {
    const cyclic: Graph = { ...graph, edges: [...graph.edges, edge(store, web, "connects-to", "declared")] };
    expect(subsystemView(cyclic, keys, "Maritime").entries).toEqual(subsystemView(graph, keys, "Maritime").entries);
  });

  test("starts only from resources tagged with the value, plus one hop of inbound callers", () => {
    expect(roles(subsystemView(graph, keys, "Imagery").entries)).toEqual({
      [shared]: "member",
      [beyond]: "member needs-subsystem-tag",
      [unrelated]: "member",
      [app]: "shared",
    });
    expect(subsystemView(graph, keys, "Nothing").entries).toEqual([]);
  });

  test("is deterministic under shuffled input", () => {
    expect(subsystemView(shuffledGraph(graph), keys, "Maritime")).toEqual(subsystemView(graph, keys, "Maritime"));
  });
});

describe("subsystemView inbound callers", () => {
  const alb = elbArn("loadbalancer/app/web-alb/x");
  const nlb = elbArn("loadbalancer/net/other/x");
  const caller = ec2Arn("instance/i-caller");
  const callerOfCaller = ec2Arn("instance/i-caller-of-caller");
  const inbound: Graph = {
    nodes: [
      node({ id: web, type: "ec2:instance", tags: tags("Maritime") }),
      node({ id: tg, type: "elb:target-group" }),
      node({ id: alb, type: "elb:load-balancer", tags: tags("Shared") }),
      node({ id: nlb, type: "elb:load-balancer" }),
      node({ id: caller, type: "ec2:instance", tags: tags("Imagery") }),
      node({ id: callerOfCaller, type: "ec2:instance", tags: tags("Imagery") }),
    ],
    edges: [
      edge(alb, tg, "lb-target"),
      edge(nlb, tg, "lb-target"),
      edge(tg, web, "lb-target"),
      edge(caller, web, "connects-to", "declared"),
      edge(callerOfCaller, caller, "connects-to", "declared"),
    ],
  };

  test("adds the target group and every load balancer in front of it as one caller (D8)", () => {
    expect(roles(subsystemView(inbound, keys, "Maritime").entries)).toEqual({
      [web]: "member",
      [tg]: "shared",
      [alb]: "shared Shared",
      [nlb]: "shared",
      [caller]: "shared Imagery",
    });
  });

  test("callers of callers are not included, and members keep their role", () => {
    const view = roles(subsystemView(inbound, keys, "Maritime").entries);
    expect(view[callerOfCaller]).toBeUndefined();
    const tagged: Graph = {
      ...inbound,
      nodes: inbound.nodes.map((entry) => (entry.id === caller ? { ...entry, tags: tags("Maritime") } : entry)),
    };
    expect(roles(subsystemView(tagged, keys, "Maritime").entries)[caller]).toBe("member");
  });

  test("is deterministic under shuffled input", () => {
    expect(subsystemView(shuffledGraph(inbound), keys, "Maritime")).toEqual(subsystemView(inbound, keys, "Maritime"));
  });
});

describe("subsystemView routing context", () => {
  const region = "region:aws-us-gov:us-gov-west-1";
  const band = "band:aws-us-gov:us-gov-west-1";
  const vpc = ec2Arn("vpc/vpc-a");
  const otherVpc = ec2Arn("vpc/vpc-other");
  const az = "az:aws-us-gov:us-gov-west-1a:vpc-a";
  const appSubnet = ec2Arn("subnet/subnet-app");
  const pubSubnet = ec2Arn("subnet/subnet-pub");
  const dataSubnet = ec2Arn("subnet/subnet-data");
  const unusedSubnet = ec2Arn("subnet/subnet-unused");
  const otherSubnet = ec2Arn("subnet/subnet-other");
  const nat = ec2Arn("natgateway/nat-a");
  const igw = ec2Arn("internet-gateway/igw-a");
  const endpoint = ec2Arn("vpc-endpoint/vpce-s3");
  const table = ec2Arn("route-table/rtb-a");
  const otherTable = ec2Arn("route-table/rtb-other");
  const unusedTable = ec2Arn("route-table/rtb-unused");
  const mainTable = ec2Arn("route-table/rtb-main");
  const subnetAttrs = (routeTableId?: string) => ({ vpcId: "vpc-a", ...(routeTableId === undefined ? {} : { routeTableId }) });
  const db = rdsArn("maritime-db");
  const bucket = bucketArn("maritime-content");
  const otherBucket = bucketArn("other-content");
  const asg = "arn:aws-us-gov:autoscaling:us-gov-west-1:111122223333:autoScalingGroup:x:autoScalingGroupName/web";
  const hidden = ec2Arn("instance/i-hidden");

  const network: Graph = {
    nodes: [
      node({ id: region, type: "container:region" }),
      node({ id: band, type: "container:regional-services", parentId: region }),
      node({ id: vpc, type: "ec2:vpc", parentId: region }),
      node({ id: otherVpc, type: "ec2:vpc", parentId: region }),
      node({ id: az, type: "container:availability-zone", parentId: vpc }),
      node({ id: appSubnet, type: "ec2:subnet", parentId: az, attrs: subnetAttrs("rtb-a") }),
      node({ id: pubSubnet, type: "ec2:subnet", parentId: az, attrs: subnetAttrs("rtb-a") }),
      // Cached before `routeTableId` existed: falls back to the VPC's main table.
      node({ id: dataSubnet, type: "ec2:subnet", parentId: az, attrs: subnetAttrs() }),
      node({ id: unusedSubnet, type: "ec2:subnet", parentId: az, attrs: subnetAttrs("rtb-unused") }),
      node({ id: otherSubnet, type: "ec2:subnet", parentId: otherVpc, attrs: { vpcId: "vpc-other", routeTableId: "rtb-other" } }),
      node({ id: nat, type: "ec2:nat-gateway", parentId: pubSubnet }),
      node({ id: igw, type: "ec2:internet-gateway", parentId: vpc }),
      node({ id: endpoint, type: "ec2:vpc-endpoint", parentId: vpc }),
      node({ id: table, type: "ec2:route-table", parentId: vpc, attrs: { resourceId: "rtb-a", vpcId: "vpc-a", main: false } }),
      node({ id: mainTable, type: "ec2:route-table", parentId: vpc, attrs: { resourceId: "rtb-main", vpcId: "vpc-a", main: true } }),
      node({ id: unusedTable, type: "ec2:route-table", parentId: vpc, attrs: { resourceId: "rtb-unused", vpcId: "vpc-a", main: false } }),
      node({ id: otherTable, type: "ec2:route-table", parentId: otherVpc, attrs: { resourceId: "rtb-other", vpcId: "vpc-other", main: true } }),
      node({ id: asg, type: "autoscaling:group", parentId: vpc }),
      node({ id: web, type: "ec2:instance", parentId: appSubnet, groupId: asg, tags: tags("Maritime") }),
      node({ id: hidden, type: "ec2:instance", parentId: appSubnet, groupId: asg, tags: tags("Imagery") }),
      node({ id: db, type: "rds:db-instance", parentId: vpc, attachments: [dataSubnet], tags: tags("Maritime") }),
      node({ id: bucket, type: "s3:bucket", parentId: band, tags: tags("Maritime") }),
      node({ id: otherBucket, type: "s3:bucket", parentId: band, tags: tags("Imagery") }),
    ],
    edges: [
      edge(appSubnet, nat, "route"),
      edge(appSubnet, endpoint, "endpoint"),
      edge(pubSubnet, igw, "route"),
      edge(dataSubnet, nat, "route"),
      edge(unusedSubnet, nat, "route"),
      edge(endpoint, bucket, "endpoint"),
      edge(endpoint, otherBucket, "endpoint"),
      edge(db, dataSubnet, "subnet-attachment"),
    ],
  };
  const view = subsystemView(network, keys, "Maritime");
  const visible = roles(view.entries);

  test("adds containers, attached subnets, and the routing path as context", () => {
    for (const id of [region, band, vpc, az, appSubnet, dataSubnet, pubSubnet, nat, igw, endpoint, table, mainTable]) {
      expect(visible[id]).toBe("context");
    }
    expect(visible[asg]).toBe("member");
  });

  test("adds only the route tables of visible subnets: explicit, else the VPC's main table (D11 amended)", () => {
    expect(visible[table]).toBe("context");
    expect(visible[mainTable]).toBe("context");
    expect(visible[unusedTable]).toBeUndefined();
  });

  test("hides unrelated subnets, VPCs, route tables, and other sub-systems' resources", () => {
    for (const id of [unusedSubnet, unusedTable, otherVpc, otherSubnet, otherTable, otherBucket, hidden]) {
      expect(visible[id]).toBeUndefined();
    }
  });

  test("keeps only edges whose ends are both visible, and every visible parent is visible", () => {
    const ids = new Set(view.graph.nodes.map((entry) => entry.id));
    expect(view.graph.edges.every((entry) => ids.has(entry.source) && ids.has(entry.target))).toBe(true);
    expect(view.graph.edges.some((entry) => entry.target === otherBucket)).toBe(false);
    expect(view.graph.edges).toContainEqual(edge(db, dataSubnet, "subnet-attachment"));
    expect(view.graph.nodes.every((entry) => entry.parentId === undefined || ids.has(entry.parentId))).toBe(true);
    expect(view.graph.nodes.map((entry) => entry.id)).toEqual(view.entries.map((entry) => entry.id));
  });

  test("never adds security groups and is deterministic under shuffled input", () => {
    expect(view.graph.nodes.some((entry) => entry.type.includes("security-group"))).toBe(false);
    expect(subsystemView(shuffledGraph(network), keys, "Maritime")).toEqual(view);
  });
});

describe("withContext (Unassigned in place)", () => {
  test("draws chosen resources with their containers and routing context, nothing else", () => {
    const region = "region:aws-us-gov:us-gov-west-1";
    const vpc = ec2Arn("vpc/vpc-a");
    const subnet = ec2Arn("subnet/subnet-a");
    const nat = ec2Arn("natgateway/nat-a");
    const lonely = ec2Arn("instance/i-lonely");
    const other = ec2Arn("instance/i-other");
    const graph: Graph = {
      nodes: [
        node({ id: region, type: "container:region" }),
        node({ id: vpc, type: "ec2:vpc", parentId: region }),
        node({ id: subnet, type: "ec2:subnet", parentId: vpc }),
        node({ id: nat, type: "ec2:nat-gateway", parentId: subnet }),
        node({ id: lonely, type: "ec2:instance", parentId: subnet }),
        node({ id: other, type: "ec2:instance", parentId: subnet, tags: tags("Maritime") }),
      ],
      edges: [edge(subnet, nat, "route"), edge(other, lonely, "route")],
    };
    const view = withContext(graph, [{ id: lonely, role: "member" }]);
    expect(roles(view.entries)).toEqual({ [lonely]: "member", [subnet]: "context", [vpc]: "context", [region]: "context", [nat]: "context" });
    expect(view.graph.edges).toEqual([edge(subnet, nat, "route")]);
    expect(withContext(shuffledGraph(graph), [{ id: lonely, role: "member" }])).toEqual(view);
  });
});
