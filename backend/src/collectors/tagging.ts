import {
  paginateGetResources,
  type ResourceGroupsTaggingAPIClient,
} from "@aws-sdk/client-resource-groups-tagging-api";
import type { ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import type { RegionTags } from "./common/tags.js";
import { warningFor } from "./ec2.js";

/** Collector declaration: regional `tag:GetResources` reads (decisions C2, C3). */
export const taggingCollector = {
  service: "tagging",
  regionScope: "regional",
  iamActions: ["tag:GetResources"],
} as const;

const pageSchema = z.object({
  ResourceTagMappingList: z
    .array(
      z.object({
        ResourceARN: z.string().min(1),
        Tags: z
          .array(z.object({ Key: z.string(), Value: z.string().optional() }))
          .optional(),
      }),
    )
    .optional(),
});

export type TaggingRegionResult = Readonly<{ regionTags: RegionTags; warnings: ScanWarning[] }>;

/**
 * Pages every tagged resource in the region. Any failure marks the region's
 * tags unavailable so per-service fallback applies, and adds a warning.
 */
export const collectTaggingRegion = async (
  client: ResourceGroupsTaggingAPIClient,
  region: string,
): Promise<TaggingRegionResult> => {
  const tagsByArn = new Map<string, Readonly<Record<string, string>>>();
  try {
    for await (const page of paginateGetResources({ client }, {})) {
      for (const mapping of pageSchema.parse(page).ResourceTagMappingList ?? []) {
        tagsByArn.set(
          mapping.ResourceARN,
          Object.fromEntries((mapping.Tags ?? []).map(({ Key, Value }) => [Key, Value ?? ""])),
        );
      }
    }
    return { regionTags: { region, available: true, tagsByArn }, warnings: [] };
  } catch (error: unknown) {
    const warning = warningFor("GetResources", region, error);
    return {
      regionTags: { region, available: false, tagsByArn: new Map() },
      warnings: [{ ...warning, service: "tagging" }],
    };
  }
};
