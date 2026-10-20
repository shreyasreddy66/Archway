import {
  paginateDescribeInternetGateways,
  paginateDescribeNatGateways,
  paginateDescribeRouteTables,
  paginateDescribeSubnets,
  paginateDescribeVpcEndpoints,
  paginateDescribeVpcs,
  type EC2Client,
} from "@aws-sdk/client-ec2";
import type { AwsPartition, CollectorResult, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import {
  definedAttrs,
  ec2Arn,
  nameFrom,
  readTags,
  tagsSchema,
  type Ec2RegionContext,
} from "./ec2Common.js";

import { normalizeEndpoints, vpcEndpointSchema } from "./ec2Endpoints.js";
import {
  internetGatewaySchema,
  natGatewaySchema,
  normalizeRouteNetwork,
  routeTableSchema,
} from "./ec2Routes.js";

export type { Ec2RegionContext } from "./ec2Common.js";

/** Collector declaration: one regional EC2 collector and the IAM actions it calls. */
export const ec2Collector = {
  service: "ec2",
  regionScope: "regional",
  iamActions: [
    "ec2:DescribeInternetGateways",
    "ec2:DescribeNatGateways",
    "ec2:DescribeRouteTables",
    "ec2:DescribeSubnets",
    "ec2:DescribeVpcEndpoints",
    "ec2:DescribeVpcs",
  ],
} as const;

export type Ec2CollectorInput = Readonly<{
  partition: AwsPartition;
  accountId: string;
  regions: readonly string[];
  createClient: (region: string) => EC2Client;
}>;

const vpcSchema = z.object({
  VpcId: z.string().min(1),
  OwnerId: z.string().optional(),
  CidrBlock: z.string().optional(),
  IsDefault: z.boolean().optional(),
  State: z.string().optional(),
  Tags: tagsSchema.optional(),
});

const subnetSchema = z.object({
  SubnetId: z.string().min(1),
  SubnetArn: z.string().optional(),
  VpcId: z.string().min(1),
  OwnerId: z.string().optional(),
  AvailabilityZone: z.string().min(1),
  AvailabilityZoneId: z.string().optional(),
  CidrBlock: z.string().optional(),
  MapPublicIpOnLaunch: z.boolean().optional(),
  State: z.string().optional(),
  Tags: tagsSchema.optional(),
});

const vpcPageSchema = z.object({ Vpcs: z.array(vpcSchema).optional() });
const subnetPageSchema = z.object({ Subnets: z.array(subnetSchema).optional() });
const routeTablePageSchema = z.object({ RouteTables: z.array(routeTableSchema).optional() });
const internetGatewayPageSchema = z.object({
  InternetGateways: z.array(internetGatewaySchema).optional(),
});
const natGatewayPageSchema = z.object({ NatGateways: z.array(natGatewaySchema).optional() });
const vpcEndpointPageSchema = z.object({ VpcEndpoints: z.array(vpcEndpointSchema).optional() });

type Vpc = z.infer<typeof vpcSchema>;
type Subnet = z.infer<typeof subnetSchema>;
export const normalizeVpc = (vpc: Vpc, context: Ec2RegionContext): Node => {
  const tagState = readTags(vpc.Tags);
  return {
    id: ec2Arn(context, "vpc", vpc.VpcId, vpc.OwnerId),
    type: "ec2:vpc",
    name: nameFrom(tagState.tags, vpc.VpcId),
    region: context.region,
    attachments: [],
    ...tagState,
    attrs: definedAttrs({
      resourceId: vpc.VpcId,
      cidr: vpc.CidrBlock,
      isDefault: vpc.IsDefault,
      state: vpc.State,
    }),
  };
};

export const normalizeSubnet = (subnet: Subnet, vpcNodeId: string, context: Ec2RegionContext): Node => {
  const tagState = readTags(subnet.Tags);
  return {
    id: subnet.SubnetArn ?? ec2Arn(context, "subnet", subnet.SubnetId, subnet.OwnerId),
    type: "ec2:subnet",
    name: nameFrom(tagState.tags, subnet.SubnetId),
    region: context.region,
    az: subnet.AvailabilityZone,
    parentId: vpcNodeId,
    attachments: [],
    ...tagState,
    attrs: definedAttrs({
      resourceId: subnet.SubnetId,
      vpcId: subnet.VpcId,
      cidr: subnet.CidrBlock,
      availabilityZoneId: subnet.AvailabilityZoneId,
      mapPublicIpOnLaunch: subnet.MapPublicIpOnLaunch,
      state: subnet.State,
    }),
  };
};

const errorName = (error: unknown): string =>
  typeof error === "object" && error !== null && "name" in error && typeof error.name === "string"
    ? error.name
    : "";

const accessDeniedNames = new Set(["AccessDenied", "AccessDeniedException", "UnauthorizedOperation"]);
const throttlingNames = new Set([
  "Throttling",
  "ThrottlingException",
  "RequestLimitExceeded",
  "TooManyRequestsException",
]);

/** Maps an SDK failure to a sanitized warning; the raw message is never kept. */
export const warningFor = (operation: string, region: string, error: unknown): ScanWarning => {
  const name = errorName(error);
  if (accessDeniedNames.has(name)) {
    return { service: "ec2", region, code: "access-denied", message: `${operation} was denied` };
  }
  if (throttlingNames.has(name)) {
    return {
      service: "ec2",
      region,
      code: "throttled",
      message: `${operation} was throttled after retries`,
    };
  }
  if (name === "ZodError") {
    return {
      service: "ec2",
      region,
      code: "invalid-response",
      message: `${operation} returned an unexpected response`,
    };
  }
  return { service: "ec2", region, code: "region-failed", message: `${operation} failed in ${region}` };
};

type Outcome<T> = Readonly<{ ok: true; items: T[] } | { ok: false; warning: ScanWarning }>;

const collectPages = async <T>(
  operation: string,
  region: string,
  pages: AsyncIterable<unknown>,
  itemsOf: (page: unknown) => T[],
): Promise<Outcome<T>> => {
  try {
    const items: T[] = [];
    for await (const page of pages) {
      items.push(...itemsOf(page));
    }
    return { ok: true, items };
  } catch (error: unknown) {
    return { ok: false, warning: warningFor(operation, region, error) };
  }
};

/**
 * Collects one region. A VPC failure ends the region (nothing can be placed);
 * any later failure keeps what was collected and adds a warning.
 */
export const collectEc2Region = async (
  client: EC2Client,
  context: Ec2RegionContext,
): Promise<CollectorResult> => {
  const vpcs = await collectPages("DescribeVpcs", context.region, paginateDescribeVpcs({ client }, {}), (page) =>
    vpcPageSchema.parse(page).Vpcs ?? [],
  );
  if (!vpcs.ok) {
    return { nodes: [], edges: [], warnings: [vpcs.warning] };
  }
  const vpcNodes = vpcs.items.map((vpc) => normalizeVpc(vpc, context));
  const vpcNodeIds = new Map(vpcs.items.map((vpc, index) => [vpc.VpcId, vpcNodes[index]?.id ?? ""]));
  const warnings: ScanWarning[] = [];

  const [subnets, routeTables, internetGateways, natGateways, endpoints] = await Promise.all([
    collectPages("DescribeSubnets", context.region, paginateDescribeSubnets({ client }, {}), (page) =>
      subnetPageSchema.parse(page).Subnets ?? [],
    ),
    collectPages("DescribeRouteTables", context.region, paginateDescribeRouteTables({ client }, {}), (page) =>
      routeTablePageSchema.parse(page).RouteTables ?? [],
    ),
    collectPages(
      "DescribeInternetGateways",
      context.region,
      paginateDescribeInternetGateways({ client }, {}),
      (page) => internetGatewayPageSchema.parse(page).InternetGateways ?? [],
    ),
    collectPages("DescribeNatGateways", context.region, paginateDescribeNatGateways({ client }, {}), (page) =>
      natGatewayPageSchema.parse(page).NatGateways ?? [],
    ),
    collectPages("DescribeVpcEndpoints", context.region, paginateDescribeVpcEndpoints({ client }, {}), (page) =>
      vpcEndpointPageSchema.parse(page).VpcEndpoints ?? [],
    ),
  ]);
  for (const outcome of [subnets, routeTables, internetGateways, natGateways, endpoints]) {
    if (!outcome.ok) {
      warnings.push(outcome.warning);
    }
  }

  const subnetItems = subnets.ok ? subnets.items : [];
  const placedSubnets = subnetItems.flatMap((subnet) => {
    const vpcNodeId = vpcNodeIds.get(subnet.VpcId);
    return vpcNodeId === undefined ? [] : [{ subnet, node: normalizeSubnet(subnet, vpcNodeId, context) }];
  });
  const subnetNodes = placedSubnets.map(({ node }) => node);
  const orphaned = subnetItems.length - subnetNodes.length;
  if (orphaned > 0) {
    warnings.push({
      service: "ec2",
      region: context.region,
      code: "missing-parent",
      message: `${orphaned} subnet(s) reference a VPC that was not returned`,
    });
  }

  const collectedSubnets = placedSubnets.map(({ subnet, node }) => ({
    subnetId: subnet.SubnetId,
    vpcId: subnet.VpcId,
    nodeId: node.id,
    az: subnet.AvailabilityZone,
  }));
  const routeTableItems = routeTables.ok ? routeTables.items : [];
  const routing = normalizeRouteNetwork({
    context,
    vpcNodeIds,
    subnets: collectedSubnets,
    routeTables: routeTableItems,
    internetGateways: internetGateways.ok ? internetGateways.items : undefined,
    natGateways: natGateways.ok ? natGateways.items : undefined,
  });
  const endpointResult = normalizeEndpoints({
    context,
    vpcNodeIds,
    subnets: collectedSubnets,
    routeTables: routeTableItems,
    endpoints: endpoints.ok ? endpoints.items : undefined,
  });

  return {
    nodes: [...vpcNodes, ...subnetNodes, ...routing.nodes, ...endpointResult.nodes],
    edges: [...routing.edges, ...endpointResult.edges],
    warnings: [...warnings, ...routing.warnings, ...endpointResult.warnings],
  };
};

/** Collects every requested region; one region's failure never rejects the rest. */
export const collectEc2 = async (input: Ec2CollectorInput): Promise<CollectorResult> => {
  const results = await Promise.all(
    input.regions.map((region) =>
      collectEc2Region(input.createClient(region), {
        partition: input.partition,
        accountId: input.accountId,
        region,
      }).catch(
        (error: unknown): CollectorResult => ({
          nodes: [],
          edges: [],
          warnings: [warningFor("EC2 collection", region, error)],
        }),
      ),
    ),
  );
  return {
    nodes: results.flatMap((result) => result.nodes),
    edges: results.flatMap((result) => result.edges),
    warnings: results.flatMap((result) => result.warnings),
  };
};
