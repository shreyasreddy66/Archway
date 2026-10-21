import { paginateDescribeAutoScalingGroups, type AutoScalingClient } from "@aws-sdk/client-auto-scaling";
import type { CollectorResult, Node } from "@aws-diagrammer/shared";
import { z } from "zod";

import {
  collectPages,
  compareText,
  definedAttrs,
  isoTimestamp,
  readTags,
  type RegionContext,
  tagsSchema,
  timestampSchema,
} from "./common/collect.js";

/** Collector declaration: regional Auto Scaling group reads. */
export const autoscalingCollector = {
  service: "autoscaling",
  regionScope: "regional",
  iamActions: ["autoscaling:DescribeAutoScalingGroups"],
} as const;

export const autoScalingGroupSchema = z.object({
  CreatedTime: timestampSchema,
  AutoScalingGroupName: z.string().min(1),
  AutoScalingGroupARN: z.string().min(1).optional(),
  DesiredCapacity: z.number().optional(),
  MinSize: z.number().optional(),
  MaxSize: z.number().optional(),
  VPCZoneIdentifier: z.string().optional(),
  LaunchTemplate: z.object({ LaunchTemplateName: z.string().optional() }).optional(),
  MixedInstancesPolicy: z
    .object({
      LaunchTemplate: z
        .object({ LaunchTemplateSpecification: z.object({ LaunchTemplateName: z.string().optional() }).optional() })
        .optional(),
    })
    .optional(),
  Instances: z.array(z.object({ InstanceId: z.string().min(1) })).optional(),
  Tags: tagsSchema.optional(),
});

const pageSchema = z.object({ AutoScalingGroups: z.array(autoScalingGroupSchema).optional() });

export type AutoScalingGroup = z.infer<typeof autoScalingGroupSchema>;

/**
 * An Auto Scaling group node. Members are linked by `instanceIds` in the
 * graph's group pass; subnets stay attributes until the placement pass.
 */
export const normalizeAutoScalingGroup = (group: AutoScalingGroup, context: RegionContext): Node => {
  const instanceIds = [...new Set((group.Instances ?? []).map((instance) => instance.InstanceId))].sort(compareText);
  const subnetIds = (group.VPCZoneIdentifier ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "")
    .sort(compareText);
  return {
    // DescribeAutoScalingGroups returns the ARN; the synthesized ID is a fallback only.
    id:
      group.AutoScalingGroupARN ??
      `autoscaling-group:${context.partition}:${context.region}:${context.accountId}:${group.AutoScalingGroupName}`,
    type: "autoscaling:group",
    name: group.AutoScalingGroupName,
    region: context.region,
    attachments: [],
    ...readTags(group.Tags),
    attrs: definedAttrs({
      resourceId: group.AutoScalingGroupName,
      createdAt: isoTimestamp(group.CreatedTime),
      desiredCapacity: group.DesiredCapacity,
      minSize: group.MinSize,
      maxSize: group.MaxSize,
      launchTemplateName:
        group.LaunchTemplate?.LaunchTemplateName ??
        group.MixedInstancesPolicy?.LaunchTemplate?.LaunchTemplateSpecification?.LaunchTemplateName,
      subnetIds,
      instanceIds,
      instanceCount: instanceIds.length,
    }),
  };
};

export const collectAutoScalingRegion = async (
  client: AutoScalingClient,
  context: RegionContext,
): Promise<CollectorResult> => {
  const groups = await collectPages(
    "autoscaling",
    "DescribeAutoScalingGroups",
    context.region,
    paginateDescribeAutoScalingGroups({ client }, {}),
    (page) => pageSchema.parse(page).AutoScalingGroups ?? [],
  );
  if (!groups.ok) {
    return { nodes: [], edges: [], warnings: [groups.warning] };
  }
  return {
    nodes: groups.items
      .map((group) => normalizeAutoScalingGroup(group, context))
      .sort((left, right) => compareText(left.id, right.id)),
    edges: [],
    warnings: [],
  };
};
