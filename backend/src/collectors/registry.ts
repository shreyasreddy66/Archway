import { AutoScalingClient } from "@aws-sdk/client-auto-scaling";
import { EC2Client } from "@aws-sdk/client-ec2";
import { ECSClient } from "@aws-sdk/client-ecs";
import { EKSClient } from "@aws-sdk/client-eks";
import { ElasticLoadBalancingV2Client } from "@aws-sdk/client-elastic-load-balancing-v2";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { RDSClient } from "@aws-sdk/client-rds";
import { ResourceGroupsTaggingAPIClient } from "@aws-sdk/client-resource-groups-tagging-api";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { EFSClient } from "@aws-sdk/client-efs";
import { ElastiCacheClient } from "@aws-sdk/client-elasticache";
import { OpenSearchClient } from "@aws-sdk/client-opensearch";
import type { AwsIdentity } from "@aws-diagrammer/shared";
import type { AwsCredentialIdentityProvider } from "@smithy/types";

import { buildAwsClientConfig, type AwsClientRuntimeConfig } from "../aws/clientConfig.js";
import { resolveCredentialProvider } from "../aws/credentials.js";
import { loadImplicitGlobalRegion } from "../aws/regions.js";
import type { EndpointOverrides } from "../aws/endpoints.js";
import type { CollectorUnit, CollectorUnitResult, ScanRequest } from "../scan/runScan.js";
import { autoscalingCollector, collectAutoScalingRegion } from "./autoscaling.js";
import type { RegionContext } from "./common/collect.js";
import { collectEc2Region, ec2Collector } from "./ec2.js";
import { collectEcsRegion, ecsCollector } from "./ecs.js";
import { collectEksRegion, eksCollector } from "./eks.js";
import { collectElbRegion, elbCollector } from "./elb.js";
import { collectLambdaRegion, lambdaCollector } from "./lambda.js";
import { collectRdsRegion, rdsCollector } from "./rds.js";
import { collectDynamoDbRegion, dynamodbCollector } from "./dynamodb.js";
import { collectS3, s3Collector } from "./s3.js";
import { collectEfsRegion, efsCollector } from "./efs.js";
import { collectElastiCacheRegion, elasticacheCollector } from "./elasticache.js";
import { collectOpenSearchRegion, opensearchCollector } from "./opensearch.js";
import { collectTaggingRegion, taggingCollector } from "./tagging.js";

export type SdkClientConfig = AwsClientRuntimeConfig & Readonly<{ credentials: AwsCredentialIdentityProvider }>;

/** What a collector needs to run once: its scope and a client-config factory. */
export type CollectorEnvironment = Readonly<{
  context: RegionContext;
  /** Selected regions; global collectors use them to filter what they report. */
  regions: readonly string[];
  /** Partition-aware, adaptive-retry config for an endpoint service (default: `context.region`). */
  clientConfig: (endpointService: string, region?: string) => Promise<SdkClientConfig>;
}>;

export type CollectorDefinition = Readonly<{
  service: string;
  regionScope: "regional" | "global";
  iamActions: readonly string[];
  collect: (environment: CollectorEnvironment) => Promise<CollectorUnitResult>;
}>;

/** Every collector the scan runs (decision C1). New collectors are added here. */
export const collectorRegistry: readonly CollectorDefinition[] = [
  {
    ...ec2Collector,
    collect: async ({ context, clientConfig }) =>
      collectEc2Region(new EC2Client(await clientConfig("ec2")), context),
  },
  {
    ...autoscalingCollector,
    collect: async ({ context, clientConfig }) =>
      collectAutoScalingRegion(new AutoScalingClient(await clientConfig("autoscaling")), context),
  },
  {
    ...elbCollector,
    collect: async ({ context, clientConfig }) =>
      collectElbRegion(new ElasticLoadBalancingV2Client(await clientConfig("elasticloadbalancing")), context),
  },
  {
    ...eksCollector,
    collect: async ({ context, clientConfig }) => collectEksRegion(new EKSClient(await clientConfig("eks")), context),
  },
  {
    ...ecsCollector,
    collect: async ({ context, clientConfig }) => collectEcsRegion(new ECSClient(await clientConfig("ecs")), context),
  },
  {
    ...lambdaCollector,
    collect: async ({ context, clientConfig }) =>
      collectLambdaRegion(new LambdaClient(await clientConfig("lambda")), context),
  },
  {
    ...rdsCollector,
    collect: async ({ context, clientConfig }) => collectRdsRegion(new RDSClient(await clientConfig("rds")), context),
  },
  {
    ...dynamodbCollector,
    collect: async (environment) =>
      collectDynamoDbRegion(new DynamoDBClient(await environment.clientConfig("dynamodb")), environment.context),
  },
  {
    ...s3Collector,
    collect: async (environment) =>
      collectS3({
        client: new S3Client(await environment.clientConfig("s3")),
        clientFor: async (region) => new S3Client(await environment.clientConfig("s3", region)),
        context: environment.context,
        selectedRegions: environment.regions,
        implicitGlobalRegion: await loadImplicitGlobalRegion(environment.context.partition),
      }),
  },
  {
    ...efsCollector,
    collect: async (environment) =>
      collectEfsRegion(new EFSClient(await environment.clientConfig("elasticfilesystem")), environment.context),
  },
  {
    ...elasticacheCollector,
    collect: async (environment) =>
      collectElastiCacheRegion(new ElastiCacheClient(await environment.clientConfig("elasticache")), environment.context),
  },
  {
    ...opensearchCollector,
    collect: async (environment) =>
      collectOpenSearchRegion(new OpenSearchClient(await environment.clientConfig("es")), environment.context),
  },
  {
    ...taggingCollector,
    collect: async ({ context, clientConfig }) => {
      const { regionTags, warnings } = await collectTaggingRegion(
        new ResourceGroupsTaggingAPIClient(await clientConfig("tagging")),
        context.region,
      );
      return { nodes: [], edges: [], warnings, regionTags };
    },
  },
];

/** Identity-confirmation actions that are not owned by any collector. */
export const identityActions: readonly string[] = [
  "iam:ListAccountAliases",
  "sts:AssumeRole",
  "sts:GetCallerIdentity",
];

/** The least-privilege policy's action set: every collector's plus identity's. */
export const declaredActions = (registry: readonly CollectorDefinition[] = collectorRegistry): string[] =>
  [...new Set([...registry.flatMap((collector) => collector.iamActions), ...identityActions])].sort();

/**
 * Expands the registry into scan units: each regional collector once per
 * selected region, each global collector once (run in the first region).
 */
export const collectorUnits = (
  registry: readonly CollectorDefinition[],
  identity: AwsIdentity,
  regions: readonly string[],
  environmentFor: (context: RegionContext) => CollectorEnvironment,
): CollectorUnit[] =>
  registry.flatMap((collector): CollectorUnit[] => {
    const contexts =
      collector.regionScope === "regional" ? regions : regions.length === 0 ? [] : [regions[0] ?? ""];
    return contexts.map((region) => ({
      service: collector.service,
      region: collector.regionScope === "regional" ? region : undefined,
      run: () =>
        collector.collect(
          environmentFor({ partition: identity.partition, accountId: identity.accountId, region }),
        ),
    }));
  });

export type RegistryScanDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  loadOverrides: () => Promise<EndpointOverrides>;
  resolveCredentials?: typeof resolveCredentialProvider;
  registry?: readonly CollectorDefinition[];
}>;

/** Production unit factory: credentials resolved once per job, configs per unit. */
export const registryCollectorUnits =
  (dependencies: RegistryScanDependencies) =>
  (request: ScanRequest, identity: AwsIdentity, regions: readonly string[]): CollectorUnit[] => {
    const resolveCredentials = dependencies.resolveCredentials ?? resolveCredentialProvider;
    const { provider } = resolveCredentials({
      environment: dependencies.environment,
      ...(request.profile === undefined ? {} : { profile: request.profile }),
      ...(request.roleArn === undefined ? {} : { roleArn: request.roleArn }),
      ...(request.externalId === undefined ? {} : { externalId: request.externalId }),
    });
    return collectorUnits(dependencies.registry ?? collectorRegistry, identity, regions, (context) => ({
      context,
      regions,
      clientConfig: async (endpointService, region = context.region) => ({
        ...(await buildAwsClientConfig({
          environment: dependencies.environment,
          overrides: await dependencies.loadOverrides(),
          partition: identity.partition,
          region,
          service: endpointService,
        })),
        credentials: provider,
      }),
    }));
  };
