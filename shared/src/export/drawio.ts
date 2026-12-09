import { containerLabel, secondaryLine } from "../nodeLabels.js";
import type { ViewEntry } from "../subsystems/subsystemView.js";
import { drawioContainerTypes, drawioStyleFor } from "./drawioShapes.js";
import type { ExportStamp } from "./exportStamp.js";
import type { ExportBox, ExportEdge, ExportGeometry } from "./geometry.js";
import { markingTextColor } from "./markingColors.js";
import { escapeXml } from "./svg.js";

export type DrawioExportInput = Readonly<{
  geometry: ExportGeometry;
  /** View roles (sub-system views); omitted for "All resources". */
  roles?: ReadonlyMap<string, ViewEntry>;
  stamp: ExportStamp;
  /** The display label for a node type, as the canvas uses. */
  typeLabel: (type: string) => string;
}>;

/** Page layout around the diagram, matching the SVG export (decisions F4, F8). */
export const drawioPage = { padding: 16, markingHeight: 28, noteHeight: 22 } as const;

const n = (value: number): string => String(Math.round(value * 100) / 100);

/** Cell IDs are the node IDs themselves: stable across exports and unique (decision F9). */
export const drawioCellId = (nodeId: string): string => nodeId;

/** Where the diagram starts on the page: below the top marking and coverage note. */
export const diagramOrigin = (stamp: ExportStamp): Readonly<{ x: number; y: number }> => ({
  x: drawioPage.padding,
  y:
    (stamp.marking === undefined ? 0 : drawioPage.markingHeight) +
    (stamp.coverageNote === undefined ? 0 : drawioPage.noteHeight) +
    drawioPage.padding,
});

/**
 * A vertex cell. Every style sets `html=1`, so `value` must already be
 * HTML-escaped; it is XML-escaped again here as an attribute.
 */
const vertex = (id: string, value: string, style: string, parent: string, x: number, y: number, width: number, height: number): string =>
  `<mxCell id="${escapeXml(id)}" value="${escapeXml(value)}" style="${escapeXml(style)}" vertex="1" parent="${escapeXml(parent)}"><mxGeometry x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" as="geometry"/></mxCell>`;

/**
 * View roles in draw.io terms, matching the canvas: context is muted, shared
 * resources get a dashed dark outline (decision F1).
 */
export const roleStyle = (style: string, entry: ViewEntry | undefined): string => {
  if (entry?.role === "context") {
    return `${style}opacity=55;`;
  }
  if (entry?.role === "shared") {
    return `${style.replace("strokeColor=none;", "")}strokeColor=#4A4A4A;strokeWidth=2;dashed=1;`;
  }
  return style;
};

/** An HTML label (the styles set `html=1`): escaped name, type, and any role line. */
const resourceLabel = (input: DrawioExportInput, box: ExportBox): string => {
  const entry = input.roles?.get(box.node.id);
  const extra =
    entry?.role === "shared" && entry.subsystem !== undefined
      ? `Shared: ${entry.subsystem}`
      : entry?.flag === "needs-subsystem-tag"
        ? "Needs a sub-system tag"
        : entry?.flag === "tags-unreadable"
          ? "Tags unreadable"
          : undefined;
  return [box.node.name, secondaryLine(box.node, input.typeLabel(box.node.type)), ...(extra === undefined ? [] : [extra])].map(escapeXml).join("<br>");
};

/**
 * A cell nested inside its parent container with parent-relative geometry,
 * or at the page root offset by the marking rows.
 */
const placedCell = (
  box: ExportBox,
  value: string,
  style: string,
  origin: Readonly<{ x: number; y: number }>,
  placed: ReadonlySet<string>,
): string => {
  const nested = box.parentId !== undefined && placed.has(box.parentId);
  return vertex(
    drawioCellId(box.node.id),
    value,
    style,
    nested && box.parentId !== undefined ? drawioCellId(box.parentId) : "1",
    nested ? box.relativeX : origin.x + box.x,
    nested ? box.relativeY : origin.y + box.y,
    box.width,
    box.height,
  );
};

/** Text cells for the marking (top and bottom) and the coverage note, from the stamp only (decision F10). */
const stampCells = (stamp: ExportStamp, width: number, bottomY: number): Readonly<{ top: string[]; bottom: string[] }> => {
  const marking = stamp.marking;
  const markingStyle =
    marking === undefined
      ? ""
      : `text;html=1;align=center;verticalAlign=middle;fontStyle=1;fontSize=14;fillColor=${marking.color};fontColor=${markingTextColor(marking.color)};strokeColor=none;movable=0;resizable=0;rotatable=0;deletable=0;editable=0;locked=1;`;
  const noteStyle =
    "text;html=1;align=left;verticalAlign=middle;fontSize=12;fontColor=#8C3A00;strokeColor=none;fillColor=none;movable=0;resizable=0;rotatable=0;deletable=0;editable=0;locked=1;";
  const noteY = marking === undefined ? 0 : drawioPage.markingHeight;
  return {
    top: [
      ...(marking === undefined ? [] : [vertex("marking-top", escapeXml(marking.text), markingStyle, "1", 0, 0, width, drawioPage.markingHeight)]),
      ...(stamp.coverageNote === undefined
        ? []
        : [vertex("coverage-note", escapeXml(stamp.coverageNote), noteStyle, "1", drawioPage.padding, noteY, width - 2 * drawioPage.padding, drawioPage.noteHeight)]),
    ],
    bottom: marking === undefined ? [] : [vertex("marking-bottom", escapeXml(marking.text), markingStyle, "1", 0, bottomY, width, drawioPage.markingHeight)],
  };
};

/** Edge cell IDs derive from the edge's own key, so they are stable too (F9). */
export const drawioEdgeId = (edge: Pick<ExportEdge, "id">): string => `edge:${edge.id}`;

/**
 * An orthogonal, labelled edge from source cell to target cell. Its bend
 * points become draw.io waypoints in page coordinates; declared (ConnectsTo)
 * edges are dashed, as on the canvas.
 */
const edgeCell = (edge: ExportEdge, origin: Readonly<{ x: number; y: number }>): string => {
  const style = `edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;html=1;endArrow=block;endFill=1;strokeColor=#7D8998;fontSize=10;fontColor=#4A4A4A;${
    edge.origin === "declared" ? "dashed=1;" : ""
  }`;
  const bends = edge.points.slice(1, -1);
  const waypoints =
    bends.length === 0
      ? ""
      : `<Array as="points">${bends.map((point) => `<mxPoint x="${n(origin.x + point.x)}" y="${n(origin.y + point.y)}"/>`).join("")}</Array>`;
  return `<mxCell id="${escapeXml(drawioEdgeId(edge))}" value="${escapeXml(escapeXml(edge.label ?? ""))}" style="${escapeXml(style)}" edge="1" parent="1" source="${escapeXml(drawioCellId(edge.source))}" target="${escapeXml(drawioCellId(edge.target))}"><mxGeometry relative="1" as="geometry">${waypoints}</mxGeometry></mxCell>`;
};

/** Container boxes in parent-first order, as `exportGeometry` sorts them. */
export const containerBoxes = (geometry: ExportGeometry): ExportBox[] =>
  geometry.boxes.filter((box) => drawioContainerTypes.includes(box.node.type));

/**
 * The drawn view as an uncompressed draw.io (mxGraph) file. Containers nest
 * Region > VPC > AZ > subnet as draw.io container cells, so they move
 * together when edited. Deterministic.
 */
export const toDrawio = (input: DrawioExportInput): string => {
  const origin = diagramOrigin(input.stamp);
  const width = input.geometry.width + 2 * drawioPage.padding;
  const bottomY = origin.y + input.geometry.height + drawioPage.padding;
  const height = bottomY + (input.stamp.marking === undefined ? 0 : drawioPage.markingHeight);
  const stamp = stampCells(input.stamp, width, bottomY);
  const containers = containerBoxes(input.geometry);
  const placed = new Set<string>();
  const cells: string[] = [];
  for (const box of containers) {
    cells.push(placedCell(box, escapeXml(containerLabel(box.node)), roleStyle(drawioStyleFor(box.node), input.roles?.get(box.node.id)), origin, placed));
    placed.add(box.node.id);
  }
  // Resources after every container, inside the container the layout placed them in.
  const resources = input.geometry.boxes.filter((box) => !drawioContainerTypes.includes(box.node.type));
  for (const box of resources) {
    cells.push(
      placedCell(box, resourceLabel(input, box), roleStyle(drawioStyleFor(box.node), input.roles?.get(box.node.id)), origin, placed),
    );
  }
  // Edges last, so draw.io paints them over the boxes they connect.
  cells.push(...input.geometry.edges.map((edge) => edgeCell(edge, origin)));
  return [
    '<mxfile host="aws-diagrammer" type="device">',
    '<diagram id="aws-architecture" name="AWS architecture">',
    `<mxGraphModel dx="0" dy="0" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" pageWidth="${n(width)}" pageHeight="${n(height)}" math="0" shadow="0">`,
    "<root>",
    '<mxCell id="0"/>',
    '<mxCell id="1" parent="0"/>',
    ...stamp.top,
    ...cells,
    ...stamp.bottom,
    "</root>",
    "</mxGraphModel>",
    "</diagram>",
    "</mxfile>",
  ].join("\n").concat("\n");
};
