import { defaultProvider } from "@aws-sdk/credential-provider-node";
import {
  fromEnv,
  fromIni,
  fromTemporaryCredentials,
} from "@aws-sdk/credential-providers";
import type {
  AwsCredentialIdentity,
  AwsCredentialIdentityProvider,
} from "@smithy/types";

type Environment = Readonly<Record<string, string | undefined>>;

type AssumeRoleInput = Readonly<{
  externalId?: string;
  roleArn: string;
  sourceCredentials: AwsCredentialIdentityProvider;
}>;

type CredentialDependencies = Readonly<{
  assumeRoleProvider: (input: AssumeRoleInput) => AwsCredentialIdentityProvider;
  defaultProvider: () => AwsCredentialIdentityProvider;
  environmentProvider: () => AwsCredentialIdentityProvider;
  profileProvider: (profile: string) => AwsCredentialIdentityProvider;
}>;

export type CredentialSource =
  | "default"
  | "environment"
  | "profile"
  | "assume-role";

export type ResolvedCredentialProvider = Readonly<{
  baseSource: Exclude<CredentialSource, "assume-role">;
  provider: AwsCredentialIdentityProvider;
  source: CredentialSource;
}>;

export class CredentialResolutionError extends Error {
  public constructor() {
    super("Unable to resolve AWS credentials");
    this.name = "CredentialResolutionError";
  }
}

const hasValue = (value: string | undefined): boolean =>
  value !== undefined && value.trim() !== "";

export const hasAwsCredentialEnvironment = (environment: Environment): boolean =>
  [
    environment.AWS_ACCESS_KEY_ID,
    environment.AWS_SECRET_ACCESS_KEY,
    environment.AWS_SESSION_TOKEN,
  ].some(hasValue);

const defaultDependencies: CredentialDependencies = {
  assumeRoleProvider: ({ externalId, roleArn, sourceCredentials }) =>
    fromTemporaryCredentials({
      masterCredentials: sourceCredentials,
      params: {
        RoleArn: roleArn,
        RoleSessionName: "aws-architecture-diagrammer",
        ...(externalId === undefined ? {} : { ExternalId: externalId }),
      },
    }),
  defaultProvider,
  environmentProvider: fromEnv,
  profileProvider: (profile) => fromIni({ profile }),
};

const sanitizeProvider = (
  provider: AwsCredentialIdentityProvider,
): AwsCredentialIdentityProvider => async (): Promise<AwsCredentialIdentity> => {
  try {
    return await provider();
  } catch {
    throw new CredentialResolutionError();
  }
};

export const resolveCredentialProvider = (
  input: Readonly<{
    environment: Environment;
    externalId?: string;
    profile?: string;
    roleArn?: string;
  }>,
  dependencies: CredentialDependencies = defaultDependencies,
): ResolvedCredentialProvider => {
  let baseProvider: AwsCredentialIdentityProvider;
  let baseSource: Exclude<CredentialSource, "assume-role">;

  if (hasAwsCredentialEnvironment(input.environment)) {
    baseProvider = dependencies.environmentProvider();
    baseSource = "environment";
  } else if (hasValue(input.profile)) {
    baseProvider = dependencies.profileProvider(input.profile?.trim() ?? "");
    baseSource = "profile";
  } else {
    baseProvider = dependencies.defaultProvider();
    baseSource = "default";
  }

  if (!hasValue(input.roleArn)) {
    return {
      baseSource,
      provider: sanitizeProvider(baseProvider),
      source: baseSource,
    };
  }

  const assumeRoleInput: {
    externalId?: string;
    roleArn: string;
    sourceCredentials: AwsCredentialIdentityProvider;
  } = {
    roleArn: input.roleArn?.trim() ?? "",
    sourceCredentials: baseProvider,
  };
  const externalId = input.externalId?.trim();
  if (externalId !== undefined && externalId !== "") {
    assumeRoleInput.externalId = externalId;
  }
  const assumedProvider = dependencies.assumeRoleProvider(assumeRoleInput);

  return {
    baseSource,
    provider: sanitizeProvider(assumedProvider),
    source: "assume-role",
  };
};
