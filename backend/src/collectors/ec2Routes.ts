import type { CollectorResult, Edge, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import {
  compareText,
  definedAttrs,
  ec2Arn,
  nameFrom,
  readTags,
  tagsSchema,
  type Ec2RegionContext,
  type Ec2Tags,
} from "./ec2Common.js";

const routeSchema = z.object({
  DestinationCidrBlock: z.string().optional(),
  DestinationIpv6CidrBlock: z.string().optional(),
  DestinationPrefixListId: z.string().optional(),
  GatewayId: z.string().optional(),
  NatGatewayId: z.string().optional(),
  NetworkInterfaceId: z.string().optional(),
  InstanceId: z.string().optional(),
  TransitGatewayId: z.string().optional(),
  VpcPeeringConnectionId: z.string().optional(),
  EgressOnlyInternetGatewayId: z.string().optional(),
  CarrierGatewayId: z.string().optional(),
  LocalGatewayId: z.string().optional(),
  Origin: z.string().optional(),
  State: z.string().optional(),
});

export const routeTableSchema = z.object({
  RouteTableId: z.string().min(1),
  VpcId: z.string().min(1),
  OwnerId: z.string().optional(),
  Associations: z
    .array(
      z.object({
        Main: z.boolean().optional(),
        SubnetId: z.string().optional(),
        AssociationState: z.object({ State: z.string().optional() }).optional(),
      }),
    )
    .optional(),
  Routes: z.array(routeSchema).optional(),
  PropagatingVgws: z.array(z.object({ GatewayId: z.string().optional() })).optional(),
  Tags: tagsSchema.optional(),
});

export const internetGatewaySchema = z.object({
  InternetGatewayId: z.string().min(1),
  OwnerId: z.string().optional(),
  Attachments: z.array(z.object({ VpcId: z.string().optional(), State: z.string().optional() })).optional(),
  Tags: tagsSchema.optional(),
});

export const natGatewaySchema = z.object({
  NatGatewayId: z.string().min(1),
  SubnetId: z.string().optional(),
  VpcId: z.string().optional(),
  State: z.string().optional(),
  ConnectivityType: z.string().optional(),
  Tags: tagsSchema.optional(),
});

export type RouteTable = z.infer<typeof routeTableSchema>;
export type InternetGateway = z.infer<typeof internetGatewaySchema>;
export type NatGateway = z.infer<typeof natGatewaySchema>;
type Route = z.infer<typeof routeSchema>;

export type CollectedSubnet = Readonly<{ subnetId: string; vpcId: string; nodeId: string; az: string }>;

export type RouteInventory = Readonly<{
  context: Ec2RegionContext;
  vpcNodeIds: ReadonlyMap<string, string>;
  subnets: readonly CollectedSubnet[];
  routeTables: readonly RouteTable[];
  /** Undefined when the gateway list could not be read; targets become stubs. */
  internetGateways: readonly InternetGateway[] | undefined;
  natGateways: readonly NatGateway[] | undefined;
  /** Collected instances (instance ID → node) so routes target them, not stubs. */
  instanceNodeIds?: ReadonlyMap<string, string>;
  /** ENIs owned by collected instances (ENI ID → instance node). */
  eniOwners?: ReadonlyMap<string, string>;
  /** Other collected route targets (transit gateways, peering connections). */
  extraTargets?: ReadonlyMap<string, string>;
}>;

const resourceNode = (
  fields: Pick<Node, "id" | "type" | "region"> & Partial<Pick<Node, "az" | "parentId">>,
  resourceId: string,
  tags: Ec2Tags | undefined,
  attrs: Parameters<typeof definedAttrs>[0],
): Node => {
  const tagState = readTags(tags);
  return {
    ...fields,
    name: nameFrom(tagState.tags, resourceId),
    attachments: [],
    ...tagState,
    attrs: definedAttrs({ resourceId, ...attrs }),
  };
};

/** External target kinds a route can point at outside the collected inventory. */
const externalKinds = [
  ["InstanceId", "instance"],
  ["NetworkInterfaceId", "network-interface"],
  ["TransitGatewayId", "transit-gateway"],
  ["VpcPeeringConnectionId", "vpc-peering-connection"],
  ["EgressOnlyInternetGatewayId", "egress-only-internet-gateway"],
  ["CarrierGatewayId", "carrier-gateway"],
  ["LocalGatewayId", "local-gateway"],
] as const;

const gatewayIdKind = (gatewayId: string): string | undefined => {
  if (gatewayId.startsWith("igw-")) return "internet-gateway";
  if (gatewayId.startsWith("vgw-")) return "vpn-gateway";
  return undefined;
};

export const externalStubId = (context: Ec2RegionContext, targetId: string): string =>
  `external:${context.partition}:${context.region}:${targetId}`;

export type RouteTarget = Readonly<{ id: string; kind: string }>;

/**
 * The route's target, or undefined for `local` routes and VPC endpoint routes
 * (endpoints are modeled by their own collector slice). Instance routes carry
 * both instance and ENI IDs; the instance wins.
 */
export const routeTarget = (route: Route): RouteTarget | undefined => {
  if (route.NatGatewayId !== undefined) {
    return { id: route.NatGatewayId, kind: "nat-gateway" };
  }
  for (const [field, kind] of externalKinds) {
    const id = route[field];
    if (id !== undefined) {
      return { id, kind };
    }
  }
  const gatewayId = route.GatewayId;
  if (gatewayId === undefined || gatewayId === "local" || gatewayId.startsWith("vpce-")) {
    return undefined;
  }
  return { id: gatewayId, kind: gatewayIdKind(gatewayId) ?? "gateway" };
};

export const routeDestination = (route: Route): string | undefined =>
  route.DestinationCidrBlock ?? route.DestinationIpv6CidrBlock ?? route.DestinationPrefixListId;

/** The table governing each subnet: its explicit association, else the VPC's main table. */
export const routeTableForSubnet = (
  subnet: CollectedSubnet,
  routeTables: readonly RouteTable[],
): RouteTable | undefined => {
  const associated = (table: RouteTable, test: (association: NonNullable<RouteTable["Associations"]>[number]) => boolean) =>
    (table.Associations ?? []).some(
      (association) => association.AssociationState?.State !== "disassociated" && test(association),
    );
  return (
    routeTables.find((table) => associated(table, (association) => association.SubnetId === subnet.subnetId)) ??
    routeTables.find(
      (table) => table.VpcId === subnet.vpcId && associated(table, (association) => association.Main === true),
    )
  );
};

/**
 * Records each subnet's governing route table as the attribute `routeTableId`
 * (decision D11 as amended): its explicit association, else the VPC's main
 * table. Subnets with neither, or whose table belongs to an uncollected VPC,
 * are returned unchanged.
 */
export const withRouteTableIds = (
  subnetNodes: readonly Node[],
  subnets: readonly CollectedSubnet[],
  routeTables: readonly RouteTable[],
): Node[] => {
  const byNodeId = new Map(subnets.map((subnet) => [subnet.nodeId, subnet]));
  return subnetNodes.map((node) => {
    const subnet = byNodeId.get(node.id);
    const table = subnet === undefined ? undefined : routeTableForSubnet(subnet, routeTables);
    return table === undefined ? node : { ...node, attrs: { ...node.attrs, routeTableId: table.RouteTableId } };
  });
};

/**
 * Normalizes route tables, internet gateways, and NAT gateways, and derives
 * subnet-to-target route edges in traffic direction. Blackhole routes are
 * kept on the route table and reported, never drawn.
 */
export const normalizeRouteNetwork = (inventory: RouteInventory): CollectorResult => {
  const { context } = inventory;
  const nodes = new Map<string, Node>();
  const edges = new Map<string, Edge>();
  const warnings: ScanWarning[] = [];
  const subnetNodeIds = new Map(inventory.subnets.map((subnet) => [subnet.subnetId, subnet]));
  const knownTargets = new Map<string, string>([
    ...(inventory.instanceNodeIds ?? new Map<string, string>()),
    ...(inventory.eniOwners ?? new Map<string, string>()),
    ...(inventory.extraTargets ?? new Map<string, string>()),
  ]);

  for (const gateway of inventory.internetGateways ?? []) {
    const vpcId = gateway.Attachments?.map((attachment) => attachment.VpcId).find(
      (id) => id !== undefined && inventory.vpcNodeIds.has(id),
    );
    const parentId = vpcId === undefined ? undefined : inventory.vpcNodeIds.get(vpcId);
    const node = resourceNode(
      {
        id: ec2Arn(context, "internet-gateway", gateway.InternetGatewayId, gateway.OwnerId),
        type: "ec2:internet-gateway",
        region: context.region,
        ...(parentId === undefined ? {} : { parentId }),
      },
      gateway.InternetGatewayId,
      gateway.Tags,
      { vpcId },
    );
    nodes.set(node.id, node);
    knownTargets.set(gateway.InternetGatewayId, node.id);
  }

  for (const gateway of inventory.natGateways ?? []) {
    const subnet = gateway.SubnetId === undefined ? undefined : subnetNodeIds.get(gateway.SubnetId);
    const vpcNodeId = gateway.VpcId === undefined ? undefined : inventory.vpcNodeIds.get(gateway.VpcId);
    const node = resourceNode(
      {
        id: ec2Arn(context, "natgateway", gateway.NatGatewayId),
        type: "ec2:nat-gateway",
        region: context.region,
        ...(subnet === undefined ? {} : { az: subnet.az, parentId: subnet.nodeId }),
        ...(subnet === undefined && vpcNodeId !== undefined ? { parentId: vpcNodeId } : {}),
      },
      gateway.NatGatewayId,
      gateway.Tags,
      {
        vpcId: gateway.VpcId,
        subnetId: gateway.SubnetId,
        state: gateway.State,
        connectivityType: gateway.ConnectivityType,
      },
    );
    nodes.set(node.id, node);
    knownTargets.set(gateway.NatGatewayId, node.id);
  }

  const targetNodeId = (target: RouteTarget): string => {
    const known = knownTargets.get(target.id);
    if (known !== undefined) {
      return known;
    }
    const id = externalStubId(context, target.id);
    if (!nodes.has(id)) {
      nodes.set(id, {
        id,
        type: `external:${target.kind}`,
        name: target.id,
        region: context.region,
        attachments: [],
        tags: {},
        tagReadState: "unknown",
        attrs: { resourceId: target.id, external: true },
      });
    }
    return id;
  };

  for (const table of inventory.routeTables) {
    const vpcNodeId = inventory.vpcNodeIds.get(table.VpcId);
    if (vpcNodeId === undefined) {
      warnings.push({
        service: "ec2",
        region: context.region,
        code: "missing-parent",
        message: `Route table ${table.RouteTableId} references a VPC that was not returned`,
      });
      continue;
    }
    const routes = table.Routes ?? [];
    const blackholes = routes
      .filter((route) => route.State === "blackhole")
      .map((route) => ({
        destination: routeDestination(route) ?? "unknown",
        target: routeTarget(route)?.id ?? route.GatewayId ?? "unknown",
      }));
    const node = resourceNode(
      {
        id: ec2Arn(context, "route-table", table.RouteTableId, table.OwnerId),
        type: "ec2:route-table",
        region: context.region,
        parentId: vpcNodeId,
      },
      table.RouteTableId,
      table.Tags,
      {
        vpcId: table.VpcId,
        main: (table.Associations ?? []).some((association) => association.Main === true),
        propagatingVgws: (table.PropagatingVgws ?? []).flatMap(({ GatewayId }) =>
          GatewayId === undefined ? [] : [GatewayId],
        ),
        blackholeRoutes: blackholes.length === 0 ? undefined : blackholes,
      },
    );
    nodes.set(node.id, node);
    if (blackholes.length > 0) {
      warnings.push({
        service: "ec2",
        region: context.region,
        code: "route-blackhole",
        message: `Route table ${table.RouteTableId} has ${blackholes.length} blackhole route(s)`,
      });
    }
  }

  for (const subnet of inventory.subnets) {
    const table = routeTableForSubnet(subnet, inventory.routeTables);
    if (table === undefined || !inventory.vpcNodeIds.has(table.VpcId)) {
      continue;
    }
    for (const route of table.Routes ?? []) {
      const target = route.State === "blackhole" ? undefined : routeTarget(route);
      const label = routeDestination(route);
      if (target === undefined) {
        continue;
      }
      const edge: Edge = {
        source: subnet.nodeId,
        target: targetNodeId(target),
        kind: "route",
        origin: "discovered",
        ...(label === undefined ? {} : { label }),
      };
      edges.set(`${edge.source}\u0000${edge.target}\u0000${edge.label ?? ""}`, edge);
    }
  }

  return {
    nodes: [...nodes.values()].sort((left, right) => compareText(left.id, right.id)),
    edges: [...edges.entries()]
      .sort(([left], [right]) => compareText(left, right))
      .map(([, edge]) => edge),
    warnings,
  };
};
