import { afterEach, beforeEach, describe, expect, jest, test } from "@jest/globals";
import { EC2Client } from "@aws-sdk/client-ec2";
import type { AwsIdentity, CollectorResult } from "@aws-diagrammer/shared";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createScanCache } from "../cache/scanCache.js";
import { loadEc2RegionFixture, mockEc2Fixtures } from "../collectors/test/ec2Mock.js";
import {
  createScanJobs,
  ec2RegionCollectorFactory,
  mapWithConcurrency,
  type CollectRegion,
  type ScanRequest,
  type ScanRunnerDependencies,
} from "./runScan.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const identity: AwsIdentity = {
  accountId: "111122223333",
  principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
  partition: "aws-us-gov",
};
const secretValues = ["fixture-external-id-value", "fixture-secret-key", "fixture-access-key"];
const request: ScanRequest = {
  accountId: identity.accountId,
  regions: [west, east],
  profile: "gov",
  roleArn: "arn:aws-us-gov:iam::111122223333:role/ExampleRole",
  externalId: "fixture-external-id-value",
};

type Deferred = Readonly<{ promise: Promise<void>; resolve: () => void }>;
const deferred = (): Deferred => {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

let root: string;
let ids: number;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "aws-diagrammer-run-"));
  ids = 0;
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const nextId = (): string => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;

const fixtureEc2Collector = async () => {
  const mock = mockEc2Fixtures({
    [west]: await loadEc2RegionFixture(west),
    [east]: await loadEc2RegionFixture(east),
  });
  const clientConfigs: Array<Record<string, unknown>> = [];
  const factory = ec2RegionCollectorFactory({
    environment: {},
    loadOverrides: () => Promise.resolve({}),
    resolveCredentials: () => ({
      baseSource: "profile",
      source: "assume-role",
      provider: () => Promise.resolve({ accessKeyId: "fixture-access-key", secretAccessKey: "fixture-secret-key" }),
    }),
    createEc2Client: (config) => {
      clientConfigs.push({ region: config.region, retryMode: config.retryMode });
      return new EC2Client({
        ...config,
        maxAttempts: 1,
        requestHandler: { handle: () => Promise.reject(new Error("network disabled")) },
      });
    },
  });
  return { mock, clientConfigs, factory };
};

const runnerDependencies = (overrides: Partial<ScanRunnerDependencies>): ScanRunnerDependencies => ({
  confirmIdentity: () => Promise.resolve(identity),
  createRegionCollector: () => () => Promise.resolve({ nodes: [], edges: [], warnings: [] }),
  cache: createScanCache({ root }),
  appVersion: "0.1.0",
  createId: nextId,
  now: () => new Date("2026-10-20T16:00:00.000Z"),
  ...overrides,
});

describe("mapWithConcurrency", () => {
  test("never exceeds the cap and preserves order", async () => {
    let inFlight = 0;
    let peak = 0;
    const gates = [deferred(), deferred(), deferred()];
    const started: number[] = [];
    const run = mapWithConcurrency([0, 1, 2], 2, async (index) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      started.push(index);
      await gates[index]?.promise;
      inFlight -= 1;
      return index * 10;
    });
    await Promise.resolve();
    expect(started).toEqual([0, 1]);
    gates[1]?.resolve();
    gates[0]?.resolve();
    gates[2]?.resolve();
    await expect(run).resolves.toEqual([0, 10, 20]);
    expect(peak).toBe(2);
  });
});

describe("scan orchestration", () => {
  test("runs two fixture regions with the concurrency cap and adaptive retry", async () => {
    const { mock, clientConfigs, factory } = await fixtureEc2Collector();
    try {
      let inFlight = 0;
      let peak = 0;
      const jobs = createScanJobs(
        runnerDependencies({
          concurrency: 1,
          createRegionCollector: (scanRequest, confirmed) => {
            const collect = factory(scanRequest, confirmed);
            return async (region) => {
              inFlight += 1;
              peak = Math.max(peak, inFlight);
              try {
                return await collect(region);
              } finally {
                inFlight -= 1;
              }
            };
          },
        }),
      );
      const { jobId } = jobs.start(request);
      const job = await jobs.settled(jobId);
      const cache = createScanCache({ root });
      const scan = await cache.readLatestScan(identity.accountId, [west, east]);

      expect(job?.status).toBe("completed");
      expect(job?.regionProgress).toEqual([
        { region: east, status: "completed" },
        { region: west, status: "completed" },
      ]);
      expect(peak).toBe(1);
      expect(clientConfigs).toEqual([
        { region: east, retryMode: "adaptive" },
        { region: west, retryMode: "adaptive" },
      ]);
      expect(scan?.scanId).toBe(job?.scanId);
      expect(scan?.regions).toEqual([east, west]);
      expect(scan?.graph.nodes.some((node) => node.id === "region:aws-us-gov:us-gov-east-1")).toBe(true);
      expect(scan?.graph.nodes.some((node) => node.type === "ec2:vpc-endpoint")).toBe(true);
    } finally {
      mock.restore();
    }
  });

  test("returns and caches a usable partial graph when one region fails", async () => {
    const collect: CollectRegion = (region) =>
      region === east
        ? Promise.reject(new Error(`boom ${secretValues[0] ?? ""}`))
        : Promise.resolve<CollectorResult>({
            nodes: [
              {
                id: "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:vpc/vpc-fixture-a",
                type: "ec2:vpc",
                name: "vpc-fixture-a",
                region: west,
                attachments: [],
                tags: {},
                tagReadState: "unknown",
                attrs: {},
              },
            ],
            edges: [],
            warnings: [],
          });
    const jobs = createScanJobs(runnerDependencies({ createRegionCollector: () => collect }));
    const job = await jobs.settled(jobs.start(request).jobId);
    const scan = await createScanCache({ root }).readLatestScan(identity.accountId, [west, east]);

    expect(job?.status).toBe("completed");
    expect(job?.regionProgress).toContainEqual({ region: east, status: "failed" });
    expect(job?.warnings).toEqual([expect.objectContaining({ region: east, code: "region-failed" })]);
    expect(scan?.graph.nodes.some((node) => node.type === "ec2:vpc")).toBe(true);
    expect(scan?.warnings).toEqual(job?.warnings);
  });

  test("rejects an account mismatch after identity confirmation", async () => {
    let collected = false;
    const jobs = createScanJobs(
      runnerDependencies({
        confirmIdentity: () => Promise.resolve({ ...identity, accountId: "123456789012" }),
        createRegionCollector: () => {
          collected = true;
          return () => Promise.resolve({ nodes: [], edges: [], warnings: [] });
        },
      }),
    );
    const job = await jobs.settled(jobs.start(request).jobId);

    expect(job).toMatchObject({ status: "failed", error: "The confirmed account does not match the requested account" });
    expect(collected).toBe(false);
    expect(await readdir(root)).toEqual([]);
  });

  test("reports queued, running, and completed status with per-region progress", async () => {
    const gate = deferred();
    const entered = deferred();
    const jobs = createScanJobs(
      runnerDependencies({
        createRegionCollector: () => async () => {
          entered.resolve();
          await gate.promise;
          return { nodes: [], edges: [], warnings: [] };
        },
      }),
    );
    const { jobId } = jobs.start({ ...request, regions: [west] });

    expect(jobs.get(jobId)?.status).toBe("queued");
    await entered.promise;
    expect(jobs.get(jobId)).toMatchObject({ status: "running", regionProgress: [{ region: west, status: "running" }] });
    gate.resolve();
    expect((await jobs.settled(jobId))?.status).toBe("completed");
  });

  test("returns the existing job for a duplicate concurrent target and frees it afterwards", async () => {
    const gate = deferred();
    const jobs = createScanJobs(
      runnerDependencies({
        createRegionCollector: () => async () => {
          await gate.promise;
          return { nodes: [], edges: [], warnings: [] };
        },
      }),
    );
    const first = jobs.start(request);
    const duplicate = jobs.start({ ...request, regions: [east, west, west] });
    const other = jobs.start({ ...request, regions: [west] });

    expect(duplicate).toEqual({ jobId: first.jobId, duplicate: true });
    expect(other.duplicate).toBe(false);
    gate.resolve();
    await jobs.settled(first.jobId);
    await jobs.settled(other.jobId);
    const again = jobs.start(request);
    expect(again.duplicate).toBe(false);
    await jobs.settled(again.jobId);
  });

  test("keeps credential and provider input out of jobs, warnings, logs, and the cache", async () => {
    const { mock, factory } = await fixtureEc2Collector();
    const written: string[] = [];
    const capture = (chunk: string | Uint8Array): boolean => {
      written.push(String(chunk));
      return true;
    };
    const stdout = jest.spyOn(process.stdout, "write").mockImplementation(capture);
    const stderr = jest.spyOn(process.stderr, "write").mockImplementation(capture);
    try {
      const jobs = createScanJobs(runnerDependencies({ createRegionCollector: factory }));
      const job = await jobs.settled(jobs.start(request).jobId);
      const directory = join(root, identity.accountId, `${east}+${west}`);
      const cached = await Promise.all(
        (await readdir(directory)).map((name) => readFile(join(directory, name), "utf8")),
      );
      const everything = [JSON.stringify(job), ...cached, ...written].join("\n");

      expect(job?.status).toBe("completed");
      for (const secret of [...secretValues, "ExampleRole\",\"profile", "\"gov\""]) {
        expect(everything).not.toContain(secret);
      }
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
      mock.restore();
    }
  });
});
