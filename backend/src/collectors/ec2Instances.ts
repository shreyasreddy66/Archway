import type { Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import {
  compareText,
  definedAttrs,
  ec2Arn,
  nameFrom,
  readTags,
  tagsSchema,
  type Ec2RegionContext,
} from "./ec2Common.js";
import { isoTimestamp, timestampSchema } from "./common/collect.js";

export const instanceSchema = z.object({
  LaunchTime: timestampSchema,
  InstanceId: z.string().min(1),
  InstanceType: z.string().optional(),
  State: z.object({ Name: z.string().optional() }).optional(),
  SubnetId: z.string().optional(),
  VpcId: z.string().optional(),
  Placement: z.object({ AvailabilityZone: z.string().optional() }).optional(),
  PrivateIpAddress: z.string().optional(),
  IamInstanceProfile: z.object({ Arn: z.string().optional() }).optional(),
  SecurityGroups: z.array(z.object({ GroupId: z.string().optional() })).optional(),
  NetworkInterfaces: z.array(z.object({ NetworkInterfaceId: z.string().optional() })).optional(),
  Tags: tagsSchema.optional(),
});

export const reservationPageSchema = z.object({
  Reservations: z.array(z.object({ OwnerId: z.string().optional(), Instances: z.array(instanceSchema).optional() })).optional(),
});

export type Instance = z.infer<typeof instanceSchema>;

/** Instances in these states no longer exist for diagram purposes. */
const goneStates = new Set(["terminated", "shutting-down"]);

export type InstanceInventory = Readonly<{
  context: Ec2RegionContext;
  vpcNodeIds: ReadonlyMap<string, string>;
  subnetNodeIds: ReadonlyMap<string, string>;
  instances: readonly (Instance & Readonly<{ OwnerId?: string | undefined }>)[];
}>;

export type InstanceResult = Readonly<{
  nodes: Node[];
  warnings: ScanWarning[];
  /** Instance ID → node ID, for route and load-balancer target resolution. */
  instanceNodeIds: ReadonlyMap<string, string>;
  /** ENI ID → owning instance node ID. */
  eniOwners: ReadonlyMap<string, string>;
}>;

const ids = (values: ReadonlyArray<Readonly<Record<string, string | undefined>>> | undefined, key: string): string[] =>
  [...new Set((values ?? []).flatMap((value) => (value[key] === undefined ? [] : [value[key]])))].sort();

/**
 * Normalizes EC2 instances. Each instance sits in its own subnet (falling
 * back to its VPC); terminated and shutting-down instances are omitted.
 * User data, console output, and key material are never requested.
 */
export const normalizeInstances = ({ context, vpcNodeIds, subnetNodeIds, instances }: InstanceInventory): InstanceResult => {
  const nodes: Node[] = [];
  const instanceNodeIds = new Map<string, string>();
  const eniOwners = new Map<string, string>();
  let orphaned = 0;

  for (const instance of instances) {
    const state = instance.State?.Name;
    if (state !== undefined && goneStates.has(state)) {
      continue;
    }
    const parentId =
      (instance.SubnetId === undefined ? undefined : subnetNodeIds.get(instance.SubnetId)) ??
      (instance.VpcId === undefined ? undefined : vpcNodeIds.get(instance.VpcId));
    if (parentId === undefined) {
      orphaned += 1;
      continue;
    }
    const tagState = readTags(instance.Tags);
    const networkInterfaceIds = ids(instance.NetworkInterfaces, "NetworkInterfaceId");
    const node: Node = {
      id: ec2Arn(context, "instance", instance.InstanceId, instance.OwnerId),
      type: "ec2:instance",
      name: nameFrom(tagState.tags, instance.InstanceId),
      region: context.region,
      parentId,
      ...(instance.Placement?.AvailabilityZone === undefined ? {} : { az: instance.Placement.AvailabilityZone }),
      attachments: [],
      ...tagState,
      attrs: definedAttrs({
        resourceId: instance.InstanceId,
        createdAt: isoTimestamp(instance.LaunchTime),
        instanceType: instance.InstanceType,
        state,
        vpcId: instance.VpcId,
        subnetId: instance.SubnetId,
        privateIp: instance.PrivateIpAddress,
        instanceProfileArn: instance.IamInstanceProfile?.Arn,
        securityGroupIds: ids(instance.SecurityGroups, "GroupId"),
        networkInterfaceIds,
      }),
    };
    nodes.push(node);
    instanceNodeIds.set(instance.InstanceId, node.id);
    for (const eniId of networkInterfaceIds) {
      eniOwners.set(eniId, node.id);
    }
  }

  const warnings: ScanWarning[] =
    orphaned === 0
      ? []
      : [
          {
            service: "ec2",
            region: context.region,
            code: "missing-parent",
            message: `${orphaned} instance(s) reference a subnet or VPC that was not returned`,
          },
        ];
  return {
    nodes: nodes.sort((left, right) => compareText(left.id, right.id)),
    warnings,
    instanceNodeIds,
    eniOwners,
  };
};
