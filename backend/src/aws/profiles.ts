import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { hasAwsCredentialEnvironment } from "./credentials.js";

type Environment = Readonly<Record<string, string | undefined>>;
type ReadTextFile = (path: string, encoding: "utf8") => Promise<string>;

export type ProfileKind = "credential-process" | "default" | "role" | "standard";

export type ProfileMetadata = Readonly<{
  kind: ProfileKind;
  name: string;
  region?: string;
  supported: boolean;
  unsupportedReason?: string;
}>;

export type ProfileCatalog = Readonly<{
  profiles: readonly ProfileMetadata[];
  usingEnvironmentCredentials: boolean;
}>;

type ProfileFields = Record<string, string>;

const profileSectionName = (section: string): string | undefined => {
  if (section === "default") {
    return "default";
  }
  if (section.startsWith("profile ")) {
    const name = section.slice("profile ".length).trim();
    return name === "" ? undefined : name;
  }
  return undefined;
};

const parseProfileFields = (source: string): Map<string, ProfileFields> => {
  const profiles = new Map<string, ProfileFields>();
  let currentProfile: string | undefined;

  for (const rawLine of source.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";")) {
      continue;
    }
    const sectionMatch = /^\[([^\n]+)\]$/u.exec(line);
    if (sectionMatch !== null) {
      currentProfile = profileSectionName(sectionMatch[1]?.trim() ?? "");
      if (currentProfile !== undefined && !profiles.has(currentProfile)) {
        profiles.set(currentProfile, {});
      }
      continue;
    }
    if (currentProfile === undefined) {
      continue;
    }
    const separator = line.indexOf("=");
    if (separator < 1) {
      continue;
    }
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    const fields = profiles.get(currentProfile);
    if (fields !== undefined && key !== "") {
      fields[key] = value;
    }
  }

  return profiles;
};

const ssoKeys = [
  "sso_account_id",
  "sso_region",
  "sso_role_name",
  "sso_session",
  "sso_start_url",
] as const;

const toProfileMetadata = (
  name: string,
  fields: ProfileFields,
): ProfileMetadata => {
  const usesSso = ssoKeys.some((key) => fields[key] !== undefined);
  const kind: ProfileKind =
    fields.role_arn !== undefined
      ? "role"
      : fields.credential_process !== undefined
        ? "credential-process"
        : name === "default"
          ? "default"
          : "standard";
  const metadata: {
    kind: ProfileKind;
    name: string;
    region?: string;
    supported: boolean;
    unsupportedReason?: string;
  } = {
    kind,
    name,
    supported: !usesSso,
  };
  if (fields.region !== undefined && fields.region.trim() !== "") {
    metadata.region = fields.region.trim();
  }
  if (usesSso) {
    metadata.unsupportedReason = "IAM Identity Center profiles are not supported in v1";
  }
  return metadata;
};

export const parseProfileMetadata = (source: string): ProfileMetadata[] =>
  [...parseProfileFields(source).entries()]
    .map(([name, fields]) => toProfileMetadata(name, fields))
    .sort((left, right) => left.name.localeCompare(right.name));

export const getDefaultAwsConfigPath = (homeDirectory: string = homedir()): string =>
  join(homeDirectory, ".aws", "config");

const defaultReadTextFile: ReadTextFile = async (path, encoding) =>
  readFile(path, encoding);

const isMissingFileError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "ENOENT";

export const discoverProfiles = async (
  input: Readonly<{
    environment: Environment;
    path?: string;
  }>,
  readTextFile: ReadTextFile = defaultReadTextFile,
): Promise<ProfileCatalog> => {
  let source: string;
  try {
    source = await readTextFile(input.path ?? getDefaultAwsConfigPath(), "utf8");
  } catch (error: unknown) {
    if (!isMissingFileError(error)) {
      throw error;
    }
    source = "";
  }

  return {
    profiles: parseProfileMetadata(source),
    usingEnvironmentCredentials: hasAwsCredentialEnvironment(input.environment),
  };
};
