import type { Graph, Node } from "@aws-diagrammer/shared";

export type SearchMatch = Readonly<{
  node: Node;
  /** 0 exact ID/ARN/resource ID, 1 exact name, 2 prefix, 3 tag value (decision C12). */
  rank: number;
  reason: string;
}>;

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const identifiers = (node: Node): string[] =>
  [node.id, typeof node.attrs.resourceId === "string" ? node.attrs.resourceId : undefined].filter(
    (value): value is string => value !== undefined,
  );

/** Best rank for one node, or undefined when it does not match. */
const rankNode = (node: Node, query: string): Omit<SearchMatch, "node"> | undefined => {
  const lower = query.toLowerCase();
  const ids = identifiers(node).map((value) => value.toLowerCase());
  const name = node.name.toLowerCase();
  if (ids.includes(lower)) {
    return { rank: 0, reason: "ID" };
  }
  if (name === lower) {
    return { rank: 1, reason: "name" };
  }
  if (name.startsWith(lower) || ids.some((id) => id.startsWith(lower))) {
    return { rank: 2, reason: "prefix" };
  }
  const separator = query.indexOf("=");
  if (separator > 0) {
    const key = query.slice(0, separator).trim().toLowerCase();
    const value = query.slice(separator + 1).trim().toLowerCase();
    const hit = Object.entries(node.tags).some(
      ([tagKey, tagValue]) => tagKey.toLowerCase() === key && tagValue.toLowerCase() === value,
    );
    return hit ? { rank: 3, reason: "tag" } : undefined;
  }
  return Object.values(node.tags).some((tagValue) => tagValue.toLowerCase().includes(lower))
    ? { rank: 3, reason: "tag" }
    : undefined;
};

/**
 * Case-insensitive search over name, resource ID, ARN, and tag values;
 * `key=value` matches one tag. Containers other than VPCs and subnets are
 * not results. Ties are broken by node ID so results are deterministic.
 */
export const searchNodes = (graph: Graph, query: string, limit = 10): SearchMatch[] => {
  const trimmed = query.trim();
  if (trimmed === "") {
    return [];
  }
  return graph.nodes
    .filter((node) => !node.type.startsWith("container:"))
    .flatMap((node) => {
      const ranked = rankNode(node, trimmed);
      return ranked === undefined ? [] : [{ node, ...ranked }];
    })
    .sort((left, right) => left.rank - right.rank || compareText(left.node.id, right.node.id))
    .slice(0, limit);
};
