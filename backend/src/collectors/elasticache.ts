import {
  paginateDescribeCacheClusters,
  paginateDescribeCacheSubnetGroups,
  paginateDescribeReplicationGroups,
  type ElastiCacheClient,
} from "@aws-sdk/client-elasticache";
import type { CollectorResult, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import {
  collectPages,
  compareText,
  definedAttrs,
  isoTimestamp,
  readTags,
  type RegionContext,
  timestampSchema,
} from "./common/collect.js";

/** Collector declaration: replication groups, standalone clusters, and subnet groups. */
export const elasticacheCollector = {
  service: "elasticache",
  regionScope: "regional",
  iamActions: [
    "elasticache:DescribeCacheClusters",
    "elasticache:DescribeCacheSubnetGroups",
    "elasticache:DescribeReplicationGroups",
  ],
} as const;

const subnetGroupSchema = z.object({
  CacheSubnetGroupName: z.string().min(1),
  VpcId: z.string().optional(),
  Subnets: z
    .array(z.object({ SubnetIdentifier: z.string().min(1), SubnetAvailabilityZone: z.object({ Name: z.string().optional() }).optional() }))
    .optional(),
});

/** Auth tokens and endpoints' credentials are not parsed and never stored. */
const clusterSchema = z.object({
  CacheClusterCreateTime: timestampSchema,
  CacheClusterId: z.string().min(1),
  ARN: z.string().min(1),
  CacheNodeType: z.string().optional(),
  Engine: z.string().optional(),
  EngineVersion: z.string().optional(),
  CacheClusterStatus: z.string().optional(),
  ReplicationGroupId: z.string().optional(),
  CacheSubnetGroupName: z.string().optional(),
  PreferredAvailabilityZone: z.string().optional(),
  SecurityGroups: z.array(z.object({ SecurityGroupId: z.string().optional() })).optional(),
});

const replicationGroupSchema = z.object({
  ReplicationGroupCreateTime: timestampSchema,
  ReplicationGroupId: z.string().min(1),
  ARN: z.string().min(1),
  Status: z.string().optional(),
  MultiAZ: z.string().optional(),
  CacheNodeType: z.string().optional(),
  Engine: z.string().optional(),
  MemberClusters: z.array(z.string()).optional(),
  TransitEncryptionEnabled: z.boolean().optional(),
  AtRestEncryptionEnabled: z.boolean().optional(),
});

type SubnetGroup = z.infer<typeof subnetGroupSchema>;
type CacheCluster = z.infer<typeof clusterSchema>;
type ReplicationGroup = z.infer<typeof replicationGroupSchema>;

const sorted = (values: ReadonlyArray<string | undefined>): string[] =>
  [...new Set(values.filter((value): value is string => value !== undefined && value !== ""))].sort(compareText);

const allSubnets = (group: SubnetGroup | undefined): string[] =>
  sorted((group?.Subnets ?? []).map((subnet) => subnet.SubnetIdentifier));

/** A replication group spans its members' subnet group (VPC-level placement). */
export const normalizeReplicationGroup = (
  group: ReplicationGroup,
  members: readonly CacheCluster[],
  subnetGroups: ReadonlyMap<string, SubnetGroup>,
  context: RegionContext,
): Node => {
  const subnetGroup = subnetGroups.get(members.find((member) => member.CacheSubnetGroupName !== undefined)?.CacheSubnetGroupName ?? "");
  return {
    id: group.ARN,
    type: "elasticache:replication-group",
    name: group.ReplicationGroupId,
    region: context.region,
    attachments: [],
    ...readTags(undefined),
    attrs: definedAttrs({
      resourceId: group.ReplicationGroupId,
      createdAt: isoTimestamp(group.ReplicationGroupCreateTime),
      status: group.Status,
      engine: group.Engine ?? members[0]?.Engine,
      engineVersion: members[0]?.EngineVersion,
      nodeType: group.CacheNodeType,
      multiAz: group.MultiAZ,
      transitEncryption: group.TransitEncryptionEnabled,
      atRestEncryption: group.AtRestEncryptionEnabled,
      memberClusterIds: sorted(group.MemberClusters ?? []),
      vpcId: subnetGroup?.VpcId,
      subnetIds: allSubnets(subnetGroup),
      securityGroupIds: sorted(members.flatMap((member) => (member.SecurityGroups ?? []).map((entry) => entry.SecurityGroupId))),
    }),
  };
};

/** A standalone cluster sits in the subnet-group subnet in its AZ when unambiguous. */
export const normalizeCacheCluster = (
  cluster: CacheCluster,
  subnetGroup: SubnetGroup | undefined,
  context: RegionContext,
): Node => {
  const inAz = (subnetGroup?.Subnets ?? []).filter(
    (subnet) => subnet.SubnetAvailabilityZone?.Name !== undefined && subnet.SubnetAvailabilityZone.Name === cluster.PreferredAvailabilityZone,
  );
  return {
    id: cluster.ARN,
    type: "elasticache:cache-cluster",
    name: cluster.CacheClusterId,
    region: context.region,
    ...(cluster.PreferredAvailabilityZone === undefined ? {} : { az: cluster.PreferredAvailabilityZone }),
    attachments: [],
    ...readTags(undefined),
    attrs: definedAttrs({
      resourceId: cluster.CacheClusterId,
      createdAt: isoTimestamp(cluster.CacheClusterCreateTime),
      status: cluster.CacheClusterStatus,
      engine: cluster.Engine,
      engineVersion: cluster.EngineVersion,
      nodeType: cluster.CacheNodeType,
      vpcId: subnetGroup?.VpcId,
      subnetIds: inAz.length === 1 && inAz[0] !== undefined ? [inAz[0].SubnetIdentifier] : [],
      securityGroupIds: sorted((cluster.SecurityGroups ?? []).map((entry) => entry.SecurityGroupId)),
    }),
  };
};

export const collectElastiCacheRegion = async (client: ElastiCacheClient, context: RegionContext): Promise<CollectorResult> => {
  const service = elasticacheCollector.service;
  const [subnetGroups, clusters, groups] = await Promise.all([
    collectPages(service, "DescribeCacheSubnetGroups", context.region, paginateDescribeCacheSubnetGroups({ client }, {}), (page) =>
      z.object({ CacheSubnetGroups: z.array(subnetGroupSchema).optional() }).parse(page).CacheSubnetGroups ?? [],
    ),
    collectPages(service, "DescribeCacheClusters", context.region, paginateDescribeCacheClusters({ client }, {}), (page) =>
      z.object({ CacheClusters: z.array(clusterSchema).optional() }).parse(page).CacheClusters ?? [],
    ),
    collectPages(service, "DescribeReplicationGroups", context.region, paginateDescribeReplicationGroups({ client }, {}), (page) =>
      z.object({ ReplicationGroups: z.array(replicationGroupSchema).optional() }).parse(page).ReplicationGroups ?? [],
    ),
  ]);
  const warnings: ScanWarning[] = [subnetGroups, clusters, groups].flatMap((outcome) => (outcome.ok ? [] : [outcome.warning]));
  const subnetGroupByName = new Map((subnetGroups.ok ? subnetGroups.items : []).map((group) => [group.CacheSubnetGroupName, group]));
  const clusterItems = clusters.ok ? clusters.items : [];
  const groupItems = groups.ok ? groups.items : [];
  const grouped = new Set(groupItems.flatMap((group) => group.MemberClusters ?? []));

  const nodes = [
    ...groupItems.map((group) =>
      normalizeReplicationGroup(
        group,
        clusterItems.filter((cluster) => cluster.ReplicationGroupId === group.ReplicationGroupId),
        subnetGroupByName,
        context,
      ),
    ),
    ...clusterItems
      .filter((cluster) => cluster.ReplicationGroupId === undefined && !grouped.has(cluster.CacheClusterId))
      .map((cluster) =>
        normalizeCacheCluster(
          cluster,
          cluster.CacheSubnetGroupName === undefined ? undefined : subnetGroupByName.get(cluster.CacheSubnetGroupName),
          context,
        ),
      ),
  ].sort((left, right) => compareText(left.id, right.id));
  return { nodes, edges: [], warnings };
};
