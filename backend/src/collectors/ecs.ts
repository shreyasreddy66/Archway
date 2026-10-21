import {
  DescribeClustersCommand,
  DescribeServicesCommand,
  paginateListClusters,
  paginateListServices,
  type ECSClient,
} from "@aws-sdk/client-ecs";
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

/** Collector declaration: ECS clusters and services; tasks are not drawn (decision C10). */
export const ecsCollector = {
  service: "ecs",
  regionScope: "regional",
  iamActions: ["ecs:DescribeClusters", "ecs:DescribeServices", "ecs:ListClusters", "ecs:ListServices"],
} as const;

/** `DescribeServices` accepts at most 10 services per call. */
export const describeServicesBatchSize = 10;

const ecsTagsSchema = z.array(z.object({ key: z.string().optional(), value: z.string().optional() })).optional();

const clusterSchema = z.object({
  clusterArn: z.string().min(1),
  clusterName: z.string().min(1),
  status: z.string().optional(),
  tags: ecsTagsSchema,
});

const serviceSchema = z.object({
  createdAt: timestampSchema,
  serviceArn: z.string().min(1),
  serviceName: z.string().min(1),
  status: z.string().optional(),
  launchType: z.string().optional(),
  desiredCount: z.number().optional(),
  runningCount: z.number().optional(),
  networkConfiguration: z
    .object({
      awsvpcConfiguration: z
        .object({ subnets: z.array(z.string()).optional(), securityGroups: z.array(z.string()).optional() })
        .optional(),
    })
    .optional(),
  tags: ecsTagsSchema,
});

type EcsTags = z.infer<typeof ecsTagsSchema>;
type Cluster = z.infer<typeof clusterSchema>;
type Service = z.infer<typeof serviceSchema>;

/** ECS uses lowercase `key`/`value`; with `include: ["TAGS"]` an absent list means no tags. */
const readEcsTags = (tags: EcsTags): Pick<Node, "tags" | "tagReadState"> => ({
  tags: Object.fromEntries((tags ?? []).flatMap(({ key, value }) => (key === undefined ? [] : [[key, value ?? ""]]))),
  tagReadState: "known",
});

const sorted = (values: readonly string[] | undefined): string[] => [...new Set(values ?? [])].sort(compareText);

export const normalizeEcsCluster = (cluster: Cluster, context: RegionContext): Node => ({
  id: cluster.clusterArn,
  type: "ecs:cluster",
  name: cluster.clusterName,
  region: context.region,
  attachments: [],
  ...readEcsTags(cluster.tags),
  attrs: definedAttrs({ resourceId: cluster.clusterName, status: cluster.status }),
});

export const normalizeEcsService = (service: Service, clusterArn: string, context: RegionContext): Node => {
  const awsvpc = service.networkConfiguration?.awsvpcConfiguration;
  return {
    id: service.serviceArn,
    type: "ecs:service",
    name: service.serviceName,
    region: context.region,
    attachments: [],
    ...readEcsTags(service.tags),
    attrs: definedAttrs({
      resourceId: service.serviceName,
      createdAt: isoTimestamp(service.createdAt),
      clusterArn,
      status: service.status,
      launchType: service.launchType,
      desiredCount: service.desiredCount,
      runningCount: service.runningCount,
      subnetIds: awsvpc === undefined ? undefined : sorted(awsvpc.subnets),
      securityGroupIds: awsvpc === undefined ? undefined : sorted(awsvpc.securityGroups),
    }),
  };
};

const chunks = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

/** Collects one region: clusters, then each cluster's services in batches. */
export const collectEcsRegion = async (client: ECSClient, context: RegionContext): Promise<CollectorResult> => {
  const service = ecsCollector.service;
  const warnings: ScanWarning[] = [];
  const clusterArns = await collectPages(service, "ListClusters", context.region, paginateListClusters({ client }, {}), (page) =>
    z.object({ clusterArns: z.array(z.string()).optional() }).parse(page).clusterArns ?? [],
  );
  if (!clusterArns.ok) {
    return { nodes: [], edges: [], warnings: [clusterArns.warning] };
  }
  if (clusterArns.items.length === 0) {
    return { nodes: [], edges: [], warnings: [] };
  }

  const nodes: Node[] = [];
  const clusters = await collectCall(service, "DescribeClusters", context.region, async () =>
    z
      .object({ clusters: z.array(clusterSchema).optional() })
      .parse(await client.send(new DescribeClustersCommand({ clusters: [...clusterArns.items].sort(), include: ["TAGS"] })))
      .clusters ?? [],
  );
  if (!clusters.ok) {
    return { nodes: [], edges: [], warnings: [clusters.warning] };
  }

  for (const cluster of [...(clusters.items[0] ?? [])].sort((left, right) => compareText(left.clusterArn, right.clusterArn))) {
    nodes.push(normalizeEcsCluster(cluster, context));
    const serviceArns = await collectPages(
      service,
      "ListServices",
      context.region,
      paginateListServices({ client }, { cluster: cluster.clusterArn }),
      (page) => z.object({ serviceArns: z.array(z.string()).optional() }).parse(page).serviceArns ?? [],
    );
    if (!serviceArns.ok) {
      warnings.push(serviceArns.warning);
      continue;
    }
    for (const batch of chunks([...serviceArns.items].sort(compareText), describeServicesBatchSize)) {
      const described = await collectCall(service, "DescribeServices", context.region, async () =>
        z
          .object({ services: z.array(serviceSchema).optional() })
          .parse(
            await client.send(
              new DescribeServicesCommand({ cluster: cluster.clusterArn, services: batch, include: ["TAGS"] }),
            ),
          ).services ?? [],
      );
      if (!described.ok) {
        warnings.push(described.warning);
        continue;
      }
      nodes.push(...(described.items[0] ?? []).map((entry) => normalizeEcsService(entry, cluster.clusterArn, context)));
    }
  }
  return { nodes: nodes.sort((left, right) => compareText(left.id, right.id)), edges: [], warnings };
};
