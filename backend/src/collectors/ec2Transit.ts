import type { CollectorResult, Edge, Node } from "@aws-diagrammer/shared";
import { z } from "zod";

import { compareText, definedAttrs, ec2Arn, nameFrom, readTags, tagsSchema, type Ec2RegionContext } from "./ec2Common.js";
import { externalStubId } from "./ec2Routes.js";

export const transitGatewaySchema = z.object({
  TransitGatewayId: z.string().min(1),
  TransitGatewayArn: z.string().optional(),
  OwnerId: z.string().optional(),
  State: z.string().optional(),
  Tags: tagsSchema.optional(),
});

export const transitGatewayAttachmentSchema = z.object({
  TransitGatewayAttachmentId: z.string().min(1),
  TransitGatewayId: z.string().min(1),
  TransitGatewayOwnerId: z.string().optional(),
  ResourceType: z.string().optional(),
  ResourceId: z.string().optional(),
  State: z.string().optional(),
});

const vpcInfoSchema = z.object({
  VpcId: z.string().optional(),
  OwnerId: z.string().optional(),
  Region: z.string().optional(),
});

export const peeringConnectionSchema = z.object({
  VpcPeeringConnectionId: z.string().min(1),
  RequesterVpcInfo: vpcInfoSchema.optional(),
  AccepterVpcInfo: vpcInfoSchema.optional(),
  Status: z.object({ Code: z.string().optional() }).optional(),
  Tags: tagsSchema.optional(),
});

export type TransitGateway = z.infer<typeof transitGatewaySchema>;
export type TransitGatewayAttachment = z.infer<typeof transitGatewayAttachmentSchema>;
export type PeeringConnection = z.infer<typeof peeringConnectionSchema>;

export type TransitInventory = Readonly<{
  context: Ec2RegionContext;
  vpcNodeIds: ReadonlyMap<string, string>;
  transitGateways: readonly TransitGateway[];
  attachments: readonly TransitGatewayAttachment[];
  peerings: readonly PeeringConnection[];
}>;

export type TransitResult = CollectorResult &
  Readonly<{
    /** Route target ID → node ID for collected transit gateways and peering connections. */
    routeTargets: ReadonlyMap<string, string>;
  }>;

const goneStates = new Set(["deleted", "deleting", "rejected", "failed", "expired"]);

/**
 * Normalizes transit gateways and peering connections, and emits
 * `tgw-attachment` (VPC → transit gateway) and `peering` (requester VPC →
 * accepter VPC) edges. Gateways or VPCs outside the inventory, including other
 * accounts', become external stubs that record their owner.
 */
export const normalizeTransit = (inventory: TransitInventory): TransitResult => {
  const { context } = inventory;
  const nodes = new Map<string, Node>();
  const edges = new Map<string, Edge>();
  const routeTargets = new Map<string, string>();

  const stub = (resourceId: string, kind: string, ownerId: string | undefined, region = context.region): string => {
    const id = externalStubId({ ...context, region }, resourceId);
    if (!nodes.has(id)) {
      nodes.set(id, {
        id,
        type: `external:${kind}`,
        name: resourceId,
        region: context.region,
        attachments: [],
        tags: {},
        tagReadState: "unknown",
        attrs: definedAttrs({
          resourceId,
          external: true,
          ownerAccountId: ownerId,
          crossAccount: ownerId !== undefined && ownerId !== context.accountId ? true : undefined,
          remoteRegion: region === context.region ? undefined : region,
        }),
      });
    }
    return id;
  };

  for (const gateway of inventory.transitGateways.filter((entry) => !goneStates.has(entry.State ?? ""))) {
    const tagState = readTags(gateway.Tags);
    const node: Node = {
      id: gateway.TransitGatewayArn ?? ec2Arn(context, "transit-gateway", gateway.TransitGatewayId, gateway.OwnerId),
      type: "ec2:transit-gateway",
      name: nameFrom(tagState.tags, gateway.TransitGatewayId),
      region: context.region,
      attachments: [],
      ...tagState,
      attrs: definedAttrs({ resourceId: gateway.TransitGatewayId, state: gateway.State, ownerAccountId: gateway.OwnerId }),
    };
    nodes.set(node.id, node);
    routeTargets.set(gateway.TransitGatewayId, node.id);
  }

  for (const attachment of inventory.attachments) {
    if (attachment.ResourceType !== "vpc" || goneStates.has(attachment.State ?? "") || attachment.ResourceId === undefined) {
      continue;
    }
    const vpcNodeId = inventory.vpcNodeIds.get(attachment.ResourceId);
    if (vpcNodeId === undefined) {
      continue;
    }
    const target =
      routeTargets.get(attachment.TransitGatewayId) ??
      stub(attachment.TransitGatewayId, "transit-gateway", attachment.TransitGatewayOwnerId);
    const edge: Edge = {
      source: vpcNodeId,
      target,
      kind: "tgw-attachment",
      origin: "discovered",
      label: attachment.TransitGatewayAttachmentId,
    };
    edges.set(`${edge.source}\u0000${edge.target}\u0000${edge.label ?? ""}`, edge);
  }

  for (const peering of inventory.peerings.filter((entry) => !goneStates.has(entry.Status?.Code ?? ""))) {
    const tagState = readTags(peering.Tags);
    const node: Node = {
      id: ec2Arn(context, "vpc-peering-connection", peering.VpcPeeringConnectionId),
      type: "ec2:vpc-peering-connection",
      name: nameFrom(tagState.tags, peering.VpcPeeringConnectionId),
      region: context.region,
      attachments: [],
      ...tagState,
      attrs: definedAttrs({
        resourceId: peering.VpcPeeringConnectionId,
        status: peering.Status?.Code,
        requesterVpcId: peering.RequesterVpcInfo?.VpcId,
        accepterVpcId: peering.AccepterVpcInfo?.VpcId,
        accepterAccountId: peering.AccepterVpcInfo?.OwnerId,
        accepterRegion: peering.AccepterVpcInfo?.Region,
      }),
    };
    nodes.set(node.id, node);
    routeTargets.set(peering.VpcPeeringConnectionId, node.id);

    const end = (info: PeeringConnection["RequesterVpcInfo"]): string | undefined => {
      if (info?.VpcId === undefined) {
        return undefined;
      }
      const local =
        (info.OwnerId === undefined || info.OwnerId === context.accountId) &&
        (info.Region === undefined || info.Region === context.region);
      return (local ? inventory.vpcNodeIds.get(info.VpcId) : undefined) ?? stub(info.VpcId, "vpc", info.OwnerId, info.Region);
    };
    const source = end(peering.RequesterVpcInfo);
    const target = end(peering.AccepterVpcInfo);
    if (source !== undefined && target !== undefined) {
      const edge: Edge = {
        source,
        target,
        kind: "peering",
        origin: "discovered",
        label: peering.VpcPeeringConnectionId,
      };
      edges.set(`${edge.source}\u0000${edge.target}\u0000${edge.label ?? ""}`, edge);
    }
  }

  return {
    nodes: [...nodes.values()].sort((left, right) => compareText(left.id, right.id)),
    edges: [...edges.entries()].sort(([left], [right]) => compareText(left, right)).map(([, edge]) => edge),
    warnings: [],
    routeTargets,
  };
};
