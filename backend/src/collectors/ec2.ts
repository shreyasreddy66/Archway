import {
  paginateDescribeSubnets,
  paginateDescribeVpcs,
  type EC2Client,
} from "@aws-sdk/client-ec2";
import type { AwsPartition, CollectorResult, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

/** Collector declaration: one regional EC2 collector and the IAM actions it calls. */
export const ec2Collector = {
  service: "ec2",
  regionScope: "regional",
  iamActions: ["ec2:DescribeSubnets", "ec2:DescribeVpcs"],
} as const;

export type Ec2RegionContext = Readonly<{
  partition: AwsPartition;
  accountId: string;
  region: string;
}>;

export type Ec2CollectorInput = Readonly<{
  partition: AwsPartition;
  accountId: string;
  regions: readonly string[];
  createClient: (region: string) => EC2Client;
}>;

const tagsSchema = z.array(z.object({ Key: z.string().optional(), Value: z.string().optional() }));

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

type Vpc = z.infer<typeof vpcSchema>;
type Subnet = z.infer<typeof subnetSchema>;
type Tags = z.infer<typeof tagsSchema>;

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
const readTags = (tags: Tags | undefined): Pick<Node, "tags" | "tagReadState"> =>
  tags === undefined
    ? { tags: {}, tagReadState: "unknown" }
    : {
        tags: Object.fromEntries(
          tags.flatMap(({ Key, Value }) => (Key === undefined ? [] : [[Key, Value ?? ""]])),
        ),
        tagReadState: "known",
      };

const nameFrom = (tags: Readonly<Record<string, string>>, fallback: string): string => {
  const name = tags.Name?.trim();
  return name === undefined || name === "" ? fallback : name;
};

const definedAttrs = (attrs: Record<string, string | boolean | undefined>) =>
  Object.fromEntries(Object.entries(attrs).filter(([, value]) => value !== undefined)) as Record<
    string,
    string | boolean
  >;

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

/** Collects one region. VPC failure skips subnets, which need a VPC parent. */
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
  const vpcIds = new Map(vpcs.items.map((vpc, index) => [vpc.VpcId, vpcNodes[index]?.id ?? ""]));

  const subnets = await collectPages(
    "DescribeSubnets",
    context.region,
    paginateDescribeSubnets({ client }, {}),
    (page) => subnetPageSchema.parse(page).Subnets ?? [],
  );
  if (!subnets.ok) {
    return { nodes: vpcNodes, edges: [], warnings: [subnets.warning] };
  }
  const subnetNodes = subnets.items.flatMap((subnet) => {
    const vpcNodeId = vpcIds.get(subnet.VpcId);
    return vpcNodeId === undefined ? [] : [normalizeSubnet(subnet, vpcNodeId, context)];
  });
  const orphaned = subnets.items.length - subnetNodes.length;
  const warnings: ScanWarning[] =
    orphaned === 0
      ? []
      : [
          {
            service: "ec2",
            region: context.region,
            code: "missing-parent",
            message: `${orphaned} subnet(s) reference a VPC that was not returned`,
          },
        ];

  return { nodes: [...vpcNodes, ...subnetNodes], edges: [], warnings };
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
