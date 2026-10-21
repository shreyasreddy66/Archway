import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  GetBucketLocationCommand,
  GetBucketTaggingCommand,
  ListBucketsCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { allowedAwsCommands, isAllowedAwsCommand } from "../aws/allowedCommands.js";
import { collectS3, s3Collector } from "./s3.js";
import { isolatedClientConfig, loadFixturePages, replayPages, type FixturePage } from "./test/fixtureHarness.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const bucketArn = (name: string): string => `arn:aws-us-gov:s3:::${name}`;
const tokens = { input: "ContinuationToken", output: "ContinuationToken" } as const;

let mock: AwsClientStub<S3Client>;
let fixtures: Record<string, FixturePage[]>;
let tagRegions: string[];

const s3Error = (name: string): Error => Object.assign(new Error(name), { name });

const install = (listPages: readonly FixturePage[]): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked S3 command"));
  replayPages(mock, ListBucketsCommand, { [west]: listPages, [east]: fixtures.empty ?? [] }, tokens);
  mock.on(GetBucketLocationCommand).callsFake((input: { Bucket?: string }) => {
    const page = (fixtures.details ?? []).find((entry) => entry.Bucket === input.Bucket && "LocationConstraint" in entry);
    return { LocationConstraint: page?.LocationConstraint ?? undefined };
  });
  mock.on(GetBucketTaggingCommand).callsFake(async (input: { Bucket?: string }, getClient) => {
    tagRegions.push(await getClient().config.region());
    if (input.Bucket === "fixture-server-objectstore") {
      throw s3Error("NoSuchTagSet");
    }
    if (input.Bucket === "fixture-legacy-default") {
      throw s3Error("AccessDenied");
    }
    const page = (fixtures.details ?? []).find((entry) => entry.Bucket === input.Bucket && "TagSet" in entry);
    return { TagSet: page?.TagSet };
  });
};

beforeEach(async () => {
  fixtures = {
    list: await loadFixturePages("s3/list-buckets.json"),
    details: await loadFixturePages("s3/bucket-details.json"),
    empty: await loadFixturePages("s3/empty.json"),
  };
  tagRegions = [];
  mock = mockClient(S3Client);
  install(fixtures.list ?? []);
});

afterEach(() => {
  mock.restore();
});

const run = (region: string, selectedRegions: readonly string[] = [west]) =>
  collectS3({
    client: new S3Client(isolatedClientConfig(region)),
    clientFor: (bucketRegion) => Promise.resolve(new S3Client(isolatedClientConfig(bucketRegion))),
    context: { partition: "aws-us-gov", accountId: "111122223333", region },
    selectedRegions,
    implicitGlobalRegion: "us-gov-west-1",
  });

describeStandardCollector({
  name: "S3",
  declaration: s3Collector,
  populatedRegion: west,
  emptyRegion: east,
  run: (region) => run(region),
  failFirstOperation: (error) => mock.on(ListBucketsCommand).rejects(error),
  malformFirstOperation: () => mock.on(ListBucketsCommand).callsFake(() => ({ Buckets: [{ BucketRegion: west }] })),
  reorderPages: () => {
    const pages = fixtures.list ?? [];
    install([
      { ...pages[1], ContinuationToken: "reordered-2" },
      { ...pages[0], ContinuationToken: undefined },
    ]);
  },
  invokedActions: () => actionsFromCalls("s3", mock.calls()),
  expectedNodeIds: [
    bucketArn("fixture-legacy-default"),
    bucketArn("fixture-portal-content"),
    bucketArn("fixture-server-objectstore"),
  ],
});

describe("S3 bucket regions and tags", () => {
  test("uses BucketRegion, then GetBucketLocation, then the partition's implicit region", async () => {
    const result = await run(west);
    const byName = new Map(result.nodes.map((node) => [node.name, node]));

    expect(byName.get("fixture-portal-content")?.region).toBe(west);
    expect(byName.get("fixture-server-objectstore")?.region).toBe(west);
    expect(byName.get("fixture-legacy-default")?.region).toBe("us-gov-west-1");
    expect(mock.commandCalls(GetBucketLocationCommand).map((call) => call.args[0].input.Bucket)).toEqual([
      "fixture-legacy-default",
      "fixture-server-objectstore",
    ]);
  });

  test("omits buckets in unselected regions with an informational warning", async () => {
    const result = await run(west);

    expect(result.nodes.some((node) => node.name === "fixture-east-logs")).toBe(false);
    expect(result.warnings).toContainEqual({
      service: "s3",
      code: "outside-regions",
      message: "1 bucket(s) are in regions that were not selected",
    });
    expect((await run(west, [west, east])).nodes.some((node) => node.name === "fixture-east-logs")).toBe(true);
  });

  test("NoSuchTagSet means known-empty tags; AccessDenied means unknown", async () => {
    const result = await run(west);
    const byName = new Map(result.nodes.map((node) => [node.name, node]));

    expect(byName.get("fixture-portal-content")).toMatchObject({
      tags: { Name: "fixture-portal-content", "Fixture.Subsystem": "portal" },
      tagReadState: "known",
      attrs: { createdAt: "2026-01-02T03:04:05.000Z" },
    });
    expect(byName.get("fixture-server-objectstore")).toMatchObject({ tags: {}, tagReadState: "known" });
    expect(byName.get("fixture-legacy-default")).toMatchObject({ tags: {}, tagReadState: "unknown" });
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: "access-denied", service: "s3" }));
  });

  test("reads bucket tags through a client in the bucket's own region", async () => {
    await run(west, [west, east]);
    expect([...new Set(tagRegions)].sort()).toEqual([east, west]);
  });

  test("no object-level command is importable or allowlisted", () => {
    const s3Actions = allowedAwsCommands.filter(({ module }) => module === "@aws-sdk/client-s3").map(({ action }) => action);

    expect(isAllowedAwsCommand("@aws-sdk/client-s3", "GetObjectCommand")).toBe(false);
    expect(isAllowedAwsCommand("@aws-sdk/client-s3", "ListObjectsV2Command")).toBe(false);
    expect(isAllowedAwsCommand("@aws-sdk/client-s3", "HeadObjectCommand")).toBe(false);
    expect([...s3Actions].sort()).toEqual(["s3:GetBucketLocation", "s3:GetBucketTagging", "s3:ListAllMyBuckets"]);
  });
});
