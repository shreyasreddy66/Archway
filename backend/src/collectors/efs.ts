import {
  DescribeMountTargetSecurityGroupsCommand,
  paginateDescribeFileSystems,
  paginateDescribeMountTargets,
  type EFSClient,
} from "@aws-sdk/client-efs";
import type { CollectorResult, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import {
  collectCall,
  collectPages,
  compareText,
  definedAttrs,
  isoTimestamp,
  nameFrom,
  readTags,
  type RegionContext,
  tagsSchema,
  timestampSchema,
} from "./common/collect.js";

/** Collector declaration: file systems, mount targets, and their security groups. */
export const efsCollector = {
  service: "elasticfilesystem",
  regionScope: "regional",
  iamActions: [
    "elasticfilesystem:DescribeFileSystems",
    "elasticfilesystem:DescribeMountTargetSecurityGroups",
    "elasticfilesystem:DescribeMountTargets",
  ],
} as const;

const fileSystemSchema = z.object({
  CreationTime: timestampSchema,
  FileSystemId: z.string().min(1),
  FileSystemArn: z.string().min(1),
  Name: z.string().optional(),
  LifeCycleState: z.string().optional(),
  PerformanceMode: z.string().optional(),
  ThroughputMode: z.string().optional(),
  Encrypted: z.boolean().optional(),
  Tags: tagsSchema.optional(),
});

const mountTargetSchema = z.object({
  MountTargetId: z.string().min(1),
  SubnetId: z.string().min(1),
  VpcId: z.string().optional(),
  AvailabilityZoneName: z.string().optional(),
  IpAddress: z.string().optional(),
});

type FileSystem = z.infer<typeof fileSystemSchema>;
type MountTarget = z.infer<typeof mountTargetSchema> & Readonly<{ securityGroupIds: readonly string[] }>;

/** One node per file system; mount-target subnets drive placement (decision C6). */
export const normalizeFileSystem = (
  fileSystem: FileSystem,
  mountTargets: readonly MountTarget[] | undefined,
  context: RegionContext,
): Node => {
  const tagState = readTags(fileSystem.Tags);
  const targets = [...(mountTargets ?? [])].sort((left, right) => compareText(left.SubnetId, right.SubnetId));
  return {
    id: fileSystem.FileSystemArn,
    type: "efs:file-system",
    name: fileSystem.Name ?? nameFrom(tagState.tags, fileSystem.FileSystemId),
    region: context.region,
    attachments: [],
    ...tagState,
    attrs: definedAttrs({
      resourceId: fileSystem.FileSystemId,
      createdAt: isoTimestamp(fileSystem.CreationTime),
      state: fileSystem.LifeCycleState,
      performanceMode: fileSystem.PerformanceMode,
      throughputMode: fileSystem.ThroughputMode,
      encrypted: fileSystem.Encrypted,
      mountTargetsKnown: mountTargets !== undefined,
      vpcId: targets[0]?.VpcId,
      subnetIds: [...new Set(targets.map((target) => target.SubnetId))],
      securityGroupIds: [...new Set(targets.flatMap((target) => target.securityGroupIds))].sort(compareText),
      mountTargets: targets.map((target) =>
        definedAttrs({
          mountTargetId: target.MountTargetId,
          subnetId: target.SubnetId,
          availabilityZone: target.AvailabilityZoneName,
          ipAddress: target.IpAddress,
        }) as Record<string, string>,
      ),
    }),
  };
};

export const collectEfsRegion = async (client: EFSClient, context: RegionContext): Promise<CollectorResult> => {
  const service = efsCollector.service;
  const fileSystems = await collectPages(service, "DescribeFileSystems", context.region, paginateDescribeFileSystems({ client }, {}), (page) =>
    z.object({ FileSystems: z.array(fileSystemSchema).optional() }).parse(page).FileSystems ?? [],
  );
  if (!fileSystems.ok) {
    return { nodes: [], edges: [], warnings: [fileSystems.warning] };
  }
  const warnings: ScanWarning[] = [];
  const nodes: Node[] = [];
  for (const fileSystem of fileSystems.items) {
    const targets = await collectPages(
      service,
      "DescribeMountTargets",
      context.region,
      paginateDescribeMountTargets({ client }, { FileSystemId: fileSystem.FileSystemId }),
      (page) => z.object({ MountTargets: z.array(mountTargetSchema).optional() }).parse(page).MountTargets ?? [],
    );
    if (!targets.ok) {
      warnings.push(targets.warning);
      nodes.push(normalizeFileSystem(fileSystem, undefined, context));
      continue;
    }
    const withGroups: MountTarget[] = [];
    for (const target of targets.items) {
      const groups = await collectCall(service, "DescribeMountTargetSecurityGroups", context.region, async () =>
        z
          .object({ SecurityGroups: z.array(z.string()).optional() })
          .parse(await client.send(new DescribeMountTargetSecurityGroupsCommand({ MountTargetId: target.MountTargetId })))
          .SecurityGroups ?? [],
      );
      if (!groups.ok) {
        warnings.push(groups.warning);
      }
      withGroups.push({ ...target, securityGroupIds: groups.ok ? (groups.items[0] ?? []) : [] });
    }
    nodes.push(normalizeFileSystem(fileSystem, withGroups, context));
  }
  return { nodes: nodes.sort((left, right) => compareText(left.id, right.id)), edges: [], warnings };
};
