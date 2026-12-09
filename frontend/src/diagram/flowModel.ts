import { groupNodeTypes, secondaryLine, subnetAccess, subnetAccessText, subnetAriaCue, subnetCidr, vpcAriaCue, vpcCidr, vpcId, type Graph, type Node, type ViewEntry } from "@aws-diagrammer/shared";
import { MarkerType, type Edge as FlowEdge, type Node as FlowNode } from "@xyflow/react";

import { iconUrlFor } from "./awsIcons.js";
import type { LayoutNode } from "./layout.js";

export type DiagramNodeData = {
  label: string;
  typeLabel: string;
  /** The line under the name: the instance ID for EC2 instances, else the type label. */
  secondary?: string;
  /** "Public" or "Private" on subnets. */
  cue?: string;
  /** The subnet's or VPC's IPv4 CIDR block, when known. */
  cidr?: string;
  /** The VPC ID shown beside a VPC's name; omitted when the name already is the ID. */
  resourceId?: string;
  variant: string;
  icon: string | undefined;
  /** Sub-system view role, flag, and the shared node's own sub-system (Task 3.5). */
  role?: ViewEntry["role"];
  flag?: ViewEntry["flag"];
  subsystem?: string;
  [key: string]: unknown;
};

/** Role-dependent suffix for accessible names, e.g. ", shared, sub-system Imagery". */
export const roleDescription = (entry: ViewEntry | undefined): string => {
  if (entry === undefined || entry.role === "member") {
    return entry?.flag === "needs-subsystem-tag"
      ? ", needs a sub-system tag"
      : entry?.flag === "tags-unreadable"
        ? ", tags unreadable"
        : "";
  }
  if (entry.role === "shared") {
    return entry.subsystem === undefined ? ", shared" : `, shared, sub-system ${entry.subsystem}`;
  }
  return ", context";
};

export type DiagramNode = FlowNode<DiagramNodeData, "container" | "resource" | "resourceGroup">;

export type GroupState = Readonly<{
  expanded: ReadonlySet<string>;
  memberCounts: ReadonlyMap<string, number>;
  onToggle: (groupId: string) => void;
}>;

const containerTypes = new Set([
  "container:region",
  "container:regional-services",
  "container:external",
  "ec2:vpc",
  "container:availability-zone",
  "ec2:subnet",
]);

const typeLabels: Readonly<Record<string, string>> = {
  "container:region": "Region",
  "container:availability-zone": "Availability Zone",
  "container:regional-services": "Regional services",
  "container:external": "Outside this account",
  "external:declared": "External reference",
  "ec2:vpc": "VPC",
  "ec2:subnet": "Subnet",
  "ec2:route-table": "Route table",
  "ec2:internet-gateway": "Internet gateway",
  "ec2:nat-gateway": "NAT gateway",
  "ec2:vpc-endpoint": "VPC endpoint",
  "autoscaling:group": "Auto Scaling group",
  "eks:nodegroup": "EKS node group",
  "ec2:instance": "EC2 instance",
  "ec2:transit-gateway": "Transit gateway",
  "ec2:vpc-peering-connection": "VPC peering connection",
  "elb:load-balancer": "Load balancer",
  "elb:target-group": "Target group",
  "eks:cluster": "EKS cluster",
  "ecs:cluster": "ECS cluster",
  "ecs:service": "ECS service",
  "lambda:function": "Lambda function",
  "rds:db-instance": "RDS DB instance",
  "rds:db-cluster": "RDS DB cluster",
  "dynamodb:table": "DynamoDB table",
  "s3:bucket": "S3 bucket",
  "efs:file-system": "EFS file system",
  "elasticache:replication-group": "ElastiCache replication group",
  "elasticache:cache-cluster": "ElastiCache cluster",
  "opensearch:domain": "OpenSearch domain",
};

export const typeLabelFor = (type: string): string =>
  typeLabels[type] ??
  (type.startsWith("external:")
    ? `External ${type.slice("external:".length).replaceAll("-", " ")}`
    : type);

const variantFor = (node: Node): string => {
  const access = subnetAccess(node);
  if (access !== undefined) {
    return `${access}-subnet`;
  }
  return node.type.replace(":", "-");
};

/** Parents must precede children in React Flow's node array. */
const depthOf = (id: string, byId: ReadonlyMap<string, Node>): number => {
  let depth = 0;
  let current = byId.get(id)?.parentId;
  while (current !== undefined && depth < 64) {
    depth += 1;
    current = byId.get(current)?.parentId;
  }
  return depth;
};

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** Maps the graph plus ELK geometry to positioned, nested React Flow nodes. */
export const toFlowNodes = (
  graph: Graph,
  layout: readonly LayoutNode[],
  groups: GroupState | undefined = undefined,
  roles: ReadonlyMap<string, ViewEntry> | undefined = undefined,
): DiagramNode[] => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const geometry = new Map(layout.map((entry) => [entry.id, entry]));
  return graph.nodes
    .flatMap((node): DiagramNode[] => {
      const box = geometry.get(node.id);
      if (box === undefined) {
        return [];
      }
      const typeLabel = typeLabelFor(node.type);
      const access = subnetAccess(node);
      const cue = access === undefined ? undefined : subnetAccessText(access);
      const cidr = subnetCidr(node) ?? vpcCidr(node);
      const ariaCue = subnetAriaCue(node) ?? vpcAriaCue(node);
      const resourceId = vpcId(node);
      const secondary = secondaryLine(node, typeLabel);
      const isGroup = groupNodeTypes.includes(node.type);
      const memberCount = groups?.memberCounts.get(node.id);
      const entry = roles?.get(node.id);
      const roleData =
        entry === undefined
          ? {}
          : {
              role: entry.role,
              ...(entry.flag === undefined ? {} : { flag: entry.flag }),
              ...(entry.subsystem === undefined ? {} : { subsystem: entry.subsystem }),
            };
      const groupData =
        isGroup && groups !== undefined
          ? {
              memberCount: memberCount ?? 0,
              expanded: groups.expanded.has(node.id),
              onToggle: () => groups.onToggle(node.id),
            }
          : {};
      return [
        {
          id: node.id,
          type: isGroup ? "resourceGroup" : containerTypes.has(node.type) ? "container" : "resource",
          position: { x: box.x, y: box.y },
          width: box.width,
          height: box.height,
          ...(box.parentId === undefined ? {} : { parentId: box.parentId, extent: "parent" as const }),
          ariaLabel: `${
            isGroup && memberCount !== undefined
              ? `${typeLabel} ${node.name}, ${memberCount} instance${memberCount === 1 ? "" : "s"}`
              : `${typeLabel} ${node.name}${ariaCue === undefined ? "" : `, ${ariaCue}`}${secondary === typeLabel ? "" : `, ${secondary}`}`
          }${roleDescription(entry)}`,
          ...(entry === undefined ? {} : { className: `diagram-node--${entry.role}` }),
          focusable: true,
          draggable: false,
          connectable: false,
          data: {
            label: node.name,
            typeLabel,
            secondary,
            ...(cue === undefined ? {} : { cue }),
            ...(resourceId === undefined ? {} : { resourceId }),
            ...(cidr === undefined ? {} : { cidr }),
            variant: variantFor(node),
            icon: iconUrlFor(node),
            ...roleData,
            ...groupData,
          },
        },
      ];
    })
    .sort(
      (left, right) => depthOf(left.id, byId) - depthOf(right.id, byId) || compareText(left.id, right.id),
    );
};

export const toFlowEdges = (graph: Graph): FlowEdge[] =>
  graph.edges.map((edge) => ({
    id: [edge.source, edge.target, edge.kind, edge.origin, edge.label ?? ""].join("|"),
    source: edge.source,
    target: edge.target,
    ...(edge.label === undefined ? {} : { label: edge.label }),
    className: `diagram-edge diagram-edge--${edge.kind} diagram-edge--${edge.origin}`,
    markerEnd: { type: MarkerType.ArrowClosed },
    focusable: true,
    ariaLabel: `${edge.origin === "declared" ? "declared " : ""}${edge.kind} from ${edge.source} to ${edge.target}${edge.label === undefined ? "" : ` (${edge.label})`}`,
  }));
