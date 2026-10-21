import { groupNodeTypes, type Edge, type Graph } from "@aws-diagrammer/shared";

/** Member count recorded by the backend group pass, falling back to members present. */
export const memberCountOf = (graph: Graph, groupId: string): number => {
  const group = graph.nodes.find((node) => node.id === groupId);
  const recorded = group?.attrs.memberCount;
  return typeof recorded === "number" ? recorded : graph.nodes.filter((node) => node.groupId === groupId).length;
};

/**
 * Collapses every group not in `expanded` (decision C8): its members are
 * hidden and edges touching them are redrawn to the group itself, deduplicated
 * and without self-loops. The result is an ordinary graph, so layout stays
 * deterministic for each collapse state.
 */
export const collapseGroups = (graph: Graph, expanded: ReadonlySet<string>): Graph => {
  const groupIds = new Set(graph.nodes.filter((node) => groupNodeTypes.includes(node.type)).map((node) => node.id));
  const hiddenOwner = new Map(
    graph.nodes.flatMap((node) =>
      node.groupId !== undefined && groupIds.has(node.groupId) && !expanded.has(node.groupId)
        ? [[node.id, node.groupId] as const]
        : [],
    ),
  );
  if (hiddenOwner.size === 0) {
    return graph;
  }
  const seen = new Set<string>();
  const edges = graph.edges.flatMap((edge): Edge[] => {
    const source = hiddenOwner.get(edge.source) ?? edge.source;
    const target = hiddenOwner.get(edge.target) ?? edge.target;
    const key = [source, target, edge.kind, edge.origin, edge.label ?? ""].join("|");
    if (source === target || seen.has(key)) {
      return [];
    }
    seen.add(key);
    return [{ ...edge, source, target }];
  });
  return {
    nodes: graph.nodes.filter((node) => !hiddenOwner.has(node.id) && !hiddenOwner.has(node.parentId ?? "")),
    edges,
  };
};
