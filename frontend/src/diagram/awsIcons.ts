import type { Node } from "@aws-diagrammer/shared";

/** Release of the bundled AWS Architecture Icons subset (decision B2). */
export const awsIconRelease = "07312026";

/** Local URL root; files are copied by `scripts/copy-aws-icons.mjs`. */
export const awsIconBase = "/assets/aws/";

const iconFileByType: Readonly<Record<string, string>> = {
  "container:region": "region.svg",
  "ec2:vpc": "vpc.svg",
  "ec2:route-table": "route-table.svg",
  "ec2:internet-gateway": "internet-gateway.svg",
  "ec2:nat-gateway": "nat-gateway.svg",
  "ec2:vpc-endpoint": "vpc-endpoint.svg",
  "external:vpc-endpoint": "vpc-endpoint.svg",
  "external:internet-gateway": "internet-gateway.svg",
  "external:egress-only-internet-gateway": "internet-gateway.svg",
  "external:nat-gateway": "nat-gateway.svg",
  "external:network-interface": "network-interface.svg",
  "external:vpn-gateway": "vpn-gateway.svg",
  "external:vpc-peering-connection": "peering-connection.svg",
  "external:carrier-gateway": "carrier-gateway.svg",
  "external:instance": "ec2-instance.svg",
  "external:transit-gateway": "transit-gateway.svg",
  "external:local-gateway": "router.svg",
  "external:gateway": "router.svg",
  // Milestone 3: declared references outside the account (decision D5).
  "external:declared": "generic-application.svg",
  // Milestone 2 (decision C17).
  "ec2:instance": "ec2-instance.svg",
  "ec2:transit-gateway": "transit-gateway.svg",
  "ec2:vpc-peering-connection": "peering-connection.svg",
  "external:vpc": "vpc.svg",
  "external:lambda-function": "lambda-function.svg",
  "autoscaling:group": "auto-scaling-group.svg",
  "eks:nodegroup": "auto-scaling-group.svg",
  "eks:cluster": "eks.svg",
  "elb:target-group": "elastic-load-balancing.svg",
  "ecs:cluster": "ecs.svg",
  "ecs:service": "ecs-service.svg",
  "lambda:function": "lambda-function.svg",
  "rds:db-instance": "rds-instance.svg",
  "rds:db-cluster": "aurora.svg",
  "dynamodb:table": "dynamodb-table.svg",
  "s3:bucket": "s3.svg",
  "efs:file-system": "efs.svg",
  "opensearch:domain": "opensearch.svg",
};

/** Node types whose icon depends on an attribute. */
const variantIcons: Readonly<Record<string, (attrs: Node["attrs"]) => string>> = {
  "elb:load-balancer": (attrs) =>
    attrs.loadBalancerType === "network" ? "network-load-balancer.svg" : "application-load-balancer.svg",
  "elasticache:replication-group": (attrs) => elastiCacheIcon(attrs.engine),
  "elasticache:cache-cluster": (attrs) => elastiCacheIcon(attrs.engine),
};

function elastiCacheIcon(engine: unknown): string {
  if (engine === "redis" || engine === "valkey") {
    return "elasticache-redis.svg";
  }
  return engine === "memcached" ? "elasticache-memcached.svg" : "elasticache-node.svg";
}

/** Every node type Milestones 1–3 can produce. AZs, the regional band, and the external box have no icon by design. */
export const supportedNodeTypes: readonly string[] = [
  "container:availability-zone",
  "container:external",
  "ec2:subnet",
  ...Object.keys(iconFileByType),
  ...Object.keys(variantIcons),
];

export const iconlessContainerTypes: readonly string[] = [
  "container:availability-zone",
  "container:regional-services",
  "container:external",
];

/**
 * The bundled icon for a node, or undefined for containers drawn without one
 * (Availability Zones and the regional-services band). Subnets use the public
 * or private group icon.
 */
export const iconFileFor = (node: Pick<Node, "type" | "attrs">): string | undefined => {
  if (node.type === "ec2:subnet") {
    return node.attrs.mapPublicIpOnLaunch === true ? "public-subnet.svg" : "private-subnet.svg";
  }
  if (iconlessContainerTypes.includes(node.type)) {
    return undefined;
  }
  const variant = variantIcons[node.type];
  if (variant !== undefined) {
    return variant(node.attrs);
  }
  return iconFileByType[node.type] ?? (node.type.startsWith("external:") ? "router.svg" : undefined);
};

export const iconUrlFor = (node: Pick<Node, "type" | "attrs">): string | undefined => {
  const file = iconFileFor(node);
  return file === undefined ? undefined : `${awsIconBase}${file}`;
};
