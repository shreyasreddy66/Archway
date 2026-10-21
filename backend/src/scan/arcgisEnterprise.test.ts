import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { AutoScalingClient } from "@aws-sdk/client-auto-scaling";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { ECSClient } from "@aws-sdk/client-ecs";
import {
  DescribeFileSystemsCommand,
  DescribeMountTargetSecurityGroupsCommand,
  DescribeMountTargetsCommand,
  EFSClient,
} from "@aws-sdk/client-efs";
import { EKSClient } from "@aws-sdk/client-eks";
import { ElastiCacheClient } from "@aws-sdk/client-elasticache";
import {
  DescribeListenersCommand,
  DescribeLoadBalancersCommand,
  DescribeTargetGroupsCommand,
  DescribeTargetHealthCommand,
  ElasticLoadBalancingV2Client,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { OpenSearchClient } from "@aws-sdk/client-opensearch";
import {
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  DescribeDBSubnetGroupsCommand,
  RDSClient,
} from "@aws-sdk/client-rds";
import { GetResourcesCommand, ResourceGroupsTaggingAPIClient } from "@aws-sdk/client-resource-groups-tagging-api";
import { GetBucketTaggingCommand, ListBucketsCommand, S3Client } from "@aws-sdk/client-s3";
import { coverageNote, scanSchema, type AwsIdentity, type Graph, type Scan } from "@aws-diagrammer/shared";
import { mockClient } from "aws-sdk-client-mock";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { collectorRegistry, registryCollectorUnits } from "../collectors/registry.js";
import { loadEc2RegionFixture, mockEc2Fixtures, type Ec2RegionFixture } from "../collectors/test/ec2Mock.js";
import { fixtureRoot, loadFixturePages, type FixturePage } from "../collectors/test/fixtureHarness.js";
import { createScanJobs } from "./runScan.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const goldenPath = resolve(repositoryRoot, "fixtures/golden/arcgis-enterprise-graph.json");
const account = "accounts/arcgis-enterprise";
const west = "us-gov-west-1";
const identity: AwsIdentity = {
  accountId: "111122223333",
  principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
  partition: "aws-us-gov",
};
const ec2Arn = (resource: string): string => `arn:aws-us-gov:ec2:${west}:111122223333:${resource}`;
const elbBase = `arn:aws-us-gov:elasticloadbalancing:${west}:111122223333`;
const alb = `${elbBase}:loadbalancer/app/egis-alb/fixtureegisalb`;
const targetGroup = `${elbBase}:targetgroup/egis-web-tg/fixtureegistg`;
const rds = `arn:aws-us-gov:rds:${west}:111122223333:db:egis-pg-rds`;
const efs = `arn:aws-us-gov:elasticfilesystem:${west}:111122223333:file-system/fs-fixture-egis`;
const vpc = ec2Arn("vpc/vpc-fixture-egis");

/** Every client class the registry builds; the scan cannot run a collector without one here. */
const mockedServices = [
  "autoscaling",
  "dynamodb",
  "ec2",
  "ecs",
  "eks",
  "elasticache",
  "elasticfilesystem",
  "elasticloadbalancing",
  "es",
  "lambda",
  "rds",
  "s3",
  "tagging",
];

/** Reverses every array, and the page order of multi-page files with their token chain kept in place. */
const reverseDeep = (value: unknown): unknown =>
  Array.isArray(value)
    ? (value as unknown[]).slice().reverse().map(reverseDeep)
    : typeof value === "object" && value !== null
      ? Object.fromEntries(Object.entries(value).reverse().map(([key, entry]) => [key, reverseDeep(entry)]))
      : value;
const shufflePages = (pages: readonly FixturePage[]): FixturePage[] => {
  const tokens = pages.map((page) => page.NextToken);
  return [...pages].reverse().map((page, index) => {
    const reversed = reverseDeep(page) as FixturePage;
    const token = tokens[index];
    const relinked: Record<string, unknown> = { ...reversed };
    delete relinked.NextToken;
    return token === undefined ? relinked : { ...relinked, NextToken: token };
  });
};

type Shape = (pages: readonly FixturePage[]) => FixturePage[];
const load = async (path: string, shape: Shape): Promise<FixturePage[]> =>
  shape(await loadFixturePages(`${account}/${path}`));
const first = (pages: readonly FixturePage[]): FixturePage => structuredClone(pages[0] ?? {});
const deny = (): Error => Object.assign(new Error("AccessDeniedException: arn:secret detail"), { name: "AccessDeniedException" });

const mocks: Array<{ restore: () => void }> = [];
const installMocks = async (shape: Shape): Promise<void> => {
  const ec2Fixture = await loadEc2RegionFixture(west, resolve(fixtureRoot, account, "ec2"));
  const shapedEc2 = Object.fromEntries(
    Object.entries(ec2Fixture).map(([operation, pages]) => [operation, shape(pages)]),
  ) as unknown as Ec2RegionFixture;
  mocks.push(mockEc2Fixtures({ [west]: shapedEc2 }));

  const strict = <T extends Parameters<typeof mockClient>[0]>(client: T) => {
    const mock = mockClient(client);
    mock.onAnyCommand().rejects(new Error("unmocked command in the ArcGIS Enterprise scan"));
    mocks.push(mock);
    return mock;
  };
  for (const [client, path] of [
    [AutoScalingClient, "empty/autoscaling.json"],
    [EKSClient, "empty/eks.json"],
    [ECSClient, "empty/ecs.json"],
    [LambdaClient, "empty/lambda.json"],
    [DynamoDBClient, "empty/dynamodb.json"],
    [ElastiCacheClient, "empty/elasticache.json"],
  ] as const) {
    const page = first(await load(path, shape));
    strict(client).onAnyCommand().resolves(page);
  }
  strict(OpenSearchClient).onAnyCommand().rejects(deny());

  const elb = strict(ElasticLoadBalancingV2Client);
  elb.on(DescribeLoadBalancersCommand).resolves(first(await load("elb/load-balancers.json", shape)));
  elb.on(DescribeTargetGroupsCommand).resolves(first(await load("elb/target-groups.json", shape)));
  const listeners = (first(await load("elb/listeners.json", shape)).Listeners ?? []) as Array<{ LoadBalancerArn: string }>;
  elb.on(DescribeListenersCommand).callsFake((input: { LoadBalancerArn?: string }) => ({
    Listeners: listeners.filter((listener) => listener.LoadBalancerArn === input.LoadBalancerArn),
  }));
  const health = await load("elb/target-health.json", shape);
  elb.on(DescribeTargetHealthCommand).callsFake((input: { TargetGroupArn?: string }) => ({
    TargetHealthDescriptions: structuredClone(
      health.find((page) => page.TargetGroupArn === input.TargetGroupArn)?.TargetHealthDescriptions ?? [],
    ),
  }));

  const rdsMock = strict(RDSClient);
  rdsMock.on(DescribeDBInstancesCommand).resolves(first(await load("rds/instances.json", shape)));
  rdsMock.on(DescribeDBClustersCommand).resolves(first(await load("rds/clusters.json", shape)));
  rdsMock.on(DescribeDBSubnetGroupsCommand).resolves(first(await load("rds/subnet-groups.json", shape)));

  const s3 = strict(S3Client);
  s3.on(ListBucketsCommand).resolves(first(await load("s3/list-buckets.json", shape)));
  const bucketTags = await load("s3/bucket-tags.json", shape);
  s3.on(GetBucketTaggingCommand).callsFake((input: { Bucket?: string }) => ({
    TagSet: structuredClone(bucketTags.find((page) => page.Bucket === input.Bucket)?.TagSet ?? []),
  }));

  const efsMock = strict(EFSClient);
  efsMock.on(DescribeFileSystemsCommand).resolves(first(await load("efs/file-systems.json", shape)));
  const mounts = await load("efs/mount-targets.json", shape);
  efsMock.on(DescribeMountTargetsCommand).callsFake((input: { FileSystemId?: string }) => ({
    MountTargets: structuredClone(mounts.find((page) => page.FileSystemId === input.FileSystemId)?.MountTargets ?? []),
  }));
  const mountGroups = await load("efs/mount-target-security-groups.json", shape);
  efsMock.on(DescribeMountTargetSecurityGroupsCommand).callsFake((input: { MountTargetId?: string }) => ({
    SecurityGroups: structuredClone(mountGroups.find((page) => page.MountTargetId === input.MountTargetId)?.SecurityGroups ?? []),
  }));

  strict(ResourceGroupsTaggingAPIClient)
    .on(GetResourcesCommand)
    .resolves(first(await load("tagging/get-resources.json", shape)));
};

const runFixtureScan = async (shape: Shape): Promise<Scan> => {
  await installMocks(shape);
  let written: Scan | undefined;
  const jobs = createScanJobs({
    confirmIdentity: () => Promise.resolve(identity),
    createCollectorUnits: registryCollectorUnits({
      environment: {},
      loadOverrides: () => Promise.resolve({}),
      resolveCredentials: () => ({
        baseSource: "profile",
        source: "profile",
        provider: () => Promise.resolve({ accessKeyId: "fixture-key", secretAccessKey: "fixture-secret" }),
      }),
    }),
    cache: {
      writeScan: (scan) => {
        written = scanSchema.parse(scan);
        return Promise.resolve("00000000-0000-4000-8000-000000000001");
      },
    },
    appVersion: "0.1.0",
    createId: () => "00000000-0000-4000-8000-000000000001",
    now: () => new Date("2026-01-05T00:00:00.000Z"),
  });
  const job = await jobs.settled(jobs.start({ accountId: identity.accountId, regions: [west] }).jobId);
  if (job?.status !== "completed" || written === undefined) {
    throw new Error(`fixture scan did not complete: ${job?.status ?? "missing"} ${job?.error ?? ""}`);
  }
  return written;
};

const serialize = (graph: Graph): string => `${JSON.stringify(graph, null, 2)}\n`;

afterEach(() => {
  for (const mock of mocks.splice(0)) {
    mock.restore();
  }
});

describe("ArcGIS Enterprise fixture account (end to end, mocked)", () => {
  let scan: Scan;
  beforeEach(async () => {
    // Guard: a collector without a mocked client would try the network.
    expect(collectorRegistry.map((collector) => collector.service).sort()).toEqual(mockedServices);
    scan = await runFixtureScan((pages) => [...pages]);
  });

  test("matches the golden graph byte for byte", async () => {
    if (process.env.WRITE_GOLDEN === "1") {
      await writeFile(goldenPath, serialize(scan.graph));
    }
    expect(serialize(scan.graph)).toBe(await readFile(goldenPath, "utf8"));
  });

  test("gives every node a parent that exists, except Region containers", () => {
    const ids = new Set(scan.graph.nodes.map((node) => node.id));
    for (const node of scan.graph.nodes) {
      if (node.type === "container:region") {
        expect(node.parentId).toBeUndefined();
      } else {
        expect(node.parentId === undefined ? "missing" : ids.has(node.parentId)).toBe(true);
      }
    }
  });

  test("places the ALB, RDS, and EFS at VPC level with attachment edges, and web hosts in their subnets", () => {
    const byId = new Map(scan.graph.nodes.map((node) => [node.id, node]));
    for (const id of [alb, rds, efs]) {
      expect(byId.get(id)?.parentId).toBe(vpc);
      expect(scan.graph.edges.filter((edge) => edge.source === id && edge.kind === "subnet-attachment")).toHaveLength(2);
    }
    expect(byId.get(ec2Arn("instance/i-fixture-egis-web-01"))?.parentId).toBe(ec2Arn("subnet/subnet-fixture-egis-app-a"));
    expect(byId.get(ec2Arn("instance/i-fixture-egis-web-02"))?.parentId).toBe(ec2Arn("subnet/subnet-fixture-egis-app-b"));
  });

  test("draws ALB to target group to both web hosts", () => {
    const targets = (source: string): string[] =>
      scan.graph.edges
        .filter((edge) => edge.source === source && edge.kind === "lb-target")
        .map((edge) => edge.target)
        .sort();
    expect(targets(alb)).toEqual([targetGroup]);
    expect(targets(targetGroup)).toEqual([
      ec2Arn("instance/i-fixture-egis-web-01"),
      ec2Arn("instance/i-fixture-egis-web-02"),
    ]);
  });

  test("records ConnectsTo tags without drawing edges, and draws no security-group edges", () => {
    const portal = scan.graph.nodes.find((node) => node.id === ec2Arn("instance/i-fixture-egis-portal-01"));
    expect(portal?.tags["EGIS.ConnectsTo"]).toBe("egis-portal-content");
    expect(scan.graph.edges.map((edge) => edge.kind).filter((kind) => /connect|security/i.test(kind))).toEqual([]);
  });

  test("names the denied service in the coverage note without raw messages", () => {
    const note = coverageNote(scan.warnings) ?? "";
    expect(note).toContain("es:");
    expect(note).not.toContain("arn:secret");
    expect(scan.warnings.filter((warning) => warning.service !== "es")).toEqual([]);
  });

  test("produces the identical graph from shuffled pages and arrays", async () => {
    for (const mock of mocks.splice(0)) {
      mock.restore();
    }
    const shuffled = await runFixtureScan(shufflePages);
    expect(serialize(shuffled.graph)).toBe(serialize(scan.graph));
  });
});
