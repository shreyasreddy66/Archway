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
};

/** Every node type Milestone 1 can produce. Availability Zones have no icon by design. */
export const milestoneOneNodeTypes: readonly string[] = [
  "container:availability-zone",
  "ec2:subnet",
  ...Object.keys(iconFileByType),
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
  if (node.type === "container:availability-zone" || node.type === "container:regional-services") {
    return undefined;
  }
  return iconFileByType[node.type] ?? (node.type.startsWith("external:") ? "router.svg" : undefined);
};

export const iconUrlFor = (node: Pick<Node, "type" | "attrs">): string | undefined => {
  const file = iconFileFor(node);
  return file === undefined ? undefined : `${awsIconBase}${file}`;
};
