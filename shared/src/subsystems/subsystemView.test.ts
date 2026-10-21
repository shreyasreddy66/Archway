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

  test("starts only from resources tagged with the value", () => {
    expect(roles(subsystemView(graph, keys, "Imagery").entries)).toEqual({
      [shared]: "member",
      [beyond]: "member needs-subsystem-tag",
      [unrelated]: "member",
    });
    expect(subsystemView(graph, keys, "Nothing").entries).toEqual([]);
  });

  test("is deterministic under shuffled input", () => {
    expect(subsystemView(shuffledGraph(graph), keys, "Maritime")).toEqual(subsystemView(graph, keys, "Maritime"));
  });
});
