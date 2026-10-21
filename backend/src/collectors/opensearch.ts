import { DescribeDomainsCommand, ListDomainNamesCommand, type OpenSearchClient } from "@aws-sdk/client-opensearch";
import type { CollectorResult, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import { collectCall, compareText, definedAttrs, readTags, type RegionContext } from "./common/collect.js";

/** Collector declaration: OpenSearch (and legacy Elasticsearch) domains under the `es` prefix (decision C16). */
export const opensearchCollector = {
  service: "es",
  regionScope: "regional",
  iamActions: ["es:DescribeDomains", "es:ListDomainNames"],
} as const;

/** `DescribeDomains` accepts at most 5 domain names per call. */
export const describeDomainsBatchSize = 5;

/** Access policies and advanced security options are not parsed and never stored. */
const domainSchema = z.object({
  DomainName: z.string().min(1),
  ARN: z.string().min(1),
  EngineVersion: z.string().optional(),
  Deleted: z.boolean().optional(),
  Processing: z.boolean().optional(),
  VPCOptions: z
    .object({
      VPCId: z.string().optional(),
      SubnetIds: z.array(z.string()).optional(),
      SecurityGroupIds: z.array(z.string()).optional(),
    })
    .optional(),
  ClusterConfig: z
    .object({
      InstanceType: z.string().optional(),
      InstanceCount: z.number().optional(),
      ZoneAwarenessEnabled: z.boolean().optional(),
    })
    .optional(),
});

type Domain = z.infer<typeof domainSchema>;

const sorted = (values: readonly string[] | undefined): string[] => [...new Set(values ?? [])].sort(compareText);

/** VPC domains list subnets for placement; public domains go to the regional band (decision C5). */
export const normalizeDomain = (domain: Domain, context: RegionContext): Node => {
  const vpc = domain.VPCOptions?.VPCId === undefined ? undefined : domain.VPCOptions;
  return {
    id: domain.ARN,
    type: "opensearch:domain",
    name: domain.DomainName,
    region: context.region,
    attachments: [],
    ...readTags(undefined),
    attrs: definedAttrs({
      resourceId: domain.DomainName,
      engineVersion: domain.EngineVersion,
      processing: domain.Processing,
      instanceType: domain.ClusterConfig?.InstanceType,
      instanceCount: domain.ClusterConfig?.InstanceCount,
      zoneAwareness: domain.ClusterConfig?.ZoneAwarenessEnabled,
      vpcId: vpc?.VPCId,
      subnetIds: vpc === undefined ? undefined : sorted(vpc.SubnetIds),
      securityGroupIds: vpc === undefined ? undefined : sorted(vpc.SecurityGroupIds),
    }),
  };
};

const chunks = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

export const collectOpenSearchRegion = async (client: OpenSearchClient, context: RegionContext): Promise<CollectorResult> => {
  const service = opensearchCollector.service;
  const names = await collectCall(service, "ListDomainNames", context.region, async () =>
    z
      .object({ DomainNames: z.array(z.object({ DomainName: z.string().min(1) })).optional() })
      .parse(await client.send(new ListDomainNamesCommand({}))).DomainNames ?? [],
  );
  if (!names.ok) {
    return { nodes: [], edges: [], warnings: [names.warning] };
  }
  const warnings: ScanWarning[] = [];
  const nodes: Node[] = [];
  const domainNames = sorted((names.items[0] ?? []).map((entry) => entry.DomainName));
  for (const batch of chunks(domainNames, describeDomainsBatchSize)) {
    const described = await collectCall(service, "DescribeDomains", context.region, async () =>
      z
        .object({ DomainStatusList: z.array(domainSchema).optional() })
        .parse(await client.send(new DescribeDomainsCommand({ DomainNames: batch }))).DomainStatusList ?? [],
    );
    if (!described.ok) {
      warnings.push(described.warning);
      continue;
    }
    nodes.push(...(described.items[0] ?? []).filter((domain) => domain.Deleted !== true).map((domain) => normalizeDomain(domain, context)));
  }
  return { nodes: nodes.sort((left, right) => compareText(left.id, right.id)), edges: [], warnings };
};
