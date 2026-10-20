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
