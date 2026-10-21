import {
  paginateDescribeDBClusters,
  paginateDescribeDBInstances,
  paginateDescribeDBSubnetGroups,
  type RDSClient,
} from "@aws-sdk/client-rds";
import type { CollectorResult, Node, ScanWarning } from "@aws-diagrammer/shared";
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

/** Collector declaration: DB instances, Aurora/Multi-AZ clusters, and subnet groups. */
export const rdsCollector = {
  service: "rds",
  regionScope: "regional",
  iamActions: ["rds:DescribeDBClusters", "rds:DescribeDBInstances", "rds:DescribeDBSubnetGroups"],
} as const;

const subnetGroupSchema = z.object({
  DBSubnetGroupName: z.string().min(1),
  VpcId: z.string().optional(),
  Subnets: z
    .array(
      z.object({
        SubnetIdentifier: z.string().min(1),
        SubnetAvailabilityZone: z.object({ Name: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

/** Credentials, master usernames, and connection secrets are not parsed and never stored. */
const instanceSchema = z.object({
  InstanceCreateTime: timestampSchema,
  DBInstanceIdentifier: z.string().min(1),
  DBInstanceArn: z.string().min(1),
  DBInstanceClass: z.string().optional(),
  Engine: z.string().optional(),
  EngineVersion: z.string().optional(),
  DBInstanceStatus: z.string().optional(),
  MultiAZ: z.boolean().optional(),
  AvailabilityZone: z.string().optional(),
  SecondaryAvailabilityZone: z.string().optional(),
  DBClusterIdentifier: z.string().optional(),
  DBSubnetGroup: z.object({ DBSubnetGroupName: z.string().optional() }).optional(),
  Endpoint: z.object({ Address: z.string().optional(), Port: z.number().optional() }).optional(),
  VpcSecurityGroups: z.array(z.object({ VpcSecurityGroupId: z.string().optional() })).optional(),
  TagList: tagsSchema.optional(),
});

const clusterSchema = z.object({
  ClusterCreateTime: timestampSchema,
  DBClusterIdentifier: z.string().min(1),
  DBClusterArn: z.string().min(1),
  Engine: z.string().optional(),
  EngineVersion: z.string().optional(),
  Status: z.string().optional(),
  MultiAZ: z.boolean().optional(),
  DBSubnetGroup: z.string().optional(),
  Endpoint: z.string().optional(),
  Port: z.number().optional(),
  DBClusterMembers: z.array(z.object({ DBInstanceIdentifier: z.string().optional() })).optional(),
  VpcSecurityGroups: z.array(z.object({ VpcSecurityGroupId: z.string().optional() })).optional(),
  TagList: tagsSchema.optional(),
});

type SubnetGroup = z.infer<typeof subnetGroupSchema>;
type DbInstance = z.infer<typeof instanceSchema>;
type DbCluster = z.infer<typeof clusterSchema>;

const sorted = (values: ReadonlyArray<string | undefined>): string[] =>
  [...new Set(values.filter((value): value is string => value !== undefined && value !== ""))].sort(compareText);

const groupSubnets = (group: SubnetGroup | undefined): string[] =>
  sorted((group?.Subnets ?? []).map((subnet) => subnet.SubnetIdentifier));

/**
 * Subnets that determine placement (decision C6). Multi-AZ standalone
 * instances span their subnet group; single-AZ and Aurora member instances use
 * the subnet-group subnet in their AZ when that is unambiguous.
 */
export const instanceSubnets = (instance: DbInstance, group: SubnetGroup | undefined): string[] => {
  if (instance.MultiAZ === true && instance.DBClusterIdentifier === undefined) {
    return groupSubnets(group);
  }
  const inAz = (group?.Subnets ?? []).filter(
    (subnet) => subnet.SubnetAvailabilityZone?.Name !== undefined && subnet.SubnetAvailabilityZone.Name === instance.AvailabilityZone,
  );
  return inAz.length === 1 && inAz[0] !== undefined ? [inAz[0].SubnetIdentifier] : [];
};

export const normalizeDbInstance = (
  instance: DbInstance,
  group: SubnetGroup | undefined,
  clusterArns: ReadonlyMap<string, string>,
  context: RegionContext,
): Node => ({
  id: instance.DBInstanceArn,
  type: "rds:db-instance",
  name: instance.DBInstanceIdentifier,
  region: context.region,
  ...(instance.MultiAZ === true || instance.AvailabilityZone === undefined ? {} : { az: instance.AvailabilityZone }),
  attachments: [],
  ...readTags(instance.TagList),
  attrs: definedAttrs({
    resourceId: instance.DBInstanceIdentifier,
    createdAt: isoTimestamp(instance.InstanceCreateTime),
    engine: instance.Engine,
    engineVersion: instance.EngineVersion,
    instanceClass: instance.DBInstanceClass,
    status: instance.DBInstanceStatus,
    multiAz: instance.MultiAZ,
    availabilityZone: instance.AvailabilityZone,
    secondaryAvailabilityZone: instance.SecondaryAvailabilityZone,
    clusterArn:
      instance.DBClusterIdentifier === undefined ? undefined : clusterArns.get(instance.DBClusterIdentifier),
    vpcId: group?.VpcId,
    subnetGroupName: instance.DBSubnetGroup?.DBSubnetGroupName,
    subnetIds: instanceSubnets(instance, group),
    securityGroupIds: sorted((instance.VpcSecurityGroups ?? []).map((entry) => entry.VpcSecurityGroupId)),
    endpoint:
      instance.Endpoint?.Address === undefined
        ? undefined
        : `${instance.Endpoint.Address}:${String(instance.Endpoint.Port ?? "")}`,
  }),
});

export const normalizeDbCluster = (cluster: DbCluster, group: SubnetGroup | undefined, context: RegionContext): Node => ({
  id: cluster.DBClusterArn,
  type: "rds:db-cluster",
  name: cluster.DBClusterIdentifier,
  region: context.region,
  attachments: [],
  ...readTags(cluster.TagList),
  attrs: definedAttrs({
    resourceId: cluster.DBClusterIdentifier,
    createdAt: isoTimestamp(cluster.ClusterCreateTime),
    engine: cluster.Engine,
    engineVersion: cluster.EngineVersion,
    status: cluster.Status,
    multiAz: cluster.MultiAZ,
    vpcId: group?.VpcId,
    subnetGroupName: cluster.DBSubnetGroup,
    subnetIds: groupSubnets(group),
    memberInstanceIds: sorted((cluster.DBClusterMembers ?? []).map((member) => member.DBInstanceIdentifier)),
    securityGroupIds: sorted((cluster.VpcSecurityGroups ?? []).map((entry) => entry.VpcSecurityGroupId)),
    endpoint: cluster.Endpoint === undefined ? undefined : `${cluster.Endpoint}:${String(cluster.Port ?? "")}`,
  }),
});

const markers = <T>(operation: string, region: string, pages: AsyncIterable<unknown>, itemsOf: (page: unknown) => T[]) =>
  collectPages(rdsCollector.service, operation, region, pages, itemsOf);

/** Collects one region. A denied subnet-group read leaves placement to AZ/VPC fallbacks. */
export const collectRdsRegion = async (client: RDSClient, context: RegionContext): Promise<CollectorResult> => {
  const [groups, clusters, instances] = await Promise.all([
    markers("DescribeDBSubnetGroups", context.region, paginateDescribeDBSubnetGroups({ client }, {}), (page) =>
      z.object({ DBSubnetGroups: z.array(subnetGroupSchema).optional() }).parse(page).DBSubnetGroups ?? [],
    ),
    markers("DescribeDBClusters", context.region, paginateDescribeDBClusters({ client }, {}), (page) =>
      z.object({ DBClusters: z.array(clusterSchema).optional() }).parse(page).DBClusters ?? [],
    ),
    markers("DescribeDBInstances", context.region, paginateDescribeDBInstances({ client }, {}), (page) =>
      z.object({ DBInstances: z.array(instanceSchema).optional() }).parse(page).DBInstances ?? [],
    ),
  ]);
  const warnings: ScanWarning[] = [groups, clusters, instances].flatMap((outcome) => (outcome.ok ? [] : [outcome.warning]));
  const groupByName = new Map((groups.ok ? groups.items : []).map((group) => [group.DBSubnetGroupName, group]));
  const clusterItems = clusters.ok ? clusters.items : [];
  const clusterArns = new Map(clusterItems.map((cluster) => [cluster.DBClusterIdentifier, cluster.DBClusterArn]));

  const nodes = [
    ...clusterItems.map((cluster) =>
      normalizeDbCluster(cluster, cluster.DBSubnetGroup === undefined ? undefined : groupByName.get(cluster.DBSubnetGroup), context),
    ),
    ...(instances.ok ? instances.items : []).map((instance) =>
      normalizeDbInstance(
        instance,
        instance.DBSubnetGroup?.DBSubnetGroupName === undefined
          ? undefined
          : groupByName.get(instance.DBSubnetGroup.DBSubnetGroupName),
        clusterArns,
        context,
      ),
    ),
  ].sort((left, right) => compareText(left.id, right.id));
  return { nodes, edges: [], warnings };
};
