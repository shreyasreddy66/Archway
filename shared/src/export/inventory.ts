import { evaluateCompliance, isClaimable, violationText, type ComplianceResult } from "../compliance/evaluateCompliance.js";
import type { Node } from "../schema/node.js";
import type { RulesConfig } from "../schema/rulesConfig.js";
import type { Graph, ScanWarning } from "../schema/scan.js";
import { toCsv } from "./csv.js";
import { exportStamp } from "./exportStamp.js";

/** The spec's CSV inventory columns (spec, "Caching and exports"). */
export const inventoryHeader = ["type", "id", "name", "region", "az", "vpc", "subnet", "tags", "compliance"] as const;

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const escapeTag = (value: string): string => value.replace(/[\\;=]/gu, (character) => `\\${character}`);

/** `key=value` pairs joined by `; `, keys sorted, separators escaped; `unknown` when unreadable (decision E9). */
export const tagsText = (node: Node): string =>
  node.tagReadState === "known"
    ? Object.keys(node.tags)
        .sort(compareText)
        .map((key) => `${escapeTag(key)}=${escapeTag(node.tags[key] ?? "")}`)
        .join("; ")
    : "unknown";

export const complianceText = (result: ComplianceResult | undefined): string =>
  result === undefined
    ? ""
    : result.state === "non-compliant"
      ? result.violations.map(violationText).join("; ")
      : result.state;

const resourceIdOf = (node: Node): string => {
  const value = node.attrs.resourceId;
  return typeof value === "string" ? value : node.name;
};

/** The nearest ancestor of a type, following `parentId`. */
const ancestorOfType = (node: Node, type: string, byId: ReadonlyMap<string, Node>): Node | undefined => {
  let current = node.parentId === undefined ? undefined : byId.get(node.parentId);
  for (let depth = 0; current !== undefined && depth < 64; depth += 1) {
    if (current.type === type) {
      return current;
    }
    current = current.parentId === undefined ? undefined : byId.get(current.parentId);
  }
  return undefined;
};

/** One row per claimable resource in `graph` (the current view, decision E8), sorted by ID. */
export const inventoryRows = (graph: Graph, rules: RulesConfig): string[][] => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const compliance = new Map(evaluateCompliance(graph, rules).map((result) => [result.nodeId, result]));
  return graph.nodes
    .filter((node) => isClaimable(node, rules))
    .sort((left, right) => compareText(left.id, right.id))
    .map((node) => {
      const subnet = ancestorOfType(node, "ec2:subnet", byId);
      const attached = node.attachments.flatMap((id) => {
        const entry = byId.get(id);
        return entry?.type === "ec2:subnet" ? [resourceIdOf(entry)] : [];
      });
      const subnets = subnet === undefined ? attached.sort(compareText) : [resourceIdOf(subnet)];
      const vpcNode = ancestorOfType(node, "ec2:vpc", byId);
      return [
        node.type,
        node.id,
        node.name,
        node.region,
        node.az ?? "",
        vpcNode === undefined ? "" : resourceIdOf(vpcNode),
        subnets.join(" "),
        tagsText(node),
        complianceText(compliance.get(node.id)),
      ];
    });
};

/** The stamped inventory CSV for a view (spec, "Caching and exports"). */
export const inventoryCsv = (graph: Graph, rules: RulesConfig, warnings: readonly ScanWarning[]): string =>
  toCsv(inventoryHeader, inventoryRows(graph, rules), exportStamp(rules, warnings));
