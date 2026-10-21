import {
  awsIdentitySchema,
  awsPartitionSchema,
  rulesFilesResponseSchema,
  rulesResponseSchema,
  scanSchema,
  scanWarningSchema,
  type AwsIdentity,
  type AwsPartition,
  type RulesFileEntry,
  type RulesResponse,
  type Scan,
  type ScanWarning,
} from "@aws-diagrammer/shared";
import { z } from "zod";

/** Header that carries the per-scan external ID; never placed in a URL. */
export const externalIdHeader = "X-AWS-External-Id";

export const profileSchema = z
  .object({
    name: z.string().min(1),
    kind: z.enum(["credential-process", "default", "role", "standard"]),
    region: z.string().min(1).optional(),
    supported: z.boolean(),
    unsupportedReason: z.string().min(1).optional(),
  })
  .strict();

export const profilesResponseSchema = z
  .object({
    usingEnvironmentCredentials: z.boolean(),
    profileSelectionEnabled: z.boolean(),
    profiles: z.array(profileSchema),
  })
  .strict();

export const savedTargetSchema = z
  .object({
    label: z.string().min(1),
    profile: z.string().min(1),
    roleArn: z.string().min(1).optional(),
  })
  .strict();

const targetsResponseSchema = z.object({ targets: z.array(savedTargetSchema) }).strict();
const regionsResponseSchema = z.object({ regions: z.array(z.string().min(1)) }).strict();
const jobIdResponseSchema = z.object({ jobId: z.uuid() }).strict();
const chooseRulesResponseSchema = z.object({ accountId: z.string(), id: z.string() }).strict();

export const scanJobSchema = z
  .object({
    jobId: z.uuid(),
    status: z.enum(["queued", "running", "completed", "failed"]),
    accountId: z.string(),
    regions: z.array(z.string()),
    regionProgress: z.array(
      z.object({ region: z.string(), status: z.enum(["pending", "running", "completed", "failed"]) }).strict(),
    ),
    warnings: z.array(scanWarningSchema),
    scanId: z.string().optional(),
    error: z.string().optional(),
  })
  .strict();

const latestScanSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("hit"), scan: scanSchema, warnings: z.array(scanWarningSchema) }).strict(),
  z.object({ status: z.literal("miss"), warnings: z.array(scanWarningSchema) }).strict(),
]);
const errorResponseSchema = z.object({ error: z.string().min(1) });

export type Profile = z.infer<typeof profileSchema>;
export type ProfilesResponse = z.infer<typeof profilesResponseSchema>;
export type SavedTarget = z.infer<typeof savedTargetSchema>;
export type ScanJob = z.infer<typeof scanJobSchema>;
export type LatestScan = Readonly<{ scan: Scan | undefined; warnings: ScanWarning[] }>;
export type StartedScan = Readonly<{ jobId: string; duplicate: boolean }>;

export type ScanStartRequest = Readonly<{
  accountId: string;
  regions: readonly string[];
  profile?: string | undefined;
  roleArn?: string | undefined;
  externalId?: string | undefined;
}>;

export type CredentialSelection = Readonly<{
  region: string;
  profile?: string | undefined;
  roleArn?: string | undefined;
  /** Sent only as a request header and never persisted. */
  externalId?: string | undefined;
}>;

export class ApiError extends Error {
  public constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export type ApiClient = Readonly<{
  getProfiles: () => Promise<ProfilesResponse>;
  getTargets: () => Promise<SavedTarget[]>;
  saveTargets: (targets: readonly SavedTarget[]) => Promise<SavedTarget[]>;
  confirmIdentity: (selection: CredentialSelection) => Promise<AwsIdentity>;
  getRegions: (partition: AwsPartition) => Promise<string[]>;
  startScan: (request: ScanStartRequest) => Promise<StartedScan>;
  getScanJob: (jobId: string) => Promise<ScanJob>;
  getLatestScan: (accountId: string, regions: readonly string[]) => Promise<LatestScan>;
  /** The account's chosen rules file, or the default without an account. */
  getRules: (accountId?: string) => Promise<RulesResponse>;
  getRulesFiles: () => Promise<RulesFileEntry[]>;
  chooseRules: (accountId: string, id: string) => Promise<void>;
}>;

const genericFailure = "The request failed";

/** Reads the server's fixed error text; never echoes request values. */
const failure = async (response: Response): Promise<ApiError> => {
  const body: unknown = await response.json().catch(() => undefined);
  const parsed = errorResponseSchema.safeParse(body);
  return new ApiError(parsed.success ? parsed.data.error : genericFailure, response.status);
};

const query = (values: Readonly<Record<string, string | undefined>>): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") {
      params.set(key, value);
    }
  }
  return params.toString();
};

const externalIdInit = (externalId: string | undefined): { headers?: Record<string, string> } =>
  externalId === undefined || externalId === "" ? {} : { headers: { [externalIdHeader]: externalId } };

/** Same-origin API client; every response is validated at the boundary. */
export const createApiClient = (fetchImpl: Fetch = (input, init) => fetch(input, init)): ApiClient => {
  const call = async <T>(
    path: string,
    schema: z.ZodType<T>,
    init: RequestInit = {},
    acceptStatus: readonly number[] = [],
  ): Promise<Readonly<{ data: T; status: number }>> => {
    let response: Response;
    try {
      response = await fetchImpl(path, { credentials: "same-origin", ...init });
    } catch {
      throw new ApiError("The application server is unreachable", 0);
    }
    if (!response.ok && !acceptStatus.includes(response.status)) {
      throw await failure(response);
    }
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) {
      throw new ApiError("The server returned an unexpected response", response.status);
    }
    return { data: parsed.data, status: response.status };
  };
  const request = async <T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> =>
    (await call(path, schema, init)).data;

  return {
    getProfiles: () => request("/api/profiles", profilesResponseSchema),
    getTargets: async () => (await request("/api/targets", targetsResponseSchema)).targets,
    saveTargets: async (targets) =>
      (
        await request("/api/targets", targetsResponseSchema, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targets }),
        })
      ).targets,
    confirmIdentity: (selection) =>
      request(
        `/api/identity?${query({ region: selection.region, profile: selection.profile, roleArn: selection.roleArn })}`,
        awsIdentitySchema,
        externalIdInit(selection.externalId),
      ),
    getRegions: async (partition) =>
      (await request(`/api/regions?${query({ partition: awsPartitionSchema.parse(partition) })}`, regionsResponseSchema))
        .regions,
    startScan: async ({ externalId, ...body }) => {
      const { data, status } = await call(
        "/api/scans",
        jobIdResponseSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...externalIdInit(externalId).headers },
          body: JSON.stringify(body),
        },
        [409],
      );
      return { jobId: data.jobId, duplicate: status === 409 };
    },
    getScanJob: (jobId) => request(`/api/scans/${encodeURIComponent(jobId)}`, scanJobSchema),
    getLatestScan: async (accountId, regions) => {
      const latest = await request(
        `/api/scans/latest?${query({ accountId, regions: regions.join(",") })}`,
        latestScanSchema,
      );
      return { scan: latest.status === "hit" ? latest.scan : undefined, warnings: latest.warnings };
    },
    getRules: (accountId) =>
      request(accountId === undefined ? "/api/rules" : `/api/rules?${query({ accountId })}`, rulesResponseSchema),
    getRulesFiles: async () => (await request("/api/rules/files", rulesFilesResponseSchema)).files,
    chooseRules: async (accountId, id) => {
      await request(`/api/accounts/${encodeURIComponent(accountId)}/rules`, chooseRulesResponseSchema, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
    },
  };
};
