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

/**
 * A subnet's IPv4 CIDR block (decision H4), from `attrs.cidr`. `undefined` for
 * non-subnets and for subnets with a missing, empty, or non-string value.
 */
export const subnetCidr = (node: Pick<Node, "type" | "attrs">): string | undefined => {
  if (node.type !== "ec2:subnet") return undefined;
  const cidr = node.attrs.cidr;
  return typeof cidr === "string" && cidr.trim() !== "" ? cidr.trim() : undefined;
};

/** The subnet container label used by the exports: name, the cue, then the CIDR when known. */
export const subnetLabel = (node: Pick<Node, "type" | "name" | "attrs">): string => {
  const access = subnetAccess(node);
  if (access === undefined) return node.name;
  const cidr = subnetCidr(node);
  return [node.name, subnetAccessText(access), ...(cidr === undefined ? [] : [cidr])].join(" \u00b7 ");
};

/** The screen-reader cue for a subnet, e.g. "private, 10.0.1.0/24". `undefined` for non-subnets. */
export const subnetAriaCue = (node: Pick<Node, "type" | "attrs">): string | undefined => {
  const access = subnetAccess(node);
  if (access === undefined) return undefined;
  const cidr = subnetCidr(node);
  return cidr === undefined ? subnetAccessText(access).toLowerCase() : `${subnetAccessText(access).toLowerCase()}, ${cidr}`;
};

const trimmedString = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

/**
 * A VPC's ID to show beside its name (decision H5), from `attrs.resourceId`.
 * `undefined` for non-VPCs, a missing or empty value, and when the name already
 * is the ID (an untagged VPC is named by its ID), so the ID is never printed twice.
 */
export const vpcId = (node: Pick<Node, "type" | "name" | "attrs">): string | undefined => {
  if (node.type !== "ec2:vpc") return undefined;
  const id = trimmedString(node.attrs.resourceId);
  return id === node.name.trim() ? undefined : id;
};

/** A VPC's primary IPv4 CIDR block (decision H5), from `attrs.cidr`. `undefined` for non-VPCs and missing values. */
export const vpcCidr = (node: Pick<Node, "type" | "attrs">): string | undefined =>
  node.type === "ec2:vpc" ? trimmedString(node.attrs.cidr) : undefined;

/** The VPC container label used by the exports: name, the VPC ID, then the CIDR, each only when known. */
export const vpcLabel = (node: Pick<Node, "type" | "name" | "attrs">): string => {
  if (node.type !== "ec2:vpc") return node.name;
  const id = vpcId(node);
  const cidr = vpcCidr(node);
  return [node.name, ...(id === undefined ? [] : [id]), ...(cidr === undefined ? [] : [cidr])].join(" \u00b7 ");
};

/** The screen-reader cue for a VPC, e.g. "vpc-0abc123, 10.0.0.0/16". `undefined` for non-VPCs or when both are unknown. */
export const vpcAriaCue = (node: Pick<Node, "type" | "name" | "attrs">): string | undefined => {
  const parts = [vpcId(node), vpcCidr(node)].filter((part): part is string => part !== undefined);
  return parts.length === 0 ? undefined : parts.join(", ");
};

/** The container label every export draws: subnet and VPC rules live here, other nodes show their name. */
export const containerLabel = (node: Pick<Node, "type" | "name" | "attrs">): string =>
  node.type === "ec2:subnet" ? subnetLabel(node) : node.type === "ec2:vpc" ? vpcLabel(node) : node.name;

/**
 * The line under a resource's name. An EC2 instance shows its instance ID
 * (its name is the Name tag, or the ID when untagged, so the type label
 * replaces a repeated ID); everything else shows its type label.
 */
export const secondaryLine = (node: Pick<Node, "type" | "name" | "attrs">, typeLabel: string): string => {
  const id = node.attrs.resourceId;
  return node.type === "ec2:instance" && typeof id === "string" && id !== node.name ? id : typeLabel;
};
