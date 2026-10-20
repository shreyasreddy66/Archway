import { randomUUID } from "node:crypto";

import { EC2Client } from "@aws-sdk/client-ec2";
import type { AwsIdentity, CollectorResult, Scan, ScanWarning } from "@aws-diagrammer/shared";

import { buildAwsClientConfig, type AwsClientRuntimeConfig } from "../aws/clientConfig.js";
import { resolveCredentialProvider } from "../aws/credentials.js";
import type { EndpointOverrides } from "../aws/endpoints.js";
import type { IdentityRequest } from "../aws/identity.js";
import { regionSetKey, type ScanCache } from "../cache/scanCache.js";
import { collectEc2Region } from "../collectors/ec2.js";
import { buildNetworkGraph } from "../graph/buildNetworkGraph.js";

export const defaultRegionConcurrency = 8;

export type ScanRequest = Readonly<{
  /** The account the user confirmed; the scan fails if identity differs. */
  accountId: string;
  regions: readonly string[];
  profile?: string | undefined;
  roleArn?: string | undefined;
  externalId?: string | undefined;
}>;

export type ScanJobStatus = "queued" | "running" | "completed" | "failed";
export type RegionStatus = "pending" | "running" | "completed" | "failed";

export type ScanJob = Readonly<{
  jobId: string;
  status: ScanJobStatus;
  accountId: string;
  regions: readonly string[];
  regionProgress: ReadonlyArray<Readonly<{ region: string; status: RegionStatus }>>;
  warnings: readonly ScanWarning[];
  scanId?: string;
  error?: string;
}>;

export type CollectRegion = (region: string) => Promise<CollectorResult>;

export type ScanRunnerDependencies = Readonly<{
  confirmIdentity: (request: IdentityRequest) => Promise<AwsIdentity>;
  /** Builds the per-region collector for a confirmed identity. */
  createRegionCollector: (request: ScanRequest, identity: AwsIdentity) => CollectRegion;
  cache: Pick<ScanCache, "writeScan">;
  appVersion: string;
  concurrency?: number;
  createId?: () => string;
  now?: () => Date;
}>;

/** Runs `task` over `items` with at most `limit` in flight, preserving result order. */
export const mapWithConcurrency = async <T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
};

type Ec2ClientConfig = AwsClientRuntimeConfig &
  Readonly<{ credentials: ReturnType<typeof resolveCredentialProvider>["provider"] }>;

export type Ec2RegionCollectorDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  loadOverrides: () => Promise<EndpointOverrides>;
  resolveCredentials?: typeof resolveCredentialProvider;
  createEc2Client?: (config: Ec2ClientConfig) => EC2Client;
}>;

/** Production collector: partition-aware, adaptive-retry EC2 clients per region. */
export const ec2RegionCollectorFactory =
  (dependencies: Ec2RegionCollectorDependencies) =>
  (request: ScanRequest, identity: AwsIdentity): CollectRegion => {
    const resolveCredentials = dependencies.resolveCredentials ?? resolveCredentialProvider;
    const createEc2Client = dependencies.createEc2Client ?? ((config) => new EC2Client(config));
    const { provider } = resolveCredentials({
      environment: dependencies.environment,
      ...(request.profile === undefined ? {} : { profile: request.profile }),
      ...(request.roleArn === undefined ? {} : { roleArn: request.roleArn }),
      ...(request.externalId === undefined ? {} : { externalId: request.externalId }),
    });
    return async (region) => {
      const config = await buildAwsClientConfig({
        environment: dependencies.environment,
        overrides: await dependencies.loadOverrides(),
        partition: identity.partition,
        region,
        service: "ec2",
      });
      return collectEc2Region(createEc2Client({ ...config, credentials: provider }), {
        partition: identity.partition,
        accountId: identity.accountId,
        region,
      });
    };
  };

export type StartResult = Readonly<{ jobId: string; duplicate: boolean }>;

export type ScanJobs = Readonly<{
  start: (request: ScanRequest) => StartResult;
  get: (jobId: string) => ScanJob | undefined;
  /** Resolves when the job finishes; for orchestration and tests. */
  settled: (jobId: string) => Promise<ScanJob | undefined>;
}>;

const regionFailure = (region: string): ScanWarning => ({
  service: "ec2",
  region,
  code: "region-failed",
  message: `Collection failed in ${region}`,
});

/**
 * In-memory scan jobs. One active job per account-plus-region-set; a duplicate
 * start returns the active job. There is no cancellation in Milestone 1.
 */
export const createScanJobs = (dependencies: ScanRunnerDependencies): ScanJobs => {
  const createId = dependencies.createId ?? randomUUID;
  const now = dependencies.now ?? (() => new Date());
  const jobs = new Map<string, ScanJob>();
  const completions = new Map<string, Promise<void>>();
  const activeByTarget = new Map<string, string>();

  const update = (jobId: string, change: (job: ScanJob) => ScanJob): void => {
    const job = jobs.get(jobId);
    if (job !== undefined) {
      jobs.set(jobId, change(job));
    }
  };

  const setRegion = (jobId: string, region: string, status: RegionStatus): void =>
    update(jobId, (job) => ({
      ...job,
      regionProgress: job.regionProgress.map((entry) => (entry.region === region ? { region, status } : entry)),
    }));

  const fail = (jobId: string, error: string): void =>
    update(jobId, (job) => ({ ...job, status: "failed", error }));

  const run = async (jobId: string, request: ScanRequest, regions: readonly string[]): Promise<void> => {
    update(jobId, (job) => ({ ...job, status: "running" }));
    let identity: AwsIdentity;
    try {
      identity = await dependencies.confirmIdentity({
        region: regions[0] ?? "",
        profile: request.profile,
        roleArn: request.roleArn,
        externalId: request.externalId,
      });
    } catch {
      fail(jobId, "Unable to confirm the AWS identity");
      return;
    }
    if (identity.accountId !== request.accountId) {
      fail(jobId, "The confirmed account does not match the requested account");
      return;
    }

    let collectRegion: CollectRegion;
    try {
      collectRegion = dependencies.createRegionCollector(request, identity);
    } catch {
      fail(jobId, "Unable to prepare AWS clients");
      return;
    }
    const results = await mapWithConcurrency(
      regions,
      dependencies.concurrency ?? defaultRegionConcurrency,
      async (region): Promise<CollectorResult> => {
        setRegion(jobId, region, "running");
        try {
          const result = await collectRegion(region);
          setRegion(jobId, region, "completed");
          update(jobId, (job) => ({ ...job, warnings: [...job.warnings, ...result.warnings] }));
          return result;
        } catch {
          setRegion(jobId, region, "failed");
          const warning = regionFailure(region);
          update(jobId, (job) => ({ ...job, warnings: [...job.warnings, warning] }));
          return { nodes: [], edges: [], warnings: [warning] };
        }
      },
    );

    try {
      const { graph, warnings } = buildNetworkGraph({ partition: identity.partition, regions, results });
      const scan: Scan = {
        schemaVersion: 1,
        scanId: createId(),
        scannedAt: now().toISOString(),
        appVersion: dependencies.appVersion,
        identity,
        regions: [...regions],
        graph,
        warnings,
      };
      await dependencies.cache.writeScan(scan);
      update(jobId, (job) => ({ ...job, status: "completed", scanId: scan.scanId, warnings }));
    } catch {
      fail(jobId, "Unable to build or cache the scan");
    }
  };

  return {
    start: (request) => {
      const regions = regionSetKey(request.regions).split("+");
      const target = `${request.accountId}/${regions.join("+")}`;
      const active = activeByTarget.get(target);
      if (active !== undefined) {
        return { jobId: active, duplicate: true };
      }
      const jobId = createId();
      jobs.set(jobId, {
        jobId,
        status: "queued",
        accountId: request.accountId,
        regions,
        regionProgress: regions.map((region) => ({ region, status: "pending" })),
        warnings: [],
      });
      activeByTarget.set(target, jobId);
      completions.set(
        jobId,
        Promise.resolve()
          .then(() => run(jobId, request, regions))
          .catch(() => fail(jobId, "The scan failed"))
          .finally(() => activeByTarget.delete(target)),
      );
      return { jobId, duplicate: false };
    },
    get: (jobId) => jobs.get(jobId),
    settled: async (jobId) => {
      await completions.get(jobId);
      return jobs.get(jobId);
    },
  };
};
