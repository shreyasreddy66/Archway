import type { ViewEntry } from "../subsystems/subsystemView.js";
import { drawioContainerTypes, drawioStyleFor } from "./drawioShapes.js";
import type { ExportStamp } from "./exportStamp.js";
import type { ExportBox, ExportGeometry } from "./geometry.js";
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

const vertex = (id: string, value: string, style: string, parent: string, x: number, y: number, width: number, height: number): string =>
  `<mxCell id="${escapeXml(id)}" value="${escapeXml(value)}" style="${escapeXml(style)}" vertex="1" parent="${escapeXml(parent)}"><mxGeometry x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" as="geometry"/></mxCell>`;

/**
 * A container cell: nested inside its parent container with parent-relative
 * geometry, or at the page root offset by the marking rows.
 */
const containerCell = (box: ExportBox, origin: Readonly<{ x: number; y: number }>, placed: ReadonlySet<string>): string => {
  const nested = box.parentId !== undefined && placed.has(box.parentId);
  return vertex(
    drawioCellId(box.node.id),
    box.node.name,
    drawioStyleFor(box.node),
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
      ...(marking === undefined ? [] : [vertex("marking-top", marking.text, markingStyle, "1", 0, 0, width, drawioPage.markingHeight)]),
      ...(stamp.coverageNote === undefined
        ? []
        : [vertex("coverage-note", stamp.coverageNote, noteStyle, "1", drawioPage.padding, noteY, width - 2 * drawioPage.padding, drawioPage.noteHeight)]),
    ],
    bottom: marking === undefined ? [] : [vertex("marking-bottom", marking.text, markingStyle, "1", 0, bottomY, width, drawioPage.markingHeight)],
  };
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
    cells.push(containerCell(box, origin, placed));
    placed.add(box.node.id);
  }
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
