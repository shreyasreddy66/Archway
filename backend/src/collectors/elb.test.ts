import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  DescribeListenersCommand,
  DescribeLoadBalancersCommand,
  DescribeTargetGroupsCommand,
  DescribeTargetHealthCommand,
  ElasticLoadBalancingV2Client,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { collectElbRegion, elbCollector } from "./elb.js";
import { isolatedClientConfig, loadFixturePages, replayPages, type FixturePage } from "./test/fixtureHarness.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333" } as const;
const base = `arn:aws-us-gov:elasticloadbalancing:${west}:111122223333`;
const alb = `${base}:loadbalancer/app/fixture-alb/fixturealb0001`;
const nlb = `${base}:loadbalancer/net/fixture-nlb/fixturenlb0001`;
const webTg = `${base}:targetgroup/fixture-web-tg/fixturetg-tg`;
const ipTg = `${base}:targetgroup/fixture-ip-tg/fixturetg-tg`;
const fnTg = `${base}:targetgroup/fixture-fn-tg/fixturetg-tg`;
const markers = { input: "Marker", output: "NextMarker" } as const;

let mock: AwsClientStub<ElasticLoadBalancingV2Client>;
let fixtures: Record<string, FixturePage[]>;

const install = (loadBalancerPages: readonly FixturePage[], targetGroupPages: readonly FixturePage[]): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked ELB command"));
  const empty = fixtures.empty ?? [];
  replayPages(mock, DescribeLoadBalancersCommand, { [west]: loadBalancerPages, [east]: empty }, markers);
  replayPages(mock, DescribeTargetGroupsCommand, { [west]: targetGroupPages, [east]: empty }, markers);
  mock.on(DescribeListenersCommand).callsFake((input: { LoadBalancerArn?: string }) => ({
    Listeners: (fixtures.listeners?.[0]?.Listeners as Array<{ LoadBalancerArn: string }>).filter(
      (listener) => listener.LoadBalancerArn === input.LoadBalancerArn,
    ),
  }));
  mock.on(DescribeTargetHealthCommand).callsFake((input: { TargetGroupArn?: string }) => {
    const page = (fixtures.health ?? []).find((entry) => entry.TargetGroupArn === input.TargetGroupArn);
    return { TargetHealthDescriptions: page?.TargetHealthDescriptions ?? [] };
  });
};

beforeEach(async () => {
  fixtures = {
    loadBalancers: await loadFixturePages("elb/us-gov-west-1/load-balancers.json"),
    targetGroups: await loadFixturePages("elb/us-gov-west-1/target-groups.json"),
    listeners: await loadFixturePages("elb/us-gov-west-1/listeners.json"),
    health: await loadFixturePages("elb/us-gov-west-1/target-health.json"),
    empty: await loadFixturePages("elb/us-gov-east-1/empty.json"),
  };
  mock = mockClient(ElasticLoadBalancingV2Client);
  install(fixtures.loadBalancers ?? [], fixtures.targetGroups ?? []);
});

afterEach(() => {
  mock.restore();
});

const run = (region: string) =>
  collectElbRegion(new ElasticLoadBalancingV2Client(isolatedClientConfig(region)), { ...context, region });

const reversed = (pages: readonly FixturePage[]): FixturePage[] => [
  { ...pages[1], NextMarker: "reversed-2" },
  { ...pages[0], NextMarker: undefined },
];

describeStandardCollector({
  name: "Elastic Load Balancing",
  declaration: elbCollector,
  populatedRegion: west,
  emptyRegion: east,
  run,
  failFirstOperation: (error) => mock.on(DescribeLoadBalancersCommand).rejects(error),
  malformFirstOperation: () =>
    mock.on(DescribeLoadBalancersCommand).callsFake(() => ({ LoadBalancers: [{ Type: "application" }] })),
  reorderPages: () => install(reversed(fixtures.loadBalancers ?? []), reversed(fixtures.targetGroups ?? [])),
  invokedActions: () => actionsFromCalls("elasticloadbalancing", mock.calls()),
  expectedNodeIds: [alb, nlb, fnTg, ipTg, webTg].sort(),
});

describe("load balancer details", () => {
  test("skips gateway load balancers and lists subnets for placement", async () => {
    const result = await run(west);
    const albNode = result.nodes.find((node) => node.id === alb);

    expect(result.nodes.some((node) => node.name === "fixture-gwlb")).toBe(false);
    expect(albNode).toMatchObject({
      type: "elb:load-balancer",
      tagReadState: "unknown",
      attrs: {
        loadBalancerType: "application",
        scheme: "internet-facing",
        subnetIds: ["subnet-fixture-a1", "subnet-fixture-a3"],
        securityGroupIds: ["sg-fixture-alb"],
        listeners: [
          { port: 80, protocol: "HTTP" },
          { port: 443, protocol: "HTTPS" },
        ],
        listenerTargets: [{ port: 443, protocol: "HTTPS", targetGroupArn: webTg }],
      },
    });
    expect(result.nodes.find((node) => node.id === nlb)?.attrs.listenerTargets).toEqual([
      { port: 8443, protocol: "TCP", targetGroupArn: ipTg },
    ]);
  });

  test("records target group type, port, and registered targets with state", async () => {
    const result = await run(west);
    const byId = new Map(result.nodes.map((node) => [node.id, node]));

    expect(byId.get(webTg)?.attrs).toMatchObject({
      targetType: "instance",
      port: 443,
      targetsKnown: true,
      loadBalancerArns: [alb],
      targets: [
        { id: "i-fixture-gone", port: 443, state: "draining" },
        { id: "i-fixture-web-01", port: 443, state: "healthy" },
      ],
    });
    expect(byId.get(ipTg)?.attrs.targetType).toBe("ip");
    expect(byId.get(fnTg)?.attrs).toMatchObject({ targetType: "lambda", targets: [{ state: "healthy" }] });
  });

  test("keeps the load balancer and target group when listener and health reads are denied", async () => {
    const denied = Object.assign(new Error("denied"), { name: "AccessDenied" });
    mock.on(DescribeListenersCommand).rejects(denied);
    mock.on(DescribeTargetHealthCommand).rejects(denied);
    const result = await run(west);

    expect(result.nodes.map((node) => node.id)).toEqual([alb, nlb, fnTg, ipTg, webTg].sort());
    expect(result.nodes.find((node) => node.id === webTg)?.attrs).toMatchObject({ targetsKnown: false, targets: [] });
    expect(result.warnings.filter((warning) => warning.code === "access-denied").length).toBeGreaterThanOrEqual(2);
  });

  test("target groups survive a denied load balancer listing", async () => {
    mock.on(DescribeLoadBalancersCommand).rejects(Object.assign(new Error("x"), { name: "AccessDenied" }));
    const result = await run(west);
    expect(result.nodes.map((node) => node.type)).toEqual(["elb:target-group", "elb:target-group", "elb:target-group"]);
  });
});

describe("elb created dates", () => {
  test("records createdAt as an ISO string from the response (decision E6)", async () => {
    const { nodes } = await run(west);
    for (const type of ["elb:load-balancer"]) {
      const created = nodes.filter((node) => node.type === type).map((node) => node.attrs.createdAt);
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((value) => typeof value === "string" && /^2026-\d{2}-\d{2}T08:00:00\.000Z$/u.test(value))).toBe(true);
    }
  });
});
