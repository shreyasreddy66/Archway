import {
  DescribeClusterCommand,
  DescribeNodegroupCommand,
  paginateListClusters,
  paginateListNodegroups,
  type EKSClient,
} from "@aws-sdk/client-eks";
import type { CollectorResult, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import {
  collectCall,
  collectPages,
  compareText,
  definedAttrs,
  isoTimestamp,
  type RegionContext,
  timestampSchema,
} from "./common/collect.js";

/** Collector declaration: EKS clusters and managed node groups only (decision C9). */
export const eksCollector = {
  service: "eks",
  regionScope: "regional",
  iamActions: ["eks:DescribeCluster", "eks:DescribeNodegroup", "eks:ListClusters", "eks:ListNodegroups"],
} as const;

const tagMapSchema = z.record(z.string(), z.string()).optional();

const clusterSchema = z.object({
  cluster: z.object({
    createdAt: timestampSchema,
    name: z.string().min(1),
    arn: z.string().min(1),
    version: z.string().optional(),
    status: z.string().optional(),
    resourcesVpcConfig: z
      .object({
        vpcId: z.string().optional(),
        subnetIds: z.array(z.string()).optional(),
        securityGroupIds: z.array(z.string()).optional(),
        clusterSecurityGroupId: z.string().optional(),
      })
      .optional(),
    tags: tagMapSchema,
  }),
});

const nodegroupSchema = z.object({
  nodegroup: z.object({
    createdAt: timestampSchema,
    nodegroupName: z.string().min(1),
    nodegroupArn: z.string().min(1),
    clusterName: z.string().optional(),
    status: z.string().optional(),
    scalingConfig: z
      .object({ minSize: z.number().optional(), maxSize: z.number().optional(), desiredSize: z.number().optional() })
      .optional(),
    instanceTypes: z.array(z.string()).optional(),
    subnets: z.array(z.string()).optional(),
    resources: z.object({ autoScalingGroups: z.array(z.object({ name: z.string().optional() })).optional() }).optional(),
    tags: tagMapSchema,
  }),
});

type Cluster = z.infer<typeof clusterSchema>["cluster"];
type Nodegroup = z.infer<typeof nodegroupSchema>["nodegroup"];

const sorted = (values: ReadonlyArray<string | undefined> | undefined): string[] =>
  [...new Set((values ?? []).filter((value): value is string => value !== undefined))].sort(compareText);

/** EKS returns tags as a map; a present map is authoritative. */
const tagState = (tags: Readonly<Record<string, string>> | undefined): Pick<Node, "tags" | "tagReadState"> =>
  tags === undefined ? { tags: {}, tagReadState: "unknown" } : { tags: { ...tags }, tagReadState: "known" };

export const normalizeCluster = (cluster: Cluster, context: RegionContext): Node => ({
  id: cluster.arn,
  type: "eks:cluster",
  name: cluster.name,
  region: context.region,
  attachments: [],
  ...tagState(cluster.tags),
  attrs: definedAttrs({
    resourceId: cluster.name,
    createdAt: isoTimestamp(cluster.createdAt),
    version: cluster.version,
    status: cluster.status,
    vpcId: cluster.resourcesVpcConfig?.vpcId,
    subnetIds: sorted(cluster.resourcesVpcConfig?.subnetIds),
    securityGroupIds: sorted([
      ...(cluster.resourcesVpcConfig?.securityGroupIds ?? []),
      cluster.resourcesVpcConfig?.clusterSecurityGroupId,
    ]),
  }),
});

/**
 * A managed node group. Members are resolved through the backing Auto Scaling
 * groups in the graph's group pass, which then folds those groups in.
 */
export const normalizeNodegroup = (nodegroup: Nodegroup, clusterName: string, context: RegionContext): Node => ({
  id: nodegroup.nodegroupArn,
  type: "eks:nodegroup",
  name: nodegroup.nodegroupName,
  region: context.region,
  attachments: [],
  ...tagState(nodegroup.tags),
  attrs: definedAttrs({
    resourceId: nodegroup.nodegroupName,
    createdAt: isoTimestamp(nodegroup.createdAt),
    clusterName,
    status: nodegroup.status,
    desiredCapacity: nodegroup.scalingConfig?.desiredSize,
    minSize: nodegroup.scalingConfig?.minSize,
    maxSize: nodegroup.scalingConfig?.maxSize,
    instanceTypes: sorted(nodegroup.instanceTypes),
    subnetIds: sorted(nodegroup.subnets),
    autoScalingGroupNames: sorted(nodegroup.resources?.autoScalingGroups?.map((group) => group.name)),
  }),
});

/** Collects one region; a failure for one cluster or node group keeps the rest. */
export const collectEksRegion = async (client: EKSClient, context: RegionContext): Promise<CollectorResult> => {
  const service = eksCollector.service;
  const warnings: ScanWarning[] = [];
  const nodes: Node[] = [];
  const names = await collectPages(service, "ListClusters", context.region, paginateListClusters({ client }, {}), (page) =>
    z.object({ clusters: z.array(z.string()).optional() }).parse(page).clusters ?? [],
  );
  if (!names.ok) {
    return { nodes: [], edges: [], warnings: [names.warning] };
  }

  for (const name of [...names.items].sort(compareText)) {
    const cluster = await collectCall(service, "DescribeCluster", context.region, async () =>
      clusterSchema.parse(await client.send(new DescribeClusterCommand({ name }))).cluster,
    );
    if (!cluster.ok) {
      warnings.push(cluster.warning);
      continue;
    }
    const [described] = cluster.items;
    if (described !== undefined) {
      nodes.push(normalizeCluster(described, context));
    }
    const groupNames = await collectPages(
      service,
      "ListNodegroups",
      context.region,
      paginateListNodegroups({ client }, { clusterName: name }),
      (page) => z.object({ nodegroups: z.array(z.string()).optional() }).parse(page).nodegroups ?? [],
    );
    if (!groupNames.ok) {
      warnings.push(groupNames.warning);
      continue;
    }
    for (const nodegroupName of [...groupNames.items].sort(compareText)) {
      const nodegroup = await collectCall(service, "DescribeNodegroup", context.region, async () =>
        nodegroupSchema.parse(await client.send(new DescribeNodegroupCommand({ clusterName: name, nodegroupName })))
          .nodegroup,
      );
      if (!nodegroup.ok) {
        warnings.push(nodegroup.warning);
        continue;
      }
      const [group] = nodegroup.items;
      if (group !== undefined) {
        nodes.push(normalizeNodegroup(group, name, context));
      }
    }
  }
  return { nodes: nodes.sort((left, right) => compareText(left.id, right.id)), edges: [], warnings };
};
