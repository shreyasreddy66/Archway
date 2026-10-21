import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  DescribeCacheClustersCommand,
  DescribeCacheSubnetGroupsCommand,
  DescribeReplicationGroupsCommand,
  ElastiCacheClient,
} from "@aws-sdk/client-elasticache";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { collectElastiCacheRegion, elasticacheCollector } from "./elasticache.js";
import { isolatedClientConfig, loadFixturePages, replayPages, type FixturePage } from "./test/fixtureHarness.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333" } as const;
const arn = (resource: string): string => `arn:aws-us-gov:elasticache:${west}:111122223333:${resource}`;
const markers = { input: "Marker", output: "Marker" } as const;

let mock: AwsClientStub<ElastiCacheClient>;
let fixtures: Record<string, FixturePage[]>;

const install = (clusterPages: readonly FixturePage[]): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked ElastiCache command"));
  const empty = fixtures.empty ?? [];
  replayPages(mock, DescribeCacheSubnetGroupsCommand, { [west]: fixtures.subnetGroups ?? [], [east]: empty }, markers);
  replayPages(mock, DescribeCacheClustersCommand, { [west]: clusterPages, [east]: empty }, markers);
  replayPages(mock, DescribeReplicationGroupsCommand, { [west]: fixtures.groups ?? [], [east]: empty }, markers);
};

beforeEach(async () => {
  fixtures = {
    subnetGroups: await loadFixturePages("elasticache/us-gov-west-1/subnet-groups.json"),
    clusters: await loadFixturePages("elasticache/us-gov-west-1/cache-clusters.json"),
    groups: await loadFixturePages("elasticache/us-gov-west-1/replication-groups.json"),
    empty: await loadFixturePages("elasticache/us-gov-east-1/empty.json"),
  };
  mock = mockClient(ElastiCacheClient);
  install(fixtures.clusters ?? []);
});

afterEach(() => {
  mock.restore();
});

const run = (region: string) =>
  collectElastiCacheRegion(new ElastiCacheClient(isolatedClientConfig(region)), { ...context, region });

describeStandardCollector({
  name: "ElastiCache",
  declaration: elasticacheCollector,
  populatedRegion: west,
  emptyRegion: east,
  run,
  failFirstOperation: (error) => mock.on(DescribeCacheClustersCommand).rejects(error),
  malformFirstOperation: () => mock.on(DescribeCacheClustersCommand).callsFake(() => ({ CacheClusters: [{ Engine: "redis" }] })),
  reorderPages: () => {
    const pages = fixtures.clusters ?? [];
    install([
      { ...pages[1], Marker: "reordered-2" },
      { ...pages[0], Marker: undefined },
    ]);
  },
  invokedActions: () => actionsFromCalls("elasticache", mock.calls()),
  expectedNodeIds: [arn("cluster:fixture-memcached"), arn("replicationgroup:fixture-redis")],
});

describe("ElastiCache details", () => {
  test("folds replication-group members into one VPC-level node", async () => {
    const result = await run(west);
    const group = result.nodes.find((node) => node.id === arn("replicationgroup:fixture-redis"));

    expect(result.nodes.some((node) => node.name === "fixture-redis-001")).toBe(false);
    expect(group).toMatchObject({
      type: "elasticache:replication-group",
      attrs: {
        engine: "redis",
        engineVersion: "7.1",
        multiAz: "enabled",
        memberClusterIds: ["fixture-redis-001", "fixture-redis-002"],
        vpcId: "vpc-fixture-a",
        subnetIds: ["subnet-fixture-a2", "subnet-fixture-a3"],
        securityGroupIds: ["sg-fixture-cache"],
      },
    });
  });

  test("places a standalone cluster in the subnet for its AZ", async () => {
    const memcached = (await run(west)).nodes.find((node) => node.id === arn("cluster:fixture-memcached"));
    expect(memcached).toMatchObject({
      type: "elasticache:cache-cluster",
      az: "us-gov-west-1b",
      attrs: { engine: "memcached", subnetIds: ["subnet-fixture-a3"], securityGroupIds: ["sg-fixture-memcached"] },
    });
  });

  test("never stores auth tokens", async () => {
    const text = JSON.stringify(await run(west));
    expect(text).not.toMatch(/AuthToken/u);
  });
});

describe("elasticache created dates", () => {
  test("records createdAt as an ISO string from the response (decision E6)", async () => {
    const { nodes } = await run(west);
    for (const type of ["elasticache:cache-cluster", "elasticache:replication-group"]) {
      const created = nodes.filter((node) => node.type === type).map((node) => node.attrs.createdAt);
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((value) => typeof value === "string" && /^2026-\d{2}-\d{2}T08:00:00\.000Z$/u.test(value))).toBe(true);
    }
  });
});
