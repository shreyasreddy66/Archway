import { isClaimable } from "../compliance/evaluateCompliance.js";
import type { RulesConfig } from "../schema/rulesConfig.js";
import type { Graph } from "../schema/scan.js";
import { subsystemOf, type SubsystemTagKeys } from "./subsystemIndex.js";
import { dependencyEdgeKinds } from "./subsystemView.js";

export type UnassignedCategory = "orphaned" | "untagged";

export type Unassigned = Readonly<{
  /** No sub-system tag, and no homed resource depends on it. Sorted by ID. */
  orphaned: readonly string[];
  /** No sub-system tag, but a homed resource depends on it. Sorted by ID. */
  untagged: readonly string[];
  /** Tags could not be read: never orphaned or untagged (decision E5). Sorted by ID. */
  unreadable: readonly string[];
}>;

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/**
 * Resources without a home (spec, "Resources without a home"). Context
 * infrastructure and exempt types are excluded. A resource is Untagged when
 * a homed resource reaches it by `lb-target` or `connects-to` edges,
 * discovered or declared, possibly through other resources without a home
 * (decision E5a); otherwise it is Orphaned.
 */
export const unassigned = (graph: Graph, tagKeys: SubsystemTagKeys, rules: RulesConfig): Unassigned => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const isHomed = (id: string): boolean => {
    const node = byId.get(id);
    return node !== undefined && subsystemOf(node, tagKeys) !== undefined;
  };
  const outbound = new Map<string, string[]>();
  for (const edge of graph.edges.filter((entry) => dependencyEdgeKinds.includes(entry.kind))) {
    outbound.set(edge.source, [...(outbound.get(edge.source) ?? []), edge.target]);
  }
  const reached = new Set<string>();
  const queue = graph.nodes.filter((node) => isHomed(node.id)).map((node) => node.id);
  while (queue.length > 0) {
    for (const target of outbound.get(queue.shift() ?? "") ?? []) {
      if (!reached.has(target) && !isHomed(target)) {
        reached.add(target);
        queue.push(target);
      }
    }
  }
  const candidates = graph.nodes
    .filter((node) => isClaimable(node, rules) && subsystemOf(node, tagKeys) === undefined)
    .sort((left, right) => compareText(left.id, right.id));
  const known = candidates.filter((node) => node.tagReadState === "known");
  return {
    orphaned: known.filter((node) => !reached.has(node.id)).map((node) => node.id),
    untagged: known.filter((node) => reached.has(node.id)).map((node) => node.id),
    unreadable: candidates.filter((node) => node.tagReadState !== "known").map((node) => node.id),
  };
};

/** Every Unassigned resource in the chosen filter, sorted by ID. */
export const unassignedIds = (result: Unassigned, filter: UnassignedCategory | "both"): string[] =>
  (filter === "both" ? [...result.orphaned, ...result.untagged] : [...result[filter]]).sort(compareText);
