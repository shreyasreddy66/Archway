import type { AwsPartition, Node } from "@aws-diagrammer/shared";
import { z } from "zod";

export type Ec2RegionContext = Readonly<{
  partition: AwsPartition;
  accountId: string;
  region: string;
}>;

export const tagsSchema = z.array(
  z.object({ Key: z.string().optional(), Value: z.string().optional() }),
);

export type Ec2Tags = z.infer<typeof tagsSchema>;

export const ec2Arn = (
  context: Ec2RegionContext,
  resourceType: string,
  resourceId: string,
  ownerId: string = context.accountId,
): string => `arn:${context.partition}:ec2:${context.region}:${ownerId}:${resourceType}/${resourceId}`;

/**
 * EC2 returns tags inline. A present `Tags` array is authoritative; EC2 omits
 * the field for untagged resources, so its absence is recorded as unknown.
 */
export const readTags = (tags: Ec2Tags | undefined): Pick<Node, "tags" | "tagReadState"> =>
  tags === undefined
    ? { tags: {}, tagReadState: "unknown" }
    : {
        tags: Object.fromEntries(
          tags.flatMap(({ Key, Value }) => (Key === undefined ? [] : [[Key, Value ?? ""]])),
        ),
        tagReadState: "known",
      };

export const nameFrom = (tags: Readonly<Record<string, string>>, fallback: string): string => {
  const name = tags.Name?.trim();
  return name === undefined || name === "" ? fallback : name;
};

type AttrValue = string | boolean | readonly string[] | readonly Readonly<Record<string, string>>[];

export const definedAttrs = (attrs: Readonly<Record<string, AttrValue | undefined>>): Node["attrs"] =>
  Object.fromEntries(
    Object.entries(attrs).filter((entry): entry is [string, AttrValue] => entry[1] !== undefined),
  );

/** Code-unit comparison: independent of locale. */
export const compareText = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;
