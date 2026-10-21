import { resolveConnectsTo } from "../dependencies/resolveConnectsTo.js";
import type { Node } from "../schema/node.js";
import { expandRequiredTagKey, type RulesConfig } from "../schema/rulesConfig.js";
import type { Graph } from "../schema/scan.js";
import { isContextNode } from "../subsystems/subsystemIndex.js";
import { matchesAnyTypeGlob } from "./typeGlob.js";

export type Violation =
  | Readonly<{ kind: "missing"; key: string }>
  | Readonly<{ kind: "not-allowed"; key: string; value: string; allowed: readonly string[] }>;

export type ComplianceState = "compliant" | "non-compliant" | "unknown";

export type ComplianceResult = Readonly<{
  nodeId: string;
  state: ComplianceState;
  violations: readonly Violation[];
  /** ConnectsTo references that match nothing in the account: shown for review, never violations. */
  review: readonly string[];
}>;

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** Resources the rules apply to: not context infrastructure and not an exempt type. */
export const isClaimable = (node: Pick<Node, "type">, rules: RulesConfig): boolean =>
  !isContextNode(node) && !matchesAnyTypeGlob(rules.exempt.types, node.type);

/** Required keys for a type: the defaults plus every type rule that matches, `{prefix}` expanded. */
export const requiredKeysFor = (type: string, rules: RulesConfig): string[] => {
  const prefix = rules.system.tagPrefix;
  const keys = [
    ...rules.defaults.required,
    ...rules.rules.flatMap((rule) => ("types" in rule && matchesAnyTypeGlob(rule.types, type) ? rule.required : [])),
  ].map((key) => expandRequiredTagKey(key, prefix));
  return [...new Set(keys)].sort(compareText);
};

const allowedValueRules = (rules: RulesConfig): Array<Readonly<{ key: string; allowed: readonly string[] }>> =>
  rules.rules
    .flatMap((rule) => ("key" in rule ? [{ key: expandRequiredTagKey(rule.key, rules.system.tagPrefix), allowed: rule.allowed }] : []))
    .sort((left, right) => compareText(left.key, right.key));

/**
 * Tag compliance per claimable resource (spec, "Configuration and tag
 * compliance"): a required key missing, or a value outside its allowed list
 * (case-sensitive, decision D10). Unreadable tags are `unknown`, never
 * violations (decision E3). Sorted by node ID.
 */
export const evaluateCompliance = (graph: Graph, rules: RulesConfig): ComplianceResult[] => {
  const unresolved = new Map<string, string[]>();
  for (const resolution of resolveConnectsTo(graph, rules).resolutions) {
    if (resolution.status === "unresolved") {
      unresolved.set(resolution.sourceId, [...(unresolved.get(resolution.sourceId) ?? []), resolution.reference]);
    }
  }
  const allowedRules = allowedValueRules(rules);
  return graph.nodes
    .filter((node) => isClaimable(node, rules))
    .sort((left, right) => compareText(left.id, right.id))
    .map((node): ComplianceResult => {
      if (node.tagReadState !== "known") {
        return { nodeId: node.id, state: "unknown", violations: [], review: [] };
      }
      const missing: Violation[] = requiredKeysFor(node.type, rules)
        .filter((key) => node.tags[key] === undefined)
        .map((key) => ({ kind: "missing", key }));
      const notAllowed: Violation[] = allowedRules.flatMap(({ key, allowed }): Violation[] => {
        const value = node.tags[key];
        return value === undefined || allowed.includes(value) ? [] : [{ kind: "not-allowed", key, value, allowed }];
      });
      const violations = [...missing, ...notAllowed];
      return {
        nodeId: node.id,
        state: violations.length === 0 ? "compliant" : "non-compliant",
        violations,
        review: [...(unresolved.get(node.id) ?? [])].sort(compareText),
      };
    });
};

/** One line per violation, for the side panel and the CSV compliance column. */
export const violationText = (violation: Violation): string =>
  violation.kind === "missing"
    ? `missing ${violation.key}`
    : `${violation.key}=${violation.value} not in [${violation.allowed.join(", ")}]`;
