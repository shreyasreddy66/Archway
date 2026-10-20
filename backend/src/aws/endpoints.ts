import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";

const regionSchema = z.string().regex(/^[a-z]{2}(?:-iso[a-z]?|-gov)?-[a-z]+-[0-9]+$/u);
const serviceSchema = z.string().regex(/^[a-z0-9-]+$/u);
const httpsUrlSchema = z.url().refine((value) => new URL(value).protocol === "https:", {
  message: "endpoint override must use HTTPS",
});
const regionEndpointsSchema = z.record(regionSchema, httpsUrlSchema);
const serviceEndpointsSchema = z.record(serviceSchema, regionEndpointsSchema);

export const endpointOverridesSchema = z
  .object({
    aws: serviceEndpointsSchema.optional(),
    "aws-us-gov": serviceEndpointsSchema.optional(),
    "aws-iso": serviceEndpointsSchema.optional(),
    "aws-iso-b": serviceEndpointsSchema.optional(),
  })
  .strict();

export type EndpointOverrides = z.infer<typeof endpointOverridesSchema>;
export type SupportedPartition = keyof EndpointOverrides;

type ReadTextFile = (path: string, encoding: "utf8") => Promise<string>;

export const getDefaultEndpointsPath = (
  homeDirectory: string = homedir(),
): string => join(homeDirectory, ".aws-diagrammer", "endpoints.yaml");

export const parseEndpointOverridesYaml = (source: string): EndpointOverrides =>
  endpointOverridesSchema.parse(parse(source));

const isMissingFileError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "ENOENT";

const defaultReadTextFile: ReadTextFile = async (path, encoding) =>
  readFile(path, encoding);

export const loadEndpointOverrides = async (
  options: Readonly<{
    path?: string;
    readTextFile?: ReadTextFile;
  }> = {},
): Promise<EndpointOverrides> => {
  const path = options.path ?? getDefaultEndpointsPath();
  const readTextFile = options.readTextFile ?? defaultReadTextFile;
  try {
    return parseEndpointOverridesYaml(await readTextFile(path, "utf8"));
  } catch (error: unknown) {
    if (isMissingFileError(error)) {
      return {};
    }
    throw error;
  }
};

export const getEndpointOverride = (
  overrides: EndpointOverrides,
  partition: SupportedPartition,
  service: string,
  region: string,
): string | undefined => overrides[partition]?.[service]?.[region];

/**
 * Finds a service/region override without knowing the partition yet (before
 * `GetCallerIdentity`). Region names are unique across partitions.
 */
export const findEndpointOverrideForRegion = (
  overrides: EndpointOverrides,
  service: string,
  region: string,
): string | undefined =>
  Object.values(overrides)
    .map((services) => services?.[service]?.[region])
    .find((endpoint) => endpoint !== undefined);
