import { containerLabel, secondaryLine, subnetAccess } from "../nodeLabels.js";
import type { Node } from "../schema/node.js";
import type { ViewEntry } from "../subsystems/subsystemView.js";
import type { ExportStamp } from "./exportStamp.js";
import type { ExportBox, ExportEdge, ExportGeometry } from "./geometry.js";
import { markingTextColor } from "./markingColors.js";

export type SvgExportInput = Readonly<{
  geometry: ExportGeometry;
  /** View roles (sub-system views); omitted for "All resources". */
  roles?: ReadonlyMap<string, ViewEntry>;
  stamp: ExportStamp;
  /** Bundled icon SVG text by file name; inlined as data URIs (decision F2). */
  icons: ReadonlyMap<string, string>;
  /** The bundled icon file for a node, as the canvas uses. */
  iconFor: (node: Pick<Node, "type" | "attrs">) => string | undefined;
  /** The display label for a node type, as the canvas uses. */
  typeLabel: (type: string) => string;
}>;

/** Layout of the stamped document around the diagram (decisions F4, F8). */
const padding = 16;
const markingHeight = 28;
const noteHeight = 22;
const font = "Avenir Next, Helvetica Neue, Arial, sans-serif";

/** Container stroke colors and dash styles, matching the canvas stylesheet. */
const containerStyles: Readonly<Record<string, Readonly<{ stroke: string; dash?: string; fill?: string }>>> = {
  "container:region": { stroke: "#00a4a6", dash: "6 4" },
  "ec2:vpc": { stroke: "#8c4fff" },
  "container:availability-zone": { stroke: "#147eba", dash: "6 4" },
  "container:regional-services": { stroke: "#7d8998", dash: "2 3" },
  "container:external": { stroke: "#7d8998", dash: "6 4" },
  "public-subnet": { stroke: "#7aa116", fill: "#7aa11614" },
  "private-subnet": { stroke: "#00a4a6", fill: "#00a4a614" },
};

const containerTypes = new Set([
  "container:region",
  "container:regional-services",
  "container:external",
  "container:availability-zone",
  "ec2:vpc",
  "ec2:subnet",
]);

/** XML text and attribute escaping. */
export const escapeXml = (value: string): string =>
  value.replace(/[&<>"']/gu, (character) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot", "'": "apos" }[character] ?? ""};`);

const n = (value: number): string => String(Math.round(value * 100) / 100);

const styleKey = (node: Node): string => {
  const access = subnetAccess(node);
  return access === undefined ? node.type : `${access}-subnet`;
};

const iconId = (file: string): string => `icon-${file.replace(/[^a-z0-9]/giu, "-")}`;

const iconDefs = (input: SvgExportInput, boxes: readonly ExportBox[]): string[] => {
  const files = [...new Set(boxes.flatMap((box) => input.iconFor(box.node) ?? []))].sort();
  return files.flatMap((file) => {
    const svg = input.icons.get(file);
    return svg === undefined
      ? []
      : [`<image id="${iconId(file)}" width="1" height="1" href="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}"/>`];
  });
};

const iconUse = (input: SvgExportInput, node: Node, x: number, y: number, size: number): string => {
  const file = input.iconFor(node);
  return file === undefined || !input.icons.has(file)
    ? ""
    : `<use href="#${iconId(file)}" transform="translate(${n(x)} ${n(y)}) scale(${size})"/>`;
};

const roleAttributes = (entry: ViewEntry | undefined): string =>
  entry?.role === "context" ? ' opacity="0.55"' : "";

const containerSvg = (input: SvgExportInput, box: ExportBox): string => {
  const style = containerStyles[styleKey(box.node)] ?? { stroke: "#7d8998" };
  const entry = input.roles?.get(box.node.id);
  return [
    `<g class="container" data-id="${escapeXml(box.node.id)}"${roleAttributes(entry)}>`,
    `<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.width)}" height="${n(box.height)}" fill="${style.fill ?? "none"}" stroke="${style.stroke}" stroke-width="2"${style.dash === undefined ? "" : ` stroke-dasharray="${style.dash}"`}/>`,
    iconUse(input, box.node, box.x + 4, box.y + 4, 24),
    `<text x="${n(box.x + 32)}" y="${n(box.y + 20)}" fill="${style.stroke}" font-size="13">${escapeXml(containerLabel(box.node))}</text>`,
    "</g>",
  ].join("");
};

const flagText = (entry: ViewEntry | undefined): string =>
  entry?.flag === "needs-subsystem-tag" ? "Needs a sub-system tag" : entry?.flag === "tags-unreadable" ? "Tags unreadable" : "";

const resourceSvg = (input: SvgExportInput, box: ExportBox): string => {
  const entry = input.roles?.get(box.node.id);
  const shared = entry?.role === "shared";
  const sharedLabel = shared ? entry.subsystem : undefined;
  const dashed = shared || box.node.type === "external:declared";
  const lines = [
    `<text x="${n(box.x + 48)}" y="${n(box.y + 28)}" fill="#151515" font-size="13">${escapeXml(box.node.name)}</text>`,
    `<text x="${n(box.x + 48)}" y="${n(box.y + 46)}" fill="#6a6a6a" font-size="11">${escapeXml(secondaryLine(box.node, input.typeLabel(box.node.type)))}</text>`,
    sharedLabel === undefined
      ? ""
      : `<text x="${n(box.x + 48)}" y="${n(box.y + 62)}" fill="#4a4a4a" font-size="10">${escapeXml(sharedLabel)}</text>`,
    flagText(entry) === ""
      ? ""
      : `<text x="${n(box.x + 48)}" y="${n(box.y + 62)}" fill="#8c6400" font-size="10">${escapeXml(flagText(entry))}</text>`,
  ];
  return [
    `<g class="resource" data-id="${escapeXml(box.node.id)}"${roleAttributes(entry)}>`,
    `<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.width)}" height="${n(box.height)}" fill="#ffffff" stroke="${shared ? "#4a4a4a" : "#d4d4d4"}" stroke-width="${shared ? 2 : 1}"${dashed ? ' stroke-dasharray="5 3"' : ""}/>`,
    iconUse(input, box.node, box.x + 8, box.y + (box.height - 32) / 2, 32),
    ...lines,
    "</g>",
  ].join("");
};

const edgeSvg = (edge: ExportEdge): string => {
  if (edge.points.length < 2) {
    return "";
  }
  const points = edge.points.map((point) => `${n(point.x)},${n(point.y)}`).join(" ");
  const middle = edge.points[Math.floor((edge.points.length - 1) / 2)];
  const next = edge.points[Math.floor((edge.points.length - 1) / 2) + 1] ?? middle;
  const label =
    edge.label === undefined || middle === undefined || next === undefined
      ? ""
      : `<text x="${n((middle.x + next.x) / 2)}" y="${n((middle.y + next.y) / 2 - 4)}" fill="#4a4a4a" font-size="10" text-anchor="middle">${escapeXml(edge.label)}</text>`;
  return `<g class="edge edge-${edge.kind}" data-id="${escapeXml(edge.id)}"><polyline points="${points}" fill="none" stroke="#7d8998" stroke-width="1.5"${edge.origin === "declared" ? ' stroke-dasharray="6 4"' : ""} marker-end="url(#arrow)"/>${label}</g>`;
};

const markingRow = (stamp: ExportStamp, y: number, width: number, position: "top" | "bottom"): string =>
  stamp.marking === undefined
    ? ""
    : `<g class="marking marking-${position}"><rect x="0" y="${n(y)}" width="${n(width)}" height="${markingHeight}" fill="${escapeXml(stamp.marking.color)}"/><text x="${n(width / 2)}" y="${n(y + 19)}" fill="${markingTextColor(stamp.marking.color)}" font-size="14" font-weight="bold" text-anchor="middle">${escapeXml(stamp.marking.text)}</text></g>`;

/**
 * The drawn view as a standalone SVG document (spec, "Caching and exports"):
 * containers, resources with inlined icons, labelled edges, the marking at the
 * top and bottom, and the coverage note below the top marking. Deterministic.
 */
export const toSvg = (input: SvgExportInput): string => {
  const { geometry, stamp } = input;
  const width = geometry.width + 2 * padding;
  const top = (stamp.marking === undefined ? 0 : markingHeight) + (stamp.coverageNote === undefined ? 0 : noteHeight);
  const diagramTop = top + padding;
  const bottomMarkingY = diagramTop + geometry.height + padding;
  const height = bottomMarkingY + (stamp.marking === undefined ? 0 : markingHeight);
  const note =
    stamp.coverageNote === undefined
      ? ""
      : `<text class="coverage-note" x="${padding}" y="${n((stamp.marking === undefined ? 0 : markingHeight) + 16)}" fill="#8c3a00" font-size="12">${escapeXml(stamp.coverageNote)}</text>`;
  const containers = geometry.boxes.filter((box) => containerTypes.has(box.node.type));
  const resources = geometry.boxes.filter((box) => !containerTypes.has(box.node.type));
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" viewBox="0 0 ${n(width)} ${n(height)}" font-family="${font}" role="img">`,
    "<title>AWS architecture diagram</title>",
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#7d8998"/></marker>${iconDefs(input, geometry.boxes).join("")}</defs>`,
    `<rect width="${n(width)}" height="${n(height)}" fill="#ffffff"/>`,
    markingRow(stamp, 0, width, "top"),
    note,
    `<g class="diagram" transform="translate(${padding} ${n(diagramTop)})">`,
    ...containers.map((box) => containerSvg(input, box)),
    ...geometry.edges.map(edgeSvg),
    ...resources.map((box) => resourceSvg(input, box)),
    "</g>",
    markingRow(stamp, bottomMarkingY, width, "bottom"),
    "</svg>",
  ]
    .filter((part) => part !== "")
    .join("\n")
    .concat("\n");
};
