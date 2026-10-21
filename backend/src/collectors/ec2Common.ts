import type { Node } from "@aws-diagrammer/shared";

import { readTags as commonReadTags, resourceArn, type RegionContext, type TagList } from "./common/collect.js";

export { compareText, definedAttrs, nameFrom, tagsSchema } from "./common/collect.js";

export type Ec2RegionContext = RegionContext;
export type Ec2Tags = TagList;

export const ec2Arn = (
  context: Ec2RegionContext,
  resourceType: string,
  resourceId: string,
  ownerId: string = context.accountId,
): string => resourceArn(context, "ec2", `${resourceType}/${resourceId}`, ownerId);

/**
 * EC2 returns tags inline. A present `Tags` array is authoritative; EC2 omits
 * the field for untagged resources, so its absence is recorded as unknown.
 */
export const readTags = (tags: Ec2Tags | undefined): Pick<Node, "tags" | "tagReadState"> => commonReadTags(tags);
