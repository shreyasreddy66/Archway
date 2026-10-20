import { IAMClient, ListAccountAliasesCommand } from "@aws-sdk/client-iam";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { awsIdentitySchema, type AwsIdentity } from "@aws-diagrammer/shared";
import type { AwsCredentialIdentityProvider } from "@smithy/types";
import { z } from "zod";

import { buildAwsClientConfig, type AwsClientRuntimeConfig } from "./clientConfig.js";
import { resolveCredentialProvider } from "./credentials.js";
import type { EndpointOverrides } from "./endpoints.js";
import { derivePartitionFromCallerArn } from "./partition.js";

type Environment = Readonly<Record<string, string | undefined>>;

export type IdentityRequest = Readonly<{
  region: string;
  profile?: string | undefined;
  roleArn?: string | undefined;
  externalId?: string | undefined;
}>;

type ClientConfig = AwsClientRuntimeConfig & Readonly<{ credentials: AwsCredentialIdentityProvider }>;

export type IdentityDependencies = Readonly<{
  environment: Environment;
  loadOverrides: () => Promise<EndpointOverrides>;
  resolveCredentials: typeof resolveCredentialProvider;
  createStsClient: (config: ClientConfig) => Pick<STSClient, "send">;
  createIamClient: (config: ClientConfig) => Pick<IAMClient, "send">;
}>;

export class IdentityConfirmationError extends Error {
  public constructor() {
    super("Unable to confirm the AWS identity");
    this.name = "IdentityConfirmationError";
  }
}

const callerIdentitySchema = z.object({
  Account: z.string().regex(/^[0-9]{12}$/u),
  Arn: z.string().min(1),
});

const accountAliasesSchema = z.object({
  AccountAliases: z.array(z.string().min(1)).optional(),
});

const optional = <K extends string>(key: K, value: string | undefined) =>
  (value === undefined ? {} : { [key]: value }) as Partial<Record<K, string>>;

/** Best-effort alias: any failure or malformed answer omits it silently. */
const lookupAlias = async (client: Pick<IAMClient, "send">): Promise<string | undefined> => {
  try {
    const output = accountAliasesSchema.parse(await client.send(new ListAccountAliasesCommand({})));
    return output.AccountAliases?.[0];
  } catch {
    return undefined;
  }
};

/**
 * Resolves the requested credential source, calls `GetCallerIdentity`, derives
 * the partition from the caller ARN, and adds the account alias when readable.
 * Every failure surfaces as a sanitized `IdentityConfirmationError`.
 */
export const confirmIdentity = async (
  request: IdentityRequest,
  dependencies: IdentityDependencies,
): Promise<AwsIdentity> => {
  let callerArn: string;
  let accountId: string;
  let credentials: AwsCredentialIdentityProvider;
  let overrides: EndpointOverrides;
  try {
    overrides = await dependencies.loadOverrides();
    credentials = dependencies.resolveCredentials({
      environment: dependencies.environment,
      ...optional("profile", request.profile),
      ...optional("roleArn", request.roleArn),
      ...optional("externalId", request.externalId),
    }).provider;
    const stsConfig = await buildAwsClientConfig({
      environment: dependencies.environment,
      overrides,
      region: request.region,
      service: "sts",
    });
    const sts = dependencies.createStsClient({ ...stsConfig, credentials });
    const caller = callerIdentitySchema.parse(await sts.send(new GetCallerIdentityCommand({})));
    callerArn = caller.Arn;
    accountId = caller.Account;
  } catch {
    throw new IdentityConfirmationError();
  }

  let partition: AwsIdentity["partition"];
  try {
    partition = derivePartitionFromCallerArn(callerArn);
  } catch {
    throw new IdentityConfirmationError();
  }

  const iamConfig = await buildAwsClientConfig({
    environment: dependencies.environment,
    overrides,
    partition,
    region: request.region,
    service: "iam",
  }).catch(() => undefined);
  const alias =
    iamConfig === undefined
      ? undefined
      : await lookupAlias(dependencies.createIamClient({ ...iamConfig, credentials }));

  const parsed = awsIdentitySchema.safeParse({
    accountId,
    principalArn: callerArn,
    partition,
    ...optional("alias", alias),
  });
  if (!parsed.success) {
    throw new IdentityConfirmationError();
  }
  return parsed.data;
};

export const defaultIdentityDependencies = (
  environment: Environment,
  loadOverrides: () => Promise<EndpointOverrides>,
): IdentityDependencies => ({
  environment,
  loadOverrides,
  resolveCredentials: resolveCredentialProvider,
  createStsClient: (config) => new STSClient(config),
  createIamClient: (config) => new IAMClient(config),
});
