import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  DescribeClustersCommand,
  DescribeServicesCommand,
  ECSClient,
  ListClustersCommand,
  ListServicesCommand,
} from "@aws-sdk/client-ecs";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { collectEcsRegion, describeServicesBatchSize, ecsCollector } from "./ecs.js";
import {
  isolatedClientConfig,
  loadFixturePages,
  pageForToken,
  replayPages,
  type FixturePage,
} from "./test/fixtureHarness.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333" } as const;
const clusterArn = (name: string): string => `arn:aws-us-gov:ecs:${west}:111122223333:cluster/${name}`;
const serviceArn = (name: string): string => `arn:aws-us-gov:ecs:${west}:111122223333:service/fixture-ecs/${name}`;
const services = Array.from({ length: 12 }, (_, index) => `fixture-svc-${String(index + 1).padStart(2, "0")}`);
const tokens = { input: "nextToken", output: "nextToken" } as const;

let mock: AwsClientStub<ECSClient>;
let fixtures: Record<string, FixturePage[]>;

const recordsOf = (pages: readonly FixturePage[] | undefined, key: string): Array<Record<string, unknown>> =>
  (pages ?? []).flatMap((page) => (Array.isArray(page[key]) ? (page[key] as Array<Record<string, unknown>>) : []));

const install = (clusterPages: readonly FixturePage[]): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked ECS command"));
  replayPages(mock, ListClustersCommand, { [west]: clusterPages, [east]: fixtures.empty ?? [] }, tokens);
  mock.on(DescribeClustersCommand).callsFake((input: { clusters?: string[] }) => ({
    clusters: structuredClone(recordsOf(fixtures.clusters, "clusters").filter((entry) => input.clusters?.includes(String(entry.clusterArn)))),
  }));
  mock.on(ListServicesCommand).callsFake((input: { cluster?: string; nextToken?: string }) =>
    input.cluster === clusterArn("fixture-ecs")
      ? structuredClone(pageForToken(fixtures.listServices ?? [], input.nextToken, "nextToken"))
      : { serviceArns: [] },
  );
  mock.on(DescribeServicesCommand).callsFake((input: { services?: string[] }) => {
    if ((input.services ?? []).length > describeServicesBatchSize) {
      throw Object.assign(new Error("too many services"), { name: "InvalidParameterException" });
    }
    return {
      services: structuredClone(recordsOf(fixtures.services, "services").filter((entry) => input.services?.includes(String(entry.serviceArn)))),
    };
  });
};

beforeEach(async () => {
  fixtures = {
    listClusters: await loadFixturePages("ecs/us-gov-west-1/list-clusters.json"),
    clusters: await loadFixturePages("ecs/us-gov-west-1/clusters.json"),
    listServices: await loadFixturePages("ecs/us-gov-west-1/list-services.json"),
    services: await loadFixturePages("ecs/us-gov-west-1/services.json"),
    empty: await loadFixturePages("ecs/us-gov-east-1/empty.json"),
  };
  mock = mockClient(ECSClient);
  install(fixtures.listClusters ?? []);
});

afterEach(() => {
  mock.restore();
});

const run = (region: string) => collectEcsRegion(new ECSClient(isolatedClientConfig(region)), { ...context, region });

describeStandardCollector({
  name: "ECS",
  declaration: ecsCollector,
  populatedRegion: west,
  emptyRegion: east,
  run,
  failFirstOperation: (error) => mock.on(ListClustersCommand).rejects(error),
  malformFirstOperation: () => mock.on(ListClustersCommand).callsFake(() => ({ clusterArns: [1] })),
  reorderPages: () => {
    const pages = fixtures.listClusters ?? [];
    install([
      { ...pages[1], nextToken: "reordered-2" },
      { ...pages[0], nextToken: undefined },
    ]);
  },
  invokedActions: () => actionsFromCalls("ecs", mock.calls()),
  expectedNodeIds: [clusterArn("fixture-ecs"), clusterArn("fixture-ecs-empty"), ...services.map(serviceArn)].sort(),
});

describe("ECS details", () => {
  test("pages ListServices and batches DescribeServices by ten", async () => {
    await run(west);
    const batches = mock.commandCalls(DescribeServicesCommand).map((call) => call.args[0].input.services?.length);
    expect(batches).toEqual([10, 2]);
  });

  test("records awsvpc subnets only for services that use them, and tags", async () => {
    const result = await run(west);
    const byId = new Map(result.nodes.map((node) => [node.id, node]));

    expect(byId.get(serviceArn("fixture-svc-01"))).toMatchObject({
      type: "ecs:service",
      tags: { "Fixture.Subsystem": "portal" },
      tagReadState: "known",
      attrs: {
        clusterArn: clusterArn("fixture-ecs"),
        launchType: "FARGATE",
        desiredCount: 2,
        runningCount: 2,
        subnetIds: ["subnet-fixture-a2", "subnet-fixture-a3"],
        securityGroupIds: ["sg-fixture-svc"],
      },
    });
    expect(byId.get(serviceArn("fixture-svc-02"))?.attrs.subnetIds).toBeUndefined();
    expect(byId.get(clusterArn("fixture-ecs-empty"))).toMatchObject({ tags: {}, tagReadState: "known" });
  });

  test("keeps clusters when service listing is denied", async () => {
    mock.on(ListServicesCommand).rejects(Object.assign(new Error("x"), { name: "AccessDeniedException" }));
    const result = await run(west);

    expect(result.nodes.map((node) => node.type)).toEqual(["ecs:cluster", "ecs:cluster"]);
    expect(result.warnings.map((warning) => warning.code)).toContain("access-denied");
  });

  test("never lists tasks", () => {
    expect(ecsCollector.iamActions.filter((action) => /Task/u.test(action))).toEqual([]);
  });
});

describe("ecs created dates", () => {
  test("records createdAt as an ISO string from the response (decision E6)", async () => {
    const { nodes } = await run(west);
    for (const type of ["ecs:service"]) {
      const created = nodes.filter((node) => node.type === type).map((node) => node.attrs.createdAt);
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((value) => typeof value === "string" && /^2026-\d{2}-\d{2}T08:00:00\.000Z$/u.test(value))).toBe(true);
    }
  });
});
