import { externalContainerType, subnetLabel, type Edge, type Graph, type Node } from "@aws-diagrammer/shared";
// The bundled build runs in the browser without a worker package; "elkjs" itself
// optionally requires `web-worker`, which Vite leaves as an unresolvable bare import.
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js";

export type LayoutNode = Readonly<{
  height: number;
  id: string;
  parentId?: string;
  width: number;
  x: number;
  y: number;
}>;

export type ElkLayout = (graph: ElkNode) => Promise<ElkNode>;

const dimensionsFor = (node: Node): Readonly<{ height: number; width: number }> => {
  switch (node.type) {
    case "container:region":
      return { height: 640, width: 960 };
    case "ec2:vpc":
      return { height: 480, width: 720 };
    case "container:availability-zone":
      return { height: 360, width: 520 };
    case "ec2:subnet":
      return { height: 180, width: 280 };
    case "container:regional-services":
      return { height: 240, width: 260 };
    default:
      return { height: 72, width: 168 };
  }
};

const edgeId = (edge: Edge): string =>
  [edge.source, edge.target, edge.kind, edge.origin, edge.label ?? ""].join("|");

const fixedLayoutOptions = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.hierarchyHandling": "INCLUDE_CHILDREN",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
  "elk.padding": "[top=48,left=32,bottom=32,right=32]",
  "elk.spacing.nodeNode": "40",
} as const;

/**
 * When declared references produced an "Outside this account" container, the
 * root is partitioned so that container is laid out after every Region,
 * beside them and never overlapping (decision D5). Without one, the root
 * keeps the Milestone 1 options.
 */
const rootLayoutOptions = (hasExternal: boolean): Record<string, string> =>
  hasExternal ? { ...fixedLayoutOptions, "elk.partitioning.activate": "true" } : fixedLayoutOptions;

const rootPartition = (node: Node): Pick<ElkNode, "layoutOptions"> => ({
  layoutOptions: { "elk.partitioning.partition": node.type === externalContainerType ? "1" : "0" },
});

const subnetPadding = "[top=36,left=12,bottom=12,right=12]";
/** Icon, margins, and about 7.5 px per label character at the exports' 13 px font. */
const subnetMinimumWidth = (node: Node): number => 40 + Math.ceil(subnetLabel(node).length * 7.5);
/**
 * Region containers partition their children so the regional-services band
 * is always laid out last: along the Region's right edge in this left-to-right
 * layered layout (decision C5a).
 */
const layoutOptionsFor = (node: Node, parentType: string | undefined): Pick<ElkNode, "layoutOptions"> => {
  if (node.type === "ec2:subnet") {
    // Room for the header (name and Public/Private badge) above the children (decision H3).
    // The label (name, cue, CIDR) is drawn in one line in the exports, so the box is at least that wide (decision H4).
    return {
      layoutOptions: {
        "elk.padding": subnetPadding,
        "elk.nodeSize.constraints": "MINIMUM_SIZE",
        "elk.nodeSize.minimum": `(${subnetMinimumWidth(node)},0)`,
      },
    };
  }
  if (node.type === "container:region") {
    return { layoutOptions: { "elk.partitioning.activate": "true" } };
  }
  if (parentType === "container:region") {
    return {
      layoutOptions: { "elk.partitioning.partition": node.type === "container:regional-services" ? "1" : "0" },
    };
  }
  return {};
};

export const toElkGraph = (graph: Graph): ElkNode => {
  const nodes = [...graph.nodes].sort((left, right) => left.id.localeCompare(right.id));
  const childIds = new Set(
    nodes.flatMap((node) => (node.parentId === undefined ? [] : [node.parentId])),
  );
  const types = new Map(nodes.map((node) => [node.id, node.type]));
  const hasExternal = nodes.some((node) => node.type === externalContainerType);
  const elkNodes = new Map<string, ElkNode>();
  for (const node of nodes) {
    elkNodes.set(node.id, {
      id: node.id,
      ...dimensionsFor(node),
      ...(childIds.has(node.id) ? { children: [] } : {}),
      ...(hasExternal && node.parentId === undefined
        ? rootPartition(node)
        : layoutOptionsFor(node, node.parentId === undefined ? undefined : types.get(node.parentId))),
    });
  }
  const roots: ElkNode[] = [];
  for (const node of nodes) {
    const elkNode = elkNodes.get(node.id);
    if (elkNode === undefined) {
      throw new Error(`Layout node missing: ${node.id}`);
    }
    if (node.parentId === undefined) {
      roots.push(elkNode);
      continue;
    }
    const parent = elkNodes.get(node.parentId);
    if (parent === undefined) {
      throw new Error(`Layout parent missing: ${node.parentId}`);
    }
    parent.children = [...(parent.children ?? []), elkNode];
  }
  const edges: ElkExtendedEdge[] = [...graph.edges]
    .sort((left, right) => edgeId(left).localeCompare(edgeId(right)))
    .map((edge) => ({
      id: edgeId(edge),
      sources: [edge.source],
      targets: [edge.target],
    }));
  return {
    id: "layout-root",
    children: roots,
    edges,
    layoutOptions: rootLayoutOptions(hasExternal),
  };
};

const round = (value: number | undefined): number =>
  Math.round((value ?? 0) * 100) / 100;

const flattenLayout = (
  node: ElkNode,
  parentId: string | undefined,
): LayoutNode[] =>
  (node.children ?? []).flatMap((child) => {
    const width = round(child.width);
    const height = round(child.height);
    const position: LayoutNode = {
      id: child.id,
      x: round(child.x),
      y: round(child.y),
      width,
      height,
      ...(parentId === undefined ? {} : { parentId }),
    };
    if (![position.x, position.y, width, height].every(Number.isFinite)) {
      throw new Error(`ELK returned non-finite geometry for ${child.id}`);
    }
    return [position, ...flattenLayout(child, child.id)];
  });

// The bundled build runs in-thread, so there is no worker to terminate.
const defaultLayout: ElkLayout = (graph) => new ELK().layout(graph);

export type LayoutEdgeRoute = Readonly<{ id: string; points: ReadonlyArray<Readonly<{ x: number; y: number }>> }>;

/** Every edge route in the laid-out tree, start point, bend points, then end point. */
const collectRoutes = (node: ElkNode): LayoutEdgeRoute[] => [
  ...(node.edges ?? []).flatMap((edge): LayoutEdgeRoute[] =>
    (edge.sections ?? []).slice(0, 1).map((section) => ({
      id: edge.id,
      points: [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map((point) => ({
        x: round(point.x),
        y: round(point.y),
      })),
    })),
  ),
  ...(node.children ?? []).flatMap(collectRoutes),
];

/**
 * The layout plus edge routes in absolute (root) coordinates, for exports
 * (Milestone 5 Task 1.2). Node positions are the same as
 * `layoutNetworkGraph`'s; only the JSON edge-coordinate mode differs.
 */
export const layoutForExport = async (
  graph: Graph,
  layout: ElkLayout = defaultLayout,
): Promise<Readonly<{ nodes: LayoutNode[]; routes: LayoutEdgeRoute[] }>> => {
  const elkGraph = toElkGraph(graph);
  const result = await layout({ ...elkGraph, layoutOptions: { ...elkGraph.layoutOptions, "elk.json.edgeCoords": "ROOT" } });
  return {
    nodes: flattenLayout(result, undefined).sort((left, right) => left.id.localeCompare(right.id)),
    routes: collectRoutes(result).sort((left, right) => left.id.localeCompare(right.id)),
  };
};

export const layoutNetworkGraph = async (
  graph: Graph,
  layout: ElkLayout = defaultLayout,
): Promise<LayoutNode[]> => {
  const result = await layout(toElkGraph(graph));
  return flattenLayout(result, undefined).sort((left, right) =>
    left.id.localeCompare(right.id),
  );
};
