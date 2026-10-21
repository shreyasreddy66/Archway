import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  GetResourcesCommand,
  ResourceGroupsTaggingAPIClient,
} from "@aws-sdk/client-resource-groups-tagging-api";
import type { AwsIdentity, Scan } from "@aws-diagrammer/shared";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { allowedAwsCommands } from "../aws/allowedCommands.js";
import { createScanCache } from "../cache/scanCache.js";
import { createScanJobs, type CollectorUnit, type ScanRequest } from "../scan/runScan.js";
import {
  collectorRegistry,
  collectorUnits,
  declaredActions,
  registryCollectorUnits,
  type CollectorDefinition,
} from "./registry.js";
import { loadEc2RegionFixture, mockEc2Fixtures } from "./test/ec2Mock.js";
import { loadFixturePages, replayPages } from "./test/fixtureHarness.js";

const backendRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const west = "us-gov-west-1";
const east = "us-gov-east-1";
const identity: AwsIdentity = {
  accountId: "111122223333",
  principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
  partition: "aws-us-gov",
};
const request: ScanRequest = { accountId: identity.accountId, regions: [west, east] };

type Deferred = Readonly<{ promise: Promise<void>; resolve: () => void }>;
const deferred = (): Deferred => {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const fake = (
  service: string,
  regionScope: "regional" | "global",
  collect: CollectorDefinition["collect"] = () => Promise.resolve({ nodes: [], edges: [], warnings: [] }),
): CollectorDefinition => ({ service, regionScope, iamActions: [], collect });

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "aws-diagrammer-registry-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("collector registry", () => {
  test("lists every collector, and the policy equals declared plus identity actions", async () => {
    const policy = JSON.parse(await readFile(join(backendRoot, "policies/least-privilege.json"), "utf8")) as {
      Statement: ReadonlyArray<{ Action: readonly string[] }>;
    };
    const policyActions = policy.Statement.flatMap((statement) => statement.Action).sort();
    const allowed: readonly string[] = allowedAwsCommands.map(({ action }) => action);

    expect(collectorRegistry.map((collector) => collector.service)).toEqual(["ec2", "autoscaling", "elasticloadbalancing", "eks", "ecs", "lambda", "rds", "dynamodb", "s3", "elasticfilesystem", "elasticache", "es", "tagging"]);
    expect(declaredActions()).toEqual(policyActions);
    expect(declaredActions().every((action) => allowed.includes(action))).toBe(true);
  });

  test("runs regional collectors once per region and global collectors once", () => {
    const seen: string[] = [];
    const units = collectorUnits(
      [fake("regional-a", "regional"), fake("global-b", "global")],
      identity,
      [west, east],
      (context) => {
        seen.push(context.region);
        return { context, regions: [west, east], clientConfig: () => Promise.reject(new Error("unused")) };
      },
    );

    expect(units.map((unit) => [unit.service, unit.region])).toEqual([
      ["regional-a", west],
      ["regional-a", east],
      ["global-b", undefined],
    ]);
    expect(seen).toEqual([]);
  });
});

describe("registry-driven scans", () => {
  const unitsFrom =
    (registry: readonly CollectorDefinition[]) =>
    (_request: ScanRequest, confirmed: AwsIdentity, regions: readonly string[]): CollectorUnit[] =>
      collectorUnits(registry, confirmed, regions, (context) => ({
        context,
        regions,
        clientConfig: () => Promise.reject(new Error("no clients in this test")),
      }));

  test("never exceeds the concurrency cap across collectors and regions", async () => {
    const gates = new Map<string, Deferred>();
    const entered: string[] = [];
    const startedWaiters: Array<Readonly<{ count: number; gate: Deferred }>> = [];
    // Resolves once `count` units have entered their collector (explicit barrier, no timers).
    const started = (count: number): Promise<void> => {
      if (entered.length >= count) {
        return Promise.resolve();
      }
      const gate = deferred();
      startedWaiters.push({ count, gate });
      return gate.promise;
    };
    let inFlight = 0;
    let peak = 0;
    const waiting = (service: string): CollectorDefinition =>
      fake(service, "regional", async ({ context }) => {
        const key = `${service}@${context.region}`;
        const gate = deferred();
        gates.set(key, gate);
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        entered.push(key);
        for (const waiter of startedWaiters.filter((entry) => entered.length >= entry.count)) {
          waiter.gate.resolve();
        }
        await gate.promise;
        inFlight -= 1;
        return { nodes: [], edges: [], warnings: [] };
      });
    const jobs = createScanJobs({
      confirmIdentity: () => Promise.resolve(identity),
      createCollectorUnits: unitsFrom([waiting("a"), waiting("b")]),
      cache: createScanCache({ root }),
      appVersion: "0.1.0",
      concurrency: 2,
    });
    const { jobId } = jobs.start(request);

    await started(2);
    expect(entered).toHaveLength(2);
    expect(inFlight).toBe(2);
    // Releasing one unit admits exactly one more.
    gates.get(entered[0] ?? "")?.resolve();
    await started(3);
    gates.get(entered[1] ?? "")?.resolve();
    await started(4);
    gates.get(entered[2] ?? "")?.resolve();
    gates.get(entered[3] ?? "")?.resolve();
    const job = await jobs.settled(jobId);

    expect(job?.status).toBe("completed");
    expect(peak).toBe(2);
    expect([...entered].sort()).toEqual(["a@us-gov-east-1", "a@us-gov-west-1", "b@us-gov-east-1", "b@us-gov-west-1"]);
  });

  test("isolates a collector that throws as a warning while others finish", async () => {
    const node = {
      id: "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:vpc/vpc-fixture-a",
      type: "ec2:vpc",
      name: "vpc-fixture-a",
      region: west,
      attachments: [],
      tags: {},
      tagReadState: "unknown" as const,
      attrs: {},
    };
    const jobs = createScanJobs({
      confirmIdentity: () => Promise.resolve(identity),
      createCollectorUnits: unitsFrom([
        fake("boom", "regional", () => Promise.reject(new Error("collector bug"))),
        fake("good", "regional", ({ context }) =>
          Promise.resolve({ nodes: context.region === west ? [node] : [], edges: [], warnings: [] }),
        ),
      ]),
      cache: createScanCache({ root }),
      appVersion: "0.1.0",
    });
    const job = await jobs.settled(jobs.start(request).jobId);
    const scan = await createScanCache({ root }).readLatestScan(identity.accountId, [west, east]);

    expect(job?.status).toBe("completed");
    expect(job?.regionProgress).toEqual([
      { region: east, status: "failed" },
      { region: west, status: "failed" },
    ]);
    expect(job?.warnings.filter((warning) => warning.service === "boom")).toHaveLength(2);
    expect(scan?.graph.nodes.some((entry) => entry.id === node.id)).toBe(true);
  });

  test("applies Tagging API tags to EC2 nodes in the cached scan", async () => {
    const ec2 = mockEc2Fixtures({
      [west]: await loadEc2RegionFixture(west),
      [east]: await loadEc2RegionFixture(east),
    });
    const tagging: AwsClientStub<ResourceGroupsTaggingAPIClient> = mockClient(ResourceGroupsTaggingAPIClient);
    tagging.onAnyCommand().rejects(new Error("unmocked tagging command"));
    replayPages(
      tagging,
      GetResourcesCommand,
      {
        [west]: await loadFixturePages("tagging/us-gov-west-1/get-resources.json"),
        [east]: await loadFixturePages("tagging/us-gov-east-1/empty.json"),
      },
      { input: "PaginationToken", output: "PaginationToken" },
    );
    try {
      const jobs = createScanJobs({
        confirmIdentity: () => Promise.resolve(identity),
        createCollectorUnits: registryCollectorUnits({
          // Only the collectors mocked in this test, so nothing can reach the network.
          registry: collectorRegistry.filter((collector) => ["ec2", "tagging"].includes(collector.service)),
          environment: {},
          loadOverrides: () => Promise.resolve({}),
          resolveCredentials: () => ({
            baseSource: "profile",
            source: "profile",
            provider: () => Promise.resolve({ accessKeyId: "fixture-key", secretAccessKey: "fixture-secret" }),
          }),
        }),
        cache: createScanCache({ root }),
        appVersion: "0.1.0",
      });
      const job = await jobs.settled(jobs.start(request).jobId);
      const scan: Scan | undefined = await createScanCache({ root }).readLatestScan(identity.accountId, [west, east]);
      const byId = new Map(scan?.graph.nodes.map((node) => [node.id, node]));
      const arn = (resource: string): string => `arn:aws-us-gov:ec2:${west}:111122223333:${resource}`;

      expect(job?.status).toBe("completed");
      expect(byId.get(arn("vpc/vpc-fixture-a"))?.tags).toEqual({
        "Fixture.Subsystem": "portal",
        Name: "fixture-vpc-a",
        Owner: "fixture-team",
      });
      expect(byId.get(arn("subnet/subnet-fixture-a3"))).toMatchObject({
        name: "subnet-fixture-a3",
        tags: { Name: "fixture-private-b" },
        tagReadState: "known",
      });
      expect(byId.get(arn("vpc/vpc-fixture-b"))).toMatchObject({ tags: {}, tagReadState: "known" });
      expect(tagging.commandCalls(GetResourcesCommand).length).toBeGreaterThanOrEqual(3);
    } finally {
      ec2.restore();
      tagging.restore();
    }
  });
});
