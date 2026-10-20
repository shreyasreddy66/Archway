import type { CollectorResult, Edge, Node } from "@aws-diagrammer/shared";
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
import {
  externalStubId,
  routeTableForSubnet,
  type CollectedSubnet,
  type RouteTable,
} from "./ec2Routes.js";

export const vpcEndpointSchema = z.object({
  VpcEndpointId: z.string().min(1),
  VpcEndpointType: z.string().optional(),
  VpcId: z.string().min(1),
  OwnerId: z.string().optional(),
  ServiceName: z.string().optional(),
  State: z.string().optional(),
  RouteTableIds: z.array(z.string()).optional(),
  SubnetIds: z.array(z.string()).optional(),
  PrivateDnsEnabled: z.boolean().optional(),
  Tags: tagsSchema.optional(),
});

export type VpcEndpoint = z.infer<typeof vpcEndpointSchema>;

export type EndpointInventory = Readonly<{
  context: Ec2RegionContext;
  vpcNodeIds: ReadonlyMap<string, string>;
  subnets: readonly CollectedSubnet[];
  routeTables: readonly RouteTable[];
  /** Undefined when endpoint discovery failed; endpoint routes then target stubs. */
  endpoints: readonly VpcEndpoint[] | undefined;
}>;

const isGatewayEndpoint = (endpoint: VpcEndpoint): boolean => endpoint.VpcEndpointType === "Gateway";

/**
 * Normalizes VPC endpoints. Gateway endpoints sit in their VPC and receive
 * `endpoint` edges from each subnet whose route table uses them. Interface
 * endpoints sit in their subnet when they have one, otherwise at VPC level
 * with `subnet-attachment` edges from the endpoint to each subnet.
 */
export const normalizeEndpoints = (inventory: EndpointInventory): CollectorResult => {
  const { context } = inventory;
  const subnetsById = new Map(inventory.subnets.map((subnet) => [subnet.subnetId, subnet]));
  const nodes = new Map<string, Node>();
  const edges = new Map<string, Edge>();
  const addEdge = (edge: Edge): void => {
    edges.set(`${edge.kind}\u0000${edge.source}\u0000${edge.target}\u0000${edge.label ?? ""}`, edge);
  };
  const endpointNodeIds = new Map<string, string>();

  for (const endpoint of inventory.endpoints ?? []) {
    const vpcNodeId = inventory.vpcNodeIds.get(endpoint.VpcId);
    if (vpcNodeId === undefined) {
      continue;
    }
    const subnets = [...new Set(endpoint.SubnetIds ?? [])]
      .flatMap((subnetId) => {
        const subnet = subnetsById.get(subnetId);
        return subnet === undefined ? [] : [subnet];
      })
      .sort((left, right) => compareText(left.nodeId, right.nodeId));
    const single = !isGatewayEndpoint(endpoint) && subnets.length === 1 ? subnets[0] : undefined;
    const tagState = readTags(endpoint.Tags);
    const node: Node = {
      id: ec2Arn(context, "vpc-endpoint", endpoint.VpcEndpointId, endpoint.OwnerId),
      type: "ec2:vpc-endpoint",
      name: nameFrom(tagState.tags, endpoint.VpcEndpointId),
      region: context.region,
      ...(single === undefined ? { parentId: vpcNodeId } : { parentId: single.nodeId, az: single.az }),
      attachments: single === undefined ? subnets.map((subnet) => subnet.nodeId) : [],
      ...tagState,
      attrs: definedAttrs({
        resourceId: endpoint.VpcEndpointId,
        vpcId: endpoint.VpcId,
        endpointType: endpoint.VpcEndpointType,
        serviceName: endpoint.ServiceName,
        state: endpoint.State,
        routeTableIds: endpoint.RouteTableIds === undefined ? undefined : [...endpoint.RouteTableIds].sort(),
        subnetIds: endpoint.SubnetIds === undefined ? undefined : [...endpoint.SubnetIds].sort(),
      }),
    };
    nodes.set(node.id, node);
    endpointNodeIds.set(endpoint.VpcEndpointId, node.id);
    if (single === undefined) {
      for (const subnet of subnets) {
        addEdge({ source: node.id, target: subnet.nodeId, kind: "subnet-attachment", origin: "discovered" });
      }
    }
  }

  const gatewayEndpointsByTable = new Map<string, string[]>();
  for (const endpoint of inventory.endpoints ?? []) {
    if (!isGatewayEndpoint(endpoint)) {
      continue;
    }
    for (const tableId of endpoint.RouteTableIds ?? []) {
      gatewayEndpointsByTable.set(tableId, [...(gatewayEndpointsByTable.get(tableId) ?? []), endpoint.VpcEndpointId]);
    }
  }

  const endpointTarget = (endpointId: string): string | undefined => {
    const known = endpointNodeIds.get(endpointId);
    if (known !== undefined || inventory.endpoints !== undefined) {
      return known;
    }
    const id = externalStubId(context, endpointId);
    nodes.set(id, {
      id,
      type: "external:vpc-endpoint",
      name: endpointId,
      region: context.region,
      attachments: [],
      tags: {},
      tagReadState: "unknown",
      attrs: { resourceId: endpointId, external: true },
    });
    return id;
  };

  for (const subnet of inventory.subnets) {
    const table = routeTableForSubnet(subnet, inventory.routeTables);
    if (table === undefined) {
      continue;
    }
    const routes = (table.Routes ?? []).filter(
      (route) => route.State !== "blackhole" && route.GatewayId?.startsWith("vpce-") === true,
    );
    const endpointIds = new Set([
      ...(gatewayEndpointsByTable.get(table.RouteTableId) ?? []),
      ...routes.flatMap((route) => (route.GatewayId === undefined ? [] : [route.GatewayId])),
    ]);
    for (const endpointId of endpointIds) {
      const target = endpointTarget(endpointId);
      if (target === undefined) {
        continue;
      }
      const labels = routes
        .filter((route) => route.GatewayId === endpointId)
        .map((route) => route.DestinationPrefixListId ?? route.DestinationCidrBlock)
        .filter((label): label is string => label !== undefined);
      for (const label of labels.length === 0 ? [undefined] : labels) {
        addEdge({
          source: subnet.nodeId,
          target,
          kind: "endpoint",
          origin: "discovered",
          ...(label === undefined ? {} : { label }),
        });
      }
    }
  }

  return {
    nodes: [...nodes.values()].sort((left, right) => compareText(left.id, right.id)),
    edges: [...edges.entries()].sort(([left], [right]) => compareText(left, right)).map(([, edge]) => edge),
    warnings: [],
  };
};
