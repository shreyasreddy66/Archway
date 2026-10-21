import { randomUUID } from "node:crypto";

import { EC2Client } from "@aws-sdk/client-ec2";
import type { AwsIdentity, CollectorResult, Scan, ScanWarning } from "@aws-diagrammer/shared";

import { buildAwsClientConfig, type AwsClientRuntimeConfig } from "../aws/clientConfig.js";
import { resolveCredentialProvider } from "../aws/credentials.js";
import type { EndpointOverrides } from "../aws/endpoints.js";
import type { IdentityRequest } from "../aws/identity.js";
import { regionSetKey, type ScanCache } from "../cache/scanCache.js";
import { applyTags, type RegionTags } from "../collectors/common/tags.js";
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

/** Output of one collector for one region (or once, for a global collector). */
export type CollectorUnitResult = CollectorResult & Readonly<{ regionTags?: RegionTags }>;

/** One schedulable piece of a scan: a collector in a region, or a global collector. */
export type CollectorUnit = Readonly<{
  service: string;
  /** Undefined for global collectors, which do not drive region progress. */
  region: string | undefined;
  run: () => Promise<CollectorUnitResult>;
}>;

export type ScanRunnerDependencies = Readonly<{
  confirmIdentity: (request: IdentityRequest) => Promise<AwsIdentity>;
  /**
   * Builds the scan's work units for a confirmed identity. Either a list of
   * (collector, region) units, or (Milestone 1 form) one collector per region.
   */
  createCollectorUnits?: (
    request: ScanRequest,
    identity: AwsIdentity,
    regions: readonly string[],
  ) => readonly CollectorUnit[];
  createRegionCollector?: (request: ScanRequest, identity: AwsIdentity) => CollectRegion;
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

const unitFailure = (service: string, region: string | undefined): ScanWarning => ({
  service,
  ...(region === undefined ? {} : { region }),
  code: "region-failed",
  message: region === undefined ? `Collection failed for ${service}` : `Collection failed in ${region}`,
});

const regionUnits = (collect: CollectRegion, regions: readonly string[]): CollectorUnit[] =>
  regions.map((region) => ({ service: "ec2", region, run: () => collect(region) }));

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

    let units: readonly CollectorUnit[];
    try {
      if (dependencies.createCollectorUnits !== undefined) {
        units = dependencies.createCollectorUnits(request, identity, regions);
      } else if (dependencies.createRegionCollector !== undefined) {
        units = regionUnits(dependencies.createRegionCollector(request, identity), regions);
      } else {
        throw new Error("no collectors configured");
      }
    } catch {
      fail(jobId, "Unable to prepare AWS clients");
      return;
    }
    const pending = new Map<string, number>();
    const regionFailed = new Set<string>();
    for (const unit of units) {
      if (unit.region !== undefined) {
        pending.set(unit.region, (pending.get(unit.region) ?? 0) + 1);
      }
    }
    const finishUnit = (region: string | undefined, failed: boolean): void => {
      if (region === undefined) {
        return;
      }
      if (failed) {
        regionFailed.add(region);
      }
      const remaining = (pending.get(region) ?? 1) - 1;
      pending.set(region, remaining);
      if (remaining === 0) {
        setRegion(jobId, region, regionFailed.has(region) ? "failed" : "completed");
      }
    };
    const unitResults = await mapWithConcurrency(
      units,
      dependencies.concurrency ?? defaultRegionConcurrency,
      async (unit): Promise<CollectorUnitResult> => {
        if (unit.region !== undefined) {
          setRegion(jobId, unit.region, "running");
        }
        try {
          const result = await unit.run();
          update(jobId, (job) => ({ ...job, warnings: [...job.warnings, ...result.warnings] }));
          finishUnit(unit.region, false);
          return result;
        } catch {
          const warning = unitFailure(unit.service, unit.region);
          update(jobId, (job) => ({ ...job, warnings: [...job.warnings, warning] }));
          finishUnit(unit.region, true);
          return { nodes: [], edges: [], warnings: [warning] };
        }
      },
    );
    const regionTags = unitResults.flatMap((result) => (result.regionTags === undefined ? [] : [result.regionTags]));
    const results: CollectorResult[] = unitResults.map((result) => ({
      nodes: applyTags(result.nodes, regionTags),
      edges: result.edges,
      warnings: result.warnings,
      ...(result.securityGroups === undefined ? {} : { securityGroups: result.securityGroups }),
    }));

    try {
      const { graph, warnings, securityGroups } = buildNetworkGraph({ partition: identity.partition, regions, results });
      const scan: Scan = {
        schemaVersion: 1,
        scanId: createId(),
        scannedAt: now().toISOString(),
        appVersion: dependencies.appVersion,
        identity,
        regions: [...regions],
        graph,
        warnings,
        ...(securityGroups.length === 0 ? {} : { securityGroups }),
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
