import { awsIdentitySchema, type AwsIdentity } from "@aws-diagrammer/shared";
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
const errorResponseSchema = z.object({ error: z.string().min(1) });

export type Profile = z.infer<typeof profileSchema>;
export type ProfilesResponse = z.infer<typeof profilesResponseSchema>;
export type SavedTarget = z.infer<typeof savedTargetSchema>;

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

/** Same-origin API client; every response is validated at the boundary. */
export const createApiClient = (fetchImpl: Fetch = (input, init) => fetch(input, init)): ApiClient => {
  const request = async <T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> => {
    let response: Response;
    try {
      response = await fetchImpl(path, { credentials: "same-origin", ...init });
    } catch {
      throw new ApiError("The application server is unreachable", 0);
    }
    if (!response.ok) {
      throw await failure(response);
    }
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) {
      throw new ApiError("The server returned an unexpected response", response.status);
    }
    return parsed.data;
  };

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
        selection.externalId === undefined || selection.externalId === ""
          ? {}
          : { headers: { [externalIdHeader]: selection.externalId } },
      ),
  };
};
