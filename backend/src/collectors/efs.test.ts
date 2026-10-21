import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  DescribeFileSystemsCommand,
  DescribeMountTargetSecurityGroupsCommand,
  DescribeMountTargetsCommand,
  EFSClient,
} from "@aws-sdk/client-efs";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { collectEfsRegion, efsCollector } from "./efs.js";
import { isolatedClientConfig, loadFixturePages, replayPages, type FixturePage } from "./test/fixtureHarness.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333" } as const;
const fsArn = (id: string): string => `arn:aws-us-gov:elasticfilesystem:${west}:111122223333:file-system/${id}`;
const markers = { input: "Marker", output: "NextMarker" } as const;

let mock: AwsClientStub<EFSClient>;
let fixtures: Record<string, FixturePage[]>;

const install = (fileSystemPages: readonly FixturePage[]): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked EFS command"));
  replayPages(mock, DescribeFileSystemsCommand, { [west]: fileSystemPages, [east]: fixtures.empty ?? [] }, markers);
  mock.on(DescribeMountTargetsCommand).callsFake((input: { FileSystemId?: string }) => ({
    MountTargets: structuredClone((fixtures.mounts ?? []).find((page) => page.FileSystemId === input.FileSystemId)?.MountTargets ?? []),
  }));
  mock
    .on(DescribeMountTargetSecurityGroupsCommand)
    .callsFake((input: { MountTargetId?: string }) => ({ SecurityGroups: [`sg-${String(input.MountTargetId)}`] }));
};

beforeEach(async () => {
  fixtures = {
    fileSystems: await loadFixturePages("efs/us-gov-west-1/file-systems.json"),
    mounts: await loadFixturePages("efs/us-gov-west-1/mount-targets.json"),
    empty: await loadFixturePages("efs/us-gov-east-1/empty.json"),
  };
  mock = mockClient(EFSClient);
  install(fixtures.fileSystems ?? []);
});

afterEach(() => {
  mock.restore();
});

const run = (region: string) => collectEfsRegion(new EFSClient(isolatedClientConfig(region)), { ...context, region });

describeStandardCollector({
  name: "EFS",
  declaration: efsCollector,
  populatedRegion: west,
  emptyRegion: east,
  run,
  failFirstOperation: (error) => mock.on(DescribeFileSystemsCommand).rejects(error),
  malformFirstOperation: () => mock.on(DescribeFileSystemsCommand).callsFake(() => ({ FileSystems: [{ Name: "x" }] })),
  reorderPages: () => {
    const pages = fixtures.fileSystems ?? [];
    install([
      { ...pages[1], NextMarker: "reordered-2" },
      { ...pages[0], NextMarker: undefined },
    ]);
  },
  invokedActions: () => actionsFromCalls("elasticfilesystem", mock.calls()),
  expectedNodeIds: [fsArn("fs-fixture-arcgis"), fsArn("fs-fixture-scratch")],
});

describe("EFS details", () => {
  test("mount targets in several AZs yield one file system with one subnet per mount target", async () => {
    const result = await run(west);
    const shared = result.nodes.find((node) => node.id === fsArn("fs-fixture-arcgis"));

    expect(result.nodes.filter((node) => node.id === fsArn("fs-fixture-arcgis"))).toHaveLength(1);
    expect(shared).toMatchObject({
      type: "efs:file-system",
      name: "fixture-arcgis-shared",
      attrs: {
        encrypted: true,
        vpcId: "vpc-fixture-a",
        subnetIds: ["subnet-fixture-a2", "subnet-fixture-a3"],
        securityGroupIds: ["sg-fsmt-fixture-arcgis-a", "sg-fsmt-fixture-arcgis-b"],
        mountTargets: [
          { mountTargetId: "fsmt-fixture-arcgis-a", subnetId: "subnet-fixture-a2", availabilityZone: "us-gov-west-1a" },
          { mountTargetId: "fsmt-fixture-arcgis-b", subnetId: "subnet-fixture-a3", availabilityZone: "us-gov-west-1b" },
        ],
      },
    });
  });

  test("an unnamed file system falls back to its ID with known-empty tags", async () => {
    const scratch = (await run(west)).nodes.find((node) => node.id === fsArn("fs-fixture-scratch"));
    expect(scratch).toMatchObject({ name: "fs-fixture-scratch", tags: {}, tagReadState: "known" });
  });

  test("a denied mount-target read keeps the file system with unknown placement", async () => {
    mock.on(DescribeMountTargetsCommand).rejects(Object.assign(new Error("x"), { name: "AccessDenied" }));
    const result = await run(west);

    expect(result.nodes).toHaveLength(2);
    expect(result.nodes[0]?.attrs).toMatchObject({ mountTargetsKnown: false, subnetIds: [] });
    expect(result.warnings.every((warning) => warning.code === "access-denied")).toBe(true);
  });
});

describe("efs created dates", () => {
  test("records createdAt as an ISO string from the response (decision E6)", async () => {
    const { nodes } = await run(west);
    for (const type of ["efs:file-system"]) {
      const created = nodes.filter((node) => node.type === type).map((node) => node.attrs.createdAt);
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((value) => typeof value === "string" && /^2026-\d{2}-\d{2}T08:00:00\.000Z$/u.test(value))).toBe(true);
    }
  });
});
