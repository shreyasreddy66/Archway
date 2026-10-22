import type { Edge, EdgeKind, EdgeOrigin } from "../schema/edge.js";
import type { Node } from "../schema/node.js";
import type { Graph } from "../schema/scan.js";

/** A laid-out box, relative to its parent (as ELK and the canvas produce it). */
export type LayoutBox = Readonly<{ id: string; x: number; y: number; width: number; height: number; parentId?: string }>;

export type Point = Readonly<{ x: number; y: number }>;

/** A laid-out edge route in absolute coordinates, keyed like the canvas edges. */
export type LayoutRoute = Readonly<{ id: string; points: readonly Point[] }>;

export type ExportBox = Readonly<{
  node: Node;
  /** Absolute position. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Position relative to the parent box (for formats that nest, such as draw.io). */
  relativeX: number;
  relativeY: number;
  parentId?: string;
  depth: number;
}>;

export type ExportEdge = Readonly<{
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  origin: EdgeOrigin;
  label?: string;
  /** Absolute polyline, start to end; empty when the layout produced no route. */
  points: readonly Point[];
}>;

export type ExportGeometry = Readonly<{
  /** Parents before children, then by node ID. */
  boxes: readonly ExportBox[];
  edges: readonly ExportEdge[];
  width: number;
  height: number;
}>;

/** The ID the canvas and the layout give an edge. */
export const edgeLayoutId = (edge: Edge): string =>
  [edge.source, edge.target, edge.kind, edge.origin, edge.label ?? ""].join("|");

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/**
 * Absolute geometry for an export of the drawn view (decision F1): node boxes
 * with parent offsets resolved, z-ordered parents first, and edge polylines.
 * Nodes without a layout box are left out, as on the canvas.
 */
export const exportGeometry = (
  view: Graph,
  boxes: readonly LayoutBox[],
  routes: readonly LayoutRoute[],
): ExportGeometry => {
  const byId = new Map(view.nodes.map((node) => [node.id, node]));
  const layout = new Map(boxes.map((box) => [box.id, box]));
  const absolute = new Map<string, Readonly<{ x: number; y: number; depth: number }>>();
  const resolve = (id: string, guard = 0): Readonly<{ x: number; y: number; depth: number }> | undefined => {
    const known = absolute.get(id);
    const box = layout.get(id);
    if (known !== undefined || box === undefined || guard > 64) {
      return known;
    }
    const parent = box.parentId === undefined ? undefined : resolve(box.parentId, guard + 1);
    const position = parent === undefined
      ? { x: box.x, y: box.y, depth: 0 }
      : { x: parent.x + box.x, y: parent.y + box.y, depth: parent.depth + 1 };
    absolute.set(id, position);
    return position;
  };
  const exportBoxes = boxes
    .flatMap((box): ExportBox[] => {
      const node = byId.get(box.id);
      const position = resolve(box.id);
      return node === undefined || position === undefined
        ? []
        : [
            {
              node,
              x: position.x,
              y: position.y,
              width: box.width,
              height: box.height,
              relativeX: box.x,
              relativeY: box.y,
              ...(box.parentId === undefined ? {} : { parentId: box.parentId }),
              depth: position.depth,
            },
          ];
    })
    .sort((left, right) => left.depth - right.depth || compareText(left.node.id, right.node.id));
  const routeById = new Map(routes.map((route) => [route.id, route.points]));
  const placed = new Set(exportBoxes.map((box) => box.node.id));
  const edges = view.edges
    .filter((edge) => placed.has(edge.source) && placed.has(edge.target))
    .map((edge): ExportEdge => ({
      id: edgeLayoutId(edge),
      source: edge.source,
      target: edge.target,
      kind: edge.kind,
      origin: edge.origin,
      ...(edge.label === undefined ? {} : { label: edge.label }),
      points: routeById.get(edgeLayoutId(edge)) ?? [],
    }))
    .sort((left, right) => compareText(left.id, right.id));
  const width = Math.max(0, ...exportBoxes.map((box) => box.x + box.width));
  const height = Math.max(0, ...exportBoxes.map((box) => box.y + box.height));
  return { boxes: exportBoxes, edges, width, height };
};
