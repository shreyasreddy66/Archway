import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { z } from "zod";

import type { EndpointOverrides } from "./endpoints.js";
import type { SupportedAwsPartition } from "./partition.js";

export type SdkPartitionMetadata = Readonly<
  Record<SupportedAwsPartition, readonly string[]>
>;

export const buildRegionCatalog = (
  partition: SupportedAwsPartition,
  sdkMetadata: SdkPartitionMetadata,
  overrides: EndpointOverrides,
): string[] => {
  const regions = new Set(
    sdkMetadata[partition].filter((region) => !region.endsWith("-global")),
  );
  const services = overrides[partition] ?? {};
  for (const regionMap of Object.values(services)) {
    for (const region of Object.keys(regionMap)) {
      regions.add(region);
    }
  }
  return [...regions].sort((left, right) => left.localeCompare(right));
};

const sdkPartitionsSchema = z.object({
  partitions: z.array(
    z.object({
      id: z.string(),
      regions: z.record(z.string(), z.unknown()),
    }),
  ),
});

const partitionsModulePrefix = "export const partitionsInfo = ";

/**
 * Reads region names from the partition table bundled with the installed AWS
 * SDK. The SDK does not export the table, so its JSON-literal module is read
 * from `@aws-sdk/core` as text and validated; no network call is involved.
 */
export const loadSdkPartitionMetadata = async (
  readTextFile: (path: string) => Promise<string> = (path) => readFile(path, "utf8"),
): Promise<SdkPartitionMetadata> => {
  const coreRoot = dirname(createRequire(import.meta.url).resolve("@aws-sdk/core/package.json"));
  const source = await readTextFile(
    join(coreRoot, "dist-es/submodules/client/util-endpoints/lib/aws/partitions.js"),
  );
  const start = source.indexOf(partitionsModulePrefix);
  if (start === -1) {
    throw new Error("AWS SDK partition metadata has an unexpected format");
  }
  const literal = source.slice(start + partitionsModulePrefix.length).trim().replace(/;$/u, "");
  const { partitions } = sdkPartitionsSchema.parse(JSON.parse(literal));
  const regionsOf = (id: SupportedAwsPartition): string[] =>
    Object.keys(partitions.find((entry) => entry.id === id)?.regions ?? {});
  return {
    aws: regionsOf("aws"),
    "aws-us-gov": regionsOf("aws-us-gov"),
    "aws-iso": regionsOf("aws-iso"),
    "aws-iso-b": regionsOf("aws-iso-b"),
  };
};
