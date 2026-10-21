import {
  GetBucketLocationCommand,
  GetBucketTaggingCommand,
  paginateListBuckets,
  type S3Client,
} from "@aws-sdk/client-s3";
import type { CollectorResult, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import {
  collectCall,
  collectPages,
  compareText,
  definedAttrs,
  readTags,
  resourceArn,
  tagsSchema,
  type RegionContext,
} from "./common/collect.js";

/** Collector declaration: bucket-level reads only; objects are never listed or read. */
export const s3Collector = {
  service: "s3",
  regionScope: "global",
  iamActions: ["s3:GetBucketLocation", "s3:GetBucketTagging", "s3:ListAllMyBuckets"],
} as const;

const bucketSchema = z.object({
  Name: z.string().min(1),
  BucketRegion: z.string().optional(),
  CreationDate: z.union([z.date(), z.string()]).optional(),
});

type Bucket = z.infer<typeof bucketSchema>;

export type S3CollectorInput = Readonly<{
  /** The client for the listing region (the first selected region). */
  client: S3Client;
  /** A client for a bucket's own region, for bucket-level reads. */
  clientFor: (region: string) => Promise<S3Client>;
  context: RegionContext;
  selectedRegions: readonly string[];
  /** The partition's implicit global region, for an empty location constraint. */
  implicitGlobalRegion: string;
}>;

const errorName = (error: unknown): string =>
  typeof error === "object" && error !== null && "name" in error && typeof error.name === "string" ? error.name : "";

/** Tags: a tag set is known; `NoSuchTagSet` is known-empty; any other failure is unknown. */
const readBucketTags = async (client: S3Client, bucket: string): Promise<Pick<Node, "tags" | "tagReadState">> => {
  try {
    const output = z.object({ TagSet: tagsSchema.optional() }).parse(await client.send(new GetBucketTaggingCommand({ Bucket: bucket })));
    return readTags(output.TagSet ?? []);
  } catch (error: unknown) {
    return errorName(error) === "NoSuchTagSet" ? { tags: {}, tagReadState: "known" } : readTags(undefined);
  }
};

const iso = (value: Bucket["CreationDate"]): string | undefined =>
  value === undefined ? undefined : value instanceof Date ? value.toISOString() : value;

/**
 * Collects buckets once for the scan (decision C4). Each bucket's region is
 * `BucketRegion`, else `GetBucketLocation`; buckets outside the selected
 * regions are omitted and counted in an informational warning.
 */
export const collectS3 = async (input: S3CollectorInput): Promise<CollectorResult> => {
  const { context } = input;
  const service = s3Collector.service;
  const buckets = await collectPages(service, "ListBuckets", context.region, paginateListBuckets({ client: input.client }, {}), (page) =>
    z.object({ Buckets: z.array(bucketSchema).optional() }).parse(page).Buckets ?? [],
  );
  if (!buckets.ok) {
    return { nodes: [], edges: [], warnings: [buckets.warning] };
  }

  const warnings: ScanWarning[] = [];
  const nodes: Node[] = [];
  let outOfScope = 0;
  let unknownTags = 0;
  for (const bucket of [...buckets.items].sort((left, right) => compareText(left.Name, right.Name))) {
    let region = bucket.BucketRegion;
    if (region === undefined || region === "") {
      const location = await collectCall(service, "GetBucketLocation", context.region, async () =>
        z
          .object({ LocationConstraint: z.string().nullish() })
          .parse(await input.client.send(new GetBucketLocationCommand({ Bucket: bucket.Name }))).LocationConstraint,
      );
      if (!location.ok) {
        warnings.push(location.warning);
        continue;
      }
      region = location.items[0] ?? "";
      region = region === "" ? input.implicitGlobalRegion : region;
    }
    if (!input.selectedRegions.includes(region)) {
      outOfScope += 1;
      continue;
    }
    const tagState = await readBucketTags(await input.clientFor(region), bucket.Name);
    if (tagState.tagReadState === "unknown") {
      unknownTags += 1;
    }
    nodes.push({
      id: resourceArn(context, "s3", bucket.Name, "", ""),
      type: "s3:bucket",
      name: bucket.Name,
      region,
      attachments: [],
      ...tagState,
      attrs: definedAttrs({ resourceId: bucket.Name, createdAt: iso(bucket.CreationDate) }),
    });
  }
  if (outOfScope > 0) {
    warnings.push({
      service,
      code: "outside-regions",
      message: `${outOfScope} bucket(s) are in regions that were not selected`,
    });
  }
  if (unknownTags > 0) {
    warnings.push({
      service,
      region: context.region,
      code: "access-denied",
      message: `GetBucketTagging failed for ${unknownTags} bucket(s); their tags are unknown`,
    });
  }
  return { nodes, edges: [], warnings };
};
