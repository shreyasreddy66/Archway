import type { Node } from "../schema/node.js";
import type { Graph } from "../schema/scan.js";

export type SubsystemTagKeys = Readonly<{ subsystem: string }>;

/**
 * Shared network infrastructure drawn as context (spec, "Resources without a
 * home"): never counted in a sub-system and never a sub-system member.
 */
export const contextNodeTypes: readonly string[] = [
  "ec2:vpc",
  "ec2:subnet",
  "ec2:route-table",
  "ec2:internet-gateway",
  "ec2:nat-gateway",
  "ec2:vpc-endpoint",
  "ec2:transit-gateway",
  "ec2:vpc-peering-connection",
];

/** Containers, external stubs, and routing infrastructure: everything that is not a claimable resource. */
export const isContextNode = (node: Pick<Node, "type">): boolean =>
  node.type.startsWith("container:") || node.type.startsWith("external:") || contextNodeTypes.includes(node.type);

/** The trimmed sub-system value, or undefined when the tag is missing, blank, or unreadable (decision D10). */
export const subsystemOf = (node: Node, tagKeys: SubsystemTagKeys): string | undefined => {
  if (node.tagReadState !== "known") {
    return undefined;
  }
  const value = node.tags[tagKeys.subsystem]?.trim();
  return value === undefined || value === "" ? undefined : value;
};

export type SubsystemEntry = Readonly<{ value: string; count: number }>;

export type SubsystemIndex = Readonly<{
  /** Distinct values, case-sensitive, sorted by value. */
  values: readonly SubsystemEntry[];
  /** Claimable resources whose tags could not be read. */
  unreadable: number;
}>;

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** Sub-system values with resource counts for the picker. */
export const subsystemIndex = (graph: Graph, tagKeys: SubsystemTagKeys): SubsystemIndex => {
  const counts = new Map<string, number>();
  let unreadable = 0;
  for (const node of graph.nodes) {
    if (isContextNode(node)) {
      continue;
    }
    if (node.tagReadState === "unknown") {
      unreadable += 1;
      continue;
    }
    const value = subsystemOf(node, tagKeys);
    if (value !== undefined) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  const values = [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((left, right) => compareText(left.value, right.value));
  return { values, unreadable };
};
