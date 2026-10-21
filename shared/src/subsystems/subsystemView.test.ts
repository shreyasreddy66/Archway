import { describe, expect, test } from "@jest/globals";

import type { Graph } from "../schema/scan.js";
import { ec2Arn, edge, elbArn, node, rdsArn, shuffledGraph } from "../test/graphFixture.js";
import { subsystemView, type ViewEntry } from "./subsystemView.js";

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
