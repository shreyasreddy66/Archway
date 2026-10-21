import { describe, expect, test } from "@jest/globals";
import { graphSchema, type Node } from "@aws-diagrammer/shared";

import { buildNetworkGraph } from "./buildNetworkGraph.js";
import { loadBalancerEdges } from "./loadBalancerEdges.js";

const region = "us-gov-west-1";
const base = `arn:aws-us-gov:elasticloadbalancing:${region}:111122223333`;
const alb = `${base}:loadbalancer/app/fixture-alb/1`;
const webTg = `${base}:targetgroup/fixture-web-tg/1`;
const ipTg = `${base}:targetgroup/fixture-ip-tg/1`;
const fnTg = `${base}:targetgroup/fixture-fn-tg/1`;
const fnArn = `arn:aws-us-gov:lambda:${region}:111122223333:function:fixture-fn`;
const webArn = `arn:aws-us-gov:ec2:${region}:111122223333:instance/i-fixture-web-01`;

const node = (id: string, type: string, attrs: Node["attrs"]): Node => ({
  id,
  type,
  name: id.slice(id.lastIndexOf("/") + 1),
  region,
  attachments: [],
  tags: {},
  tagReadState: "unknown",
  attrs,
});

const inventory = (): Node[] => [
  node(alb, "elb:load-balancer", {
    listenerTargets: [
      { port: 443, protocol: "HTTPS", targetGroupArn: webTg },
      { port: 8443, protocol: "HTTPS", targetGroupArn: webTg },
      { port: 9000, protocol: "HTTP", targetGroupArn: `${base}:targetgroup/not-collected/1` },
    ],
  }),
  node(webTg, "elb:target-group", {
    targetType: "instance",
    targets: [
      { id: "i-fixture-web-01", port: 443, state: "healthy" },
      { id: "i-fixture-gone", port: 443, state: "draining" },
    ],
  }),
  node(ipTg, "elb:target-group", {
    targetType: "ip",
    targets: [
      { id: "192.0.2.70", port: 8443, state: "healthy" },
      { id: "203.0.113.50", port: 8443, state: "unavailable" },
    ],
  }),
  node(fnTg, "elb:target-group", { targetType: "lambda", targets: [{ id: fnArn, state: "healthy" }] }),
  node(webArn, "ec2:instance", { resourceId: "i-fixture-web-01", privateIp: "192.0.2.70" }),
  node(fnArn, "lambda:function", { resourceId: "fixture-fn" }),
];

const asText = (edges: ReturnType<typeof loadBalancerEdges>["edges"]) =>
  edges.map((edge) => `${edge.source} -> ${edge.target} [${edge.label ?? ""}]`).sort();

describe("loadBalancerEdges", () => {
  test("emits load balancer → target group → target edges with labels", () => {
    const { edges } = loadBalancerEdges(inventory());

    expect(edges.every((edge) => edge.kind === "lb-target" && edge.origin === "discovered")).toBe(true);
    expect(asText(edges)).toEqual(
      [
        `${alb} -> ${webTg} [HTTPS 443]`,
        `${alb} -> ${webTg} [HTTPS 8443]`,
        `${webTg} -> ${webArn} [443]`,
        `${webTg} -> external:aws-us-gov:${region}:i-fixture-gone [443 (draining)]`,
        `${ipTg} -> ${webArn} [8443]`,
        `${ipTg} -> external:aws-us-gov:${region}:203.0.113.50 [8443 (unavailable)]`,
        `${fnTg} -> ${fnArn} []`,
      ].sort(),
    );
  });

  test("labels unregistered and draining targets by state instead of dropping them", () => {
    const { stubs } = loadBalancerEdges(inventory());
    expect(stubs.map((stub) => [stub.id, stub.type])).toEqual([
      [`external:aws-us-gov:${region}:i-fixture-gone`, "external:instance"],
      [`external:aws-us-gov:${region}:203.0.113.50`, "external:ip-address"],
    ]);
  });

  test("never points at a missing node and yields a valid graph", () => {
    const { graph } = buildNetworkGraph({
      partition: "aws-us-gov",
      regions: [region],
      results: [{ nodes: inventory(), edges: [], warnings: [] }],
    });
    expect(graphSchema.safeParse(graph).success).toBe(true);
    expect(graph.edges.filter((edge) => edge.kind === "lb-target")).toHaveLength(7);
  });

  test("gives identical output for shuffled input", () => {
    const forward = loadBalancerEdges(inventory());
    const reversed = loadBalancerEdges([...inventory()].reverse());
    expect(asText(reversed.edges)).toEqual(asText(forward.edges));
    expect(reversed.stubs.map((stub) => stub.id).sort()).toEqual(forward.stubs.map((stub) => stub.id).sort());
  });
});
