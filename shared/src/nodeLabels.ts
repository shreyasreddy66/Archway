import type { Node } from "./schema/node.js";

/** Whether a subnet is public or private, as drawn. */
export type SubnetAccess = "public" | "private";

/**
 * The single rule for public versus private subnets, used by the canvas and
 * every export (decision H3): a subnet is public when it auto-assigns public
 * IPs (`mapPublicIpOnLaunch`). Not a subnet: `undefined`.
 */
export const subnetAccess = (node: Pick<Node, "type" | "attrs">): SubnetAccess | undefined =>
  node.type === "ec2:subnet" ? (node.attrs.mapPublicIpOnLaunch === true ? "public" : "private") : undefined;

/** The text cue for a subnet ("Public" or "Private"), so it never relies on color alone. */
export const subnetAccessText = (access: SubnetAccess): string => (access === "public" ? "Public" : "Private");

/** The subnet container label used by the exports: name plus the cue. */
export const subnetLabel = (node: Pick<Node, "type" | "name" | "attrs">): string => {
  const access = subnetAccess(node);
  return access === undefined ? node.name : `${node.name} \u00b7 ${subnetAccessText(access)}`;
};

/**
 * The line under a resource's name. An EC2 instance shows its instance ID
 * (its name is the Name tag, or the ID when untagged, so the type label
 * replaces a repeated ID); everything else shows its type label.
 */
export const secondaryLine = (node: Pick<Node, "type" | "name" | "attrs">, typeLabel: string): string => {
  const id = node.attrs.resourceId;
  return node.type === "ec2:instance" && typeof id === "string" && id !== node.name ? id : typeLabel;
};
