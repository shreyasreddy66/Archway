import type { Edge } from "../schema/edge.js";
import { groupNodeTypes, type Node } from "../schema/node.js";
import type { RulesConfig } from "../schema/rulesConfig.js";
import type { Graph } from "../schema/scan.js";
import { parseConnectsTo, type ConnectsToReference } from "./parseConnectsTo.js";

export type ReferenceStatus = "resolved" | "ambiguous" | "unresolved" | "malformed";

/** How one reference on one calling resource resolved; feeds the side panel. */
export type ReferenceResolution = Readonly<{
  sourceId: string;
  reference: string;
  status: ReferenceStatus;
  /** Resolved node IDs, sorted; empty unless `resolved`. */
  targetIds: readonly string[];
  /** Node types that matched, sorted; more than one means `ambiguous`. */
  matchedTypes: readonly string[];
}>;

export type ResolvedConnectsTo = Readonly<{
  edges: readonly Edge[];
  resolutions: readonly ReferenceResolution[];
}>;

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** Containers, external stubs, and group nodes are never reference targets by name. */
const isResource = (node: Node): boolean =>
  !node.type.startsWith("container:") && !node.type.startsWith("external:") && !groupNodeTypes.includes(node.type);

/** The ARN's last `/` or `:` segment: an instance ID, DB identifier, bucket name, or similar. */
const resourceId = (id: string): string => id.split(/[/:]/u).pop() ?? id;

const servicePrefix = (type: string): string => type.slice(0, type.indexOf(":"));

/**
 * Resolution tiers for a reference, in the spec's order: exact ID or ARN (or a
 * resource ID such as `i-…`), Name tag, RDS identifier, bucket name, then the
 * node's display name (load balancers, target groups, file systems).
 */
const tiers: ReadonlyArray<(node: Node, value: string) => boolean> = [
  (node, value) =>
    node.id === value || (!["rds", "s3"].includes(servicePrefix(node.type)) && resourceId(node.id) === value),
  (node, value) => node.tags.Name === value,
  (node, value) => servicePrefix(node.type) === "rds" && resourceId(node.id) === value,
  (node, value) => node.type === "s3:bucket" && resourceId(node.id) === value,
  (node, value) => node.name === value,
];

/** A reference that names only the caller itself is ignored rather than reported unresolved. */
const selfMatch = (reference: ConnectsToReference, caller: Node): boolean =>
  tiers.some((matches) => matches(caller, reference.value));

const resolveOne = (
  reference: ConnectsToReference,
  candidates: readonly Node[],
  sourceId: string,
): Omit<ReferenceResolution, "sourceId" | "reference"> => {
  const pool = candidates.filter(
    (node) => node.id !== sourceId && (reference.type === undefined || servicePrefix(node.type) === reference.type),
  );
  const byTier = tiers.map((matches) => pool.filter((node) => matches(node, reference.value)));
  const matchedTypes = [...new Set(byTier.flat().map((node) => node.type))].sort(compareText);
  if (matchedTypes.length === 0) {
    return { status: "unresolved", targetIds: [], matchedTypes };
  }
  if (matchedTypes.length > 1) {
    return { status: "ambiguous", targetIds: [], matchedTypes };
  }
  const first = byTier.find((matches) => matches.length > 0) ?? [];
  return { status: "resolved", targetIds: first.map((node) => node.id).sort(compareText), matchedTypes };
};

/**
 * Turns every resource's ConnectsTo tags into declared `connects-to` edges
 * from the caller to each target (decisions D3, D4). Ambiguous references
 * draw nothing; unresolved ones are left for external stubs.
 */
export const resolveConnectsTo = (graph: Graph, config: RulesConfig): ResolvedConnectsTo => {
  const candidates = graph.nodes.filter(isResource);
  const callers = [...graph.nodes]
    .filter((node) => isResource(node) && node.tagReadState === "known")
    .sort((left, right) => compareText(left.id, right.id));
  const resolutions: ReferenceResolution[] = [];
  const edgeKeys = new Set<string>();
  const edges: Edge[] = [];
  for (const caller of callers) {
    const parsed = parseConnectsTo(caller.tags, config);
    for (const reference of parsed.references) {
      const resolved = resolveOne(reference, candidates, caller.id);
      if (reference.value === caller.id || (resolved.status === "unresolved" && selfMatch(reference, caller))) {
        continue;
      }
      resolutions.push({ sourceId: caller.id, reference: reference.text, ...resolved });
      for (const targetId of resolved.targetIds) {
        const key = `${caller.id}\n${targetId}`;
        if (!edgeKeys.has(key)) {
          edgeKeys.add(key);
          edges.push({ source: caller.id, target: targetId, kind: "connects-to", origin: "declared" });
        }
      }
    }
    for (const text of parsed.malformed) {
      resolutions.push({ sourceId: caller.id, reference: text, status: "malformed", targetIds: [], matchedTypes: [] });
    }
  }
  edges.sort((left, right) => compareText(left.source, right.source) || compareText(left.target, right.target));
  return { edges, resolutions };
};
