import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  DescribeDBSubnetGroupsCommand,
  RDSClient,
} from "@aws-sdk/client-rds";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { collectRdsRegion, rdsCollector } from "./rds.js";
import { isolatedClientConfig, loadFixturePages, replayPages, type FixturePage } from "./test/fixtureHarness.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333" } as const;
const instanceArn = (name: string): string => `arn:aws-us-gov:rds:${west}:111122223333:db:${name}`;
const clusterArn = (name: string): string => `arn:aws-us-gov:rds:${west}:111122223333:cluster:${name}`;
const markers = { input: "Marker", output: "Marker" } as const;

let mock: AwsClientStub<RDSClient>;
let fixtures: Record<string, FixturePage[]>;

const install = (instancePages: readonly FixturePage[]): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked RDS command"));
  const empty = fixtures.empty ?? [];
  replayPages(mock, DescribeDBSubnetGroupsCommand, { [west]: fixtures.groups ?? [], [east]: empty }, markers);
  replayPages(mock, DescribeDBClustersCommand, { [west]: fixtures.clusters ?? [], [east]: empty }, markers);
  replayPages(mock, DescribeDBInstancesCommand, { [west]: instancePages, [east]: empty }, markers);
};

beforeEach(async () => {
  fixtures = {
    groups: await loadFixturePages("rds/us-gov-west-1/subnet-groups.json"),
    clusters: await loadFixturePages("rds/us-gov-west-1/clusters.json"),
    instances: await loadFixturePages("rds/us-gov-west-1/instances.json"),
    empty: await loadFixturePages("rds/us-gov-east-1/empty.json"),
  };
  mock = mockClient(RDSClient);
  install(fixtures.instances ?? []);
});

afterEach(() => {
  mock.restore();
});

const run = (region: string) => collectRdsRegion(new RDSClient(isolatedClientConfig(region)), { ...context, region });

describeStandardCollector({
  name: "RDS",
  declaration: rdsCollector,
  populatedRegion: west,
  emptyRegion: east,
  run,
  failFirstOperation: (error) => mock.on(DescribeDBInstancesCommand).rejects(error),
  malformFirstOperation: () => mock.on(DescribeDBInstancesCommand).callsFake(() => ({ DBInstances: [{ Engine: "x" }] })),
  reorderPages: () => {
    const pages = fixtures.instances ?? [];
    install([
      { ...pages[1], Marker: "reordered-2" },
      { ...pages[0], Marker: undefined },
    ]);
  },
  invokedActions: () => actionsFromCalls("rds", mock.calls()),
  expectedNodeIds: [
    clusterArn("fixture-aurora"),
    instanceArn("fixture-ambiguous"),
    instanceArn("fixture-aurora-1"),
    instanceArn("fixture-pg-rds"),
    instanceArn("fixture-single"),
  ],
});

describe("RDS placement inputs", () => {
  test("Multi-AZ instances and Aurora clusters span every subnet-group subnet", async () => {
    const byId = new Map((await run(west)).nodes.map((node) => [node.id, node]));

    expect(byId.get(instanceArn("fixture-pg-rds"))).toMatchObject({
      type: "rds:db-instance",
      tags: { Name: "fixture-pg-rds" },
      attrs: {
        multiAz: true,
        engine: "postgres",
        instanceClass: "db.r6g.large",
        vpcId: "vpc-fixture-a",
        subnetIds: ["subnet-fixture-a2", "subnet-fixture-a3"],
        endpoint: "fixture-pg-rds.fixture.invalid:5432",
      },
    });
    expect(byId.get(instanceArn("fixture-pg-rds"))?.az).toBeUndefined();
    expect(byId.get(clusterArn("fixture-aurora"))).toMatchObject({
      type: "rds:db-cluster",
      attrs: { subnetIds: ["subnet-fixture-a2", "subnet-fixture-a3"], memberInstanceIds: ["fixture-aurora-1"] },
    });
  });

  test("single-AZ and Aurora member instances resolve to the subnet in their AZ", async () => {
    const byId = new Map((await run(west)).nodes.map((node) => [node.id, node]));

    expect(byId.get(instanceArn("fixture-single"))).toMatchObject({
      az: "us-gov-west-1b",
      tags: {},
      tagReadState: "known",
      attrs: { subnetIds: ["subnet-fixture-a3"] },
    });
    expect(byId.get(instanceArn("fixture-aurora-1"))).toMatchObject({
      az: "us-gov-west-1a",
      attrs: { subnetIds: ["subnet-fixture-a2"], clusterArn: clusterArn("fixture-aurora") },
    });
  });

  test("an ambiguous subnet in the AZ keeps only the AZ for placement", async () => {
    const byId = new Map((await run(west)).nodes.map((node) => [node.id, node]));
    expect(byId.get(instanceArn("fixture-ambiguous"))).toMatchObject({ az: "us-gov-west-1a", attrs: { subnetIds: [] } });
  });

  test("never stores master usernames or credentials", async () => {
    expect(JSON.stringify(await run(west))).not.toContain("fixture_admin_never_stored");
  });

  test("a denied subnet-group read keeps instances and warns", async () => {
    mock.on(DescribeDBSubnetGroupsCommand).rejects(Object.assign(new Error("x"), { name: "AccessDenied" }));
    const result = await run(west);

    expect(result.nodes).toHaveLength(5);
    expect(result.nodes.find((node) => node.id === instanceArn("fixture-pg-rds"))?.attrs.subnetIds).toEqual([]);
    expect(result.warnings).toEqual([expect.objectContaining({ code: "access-denied", service: "rds" })]);
  });
});

describe("rds created dates", () => {
  test("records createdAt as an ISO string from the response (decision E6)", async () => {
    const { nodes } = await run(west);
    for (const type of ["rds:db-instance", "rds:db-cluster"]) {
      const created = nodes.filter((node) => node.type === type).map((node) => node.attrs.createdAt);
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((value) => typeof value === "string" && /^2026-\d{2}-\d{2}T08:00:00\.000Z$/u.test(value))).toBe(true);
    }
  });
});
