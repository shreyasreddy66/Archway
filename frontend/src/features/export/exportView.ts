import {
  exportGeometry,
  exportStamp,
  inventoryCsv,
  toDrawio,
  toSvg,
  type Graph,
  type RulesConfig,
  type ScanWarning,
  type ViewEntry,
} from "@aws-diagrammer/shared";

import { iconFileFor } from "../../diagram/awsIcons.js";
import { typeLabelFor } from "../../diagram/flowModel.js";
import { collapseGroups } from "../../diagram/groups.js";
import { layoutForExport } from "../../diagram/layout.js";
import { loadIcons } from "./icons.js";
import { createRasterizer, svgSize, toPng, type Rasterizer } from "./png.js";
import { toPptx } from "./pptx.js";

export const pptxMimeType = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

export const exportFormats = ["csv", "svg", "png-1x", "png-2x", "drawio", "pptx"] as const;
export type ExportFormat = (typeof exportFormats)[number];

export const formatLabels: Readonly<Record<ExportFormat, string>> = {
  csv: "CSV inventory",
  svg: "SVG",
  "png-1x": "PNG (1x)",
  "png-2x": "PNG (2x)",
  drawio: "draw.io",
  pptx: "PowerPoint",
};

const extensions: Readonly<Record<ExportFormat, string>> = {
  csv: "csv",
  svg: "svg",
  "png-1x": "png",
  "png-2x": "png",
  drawio: "drawio",
  pptx: "pptx",
};

/** The current view and everything an export of it needs. */
export type ExportContext = Readonly<{
  /** The drawn view's graph: the whole account, a sub-system, or Unassigned. */
  graph: Graph;
  roles?: ReadonlyMap<string, ViewEntry>;
  rules: RulesConfig;
  warnings: readonly ScanWarning[];
  accountId: string;
  scannedAt: string;
  /** `all`, the sub-system value, or `unassigned`, for the file name (F7). */
  viewName: string;
  /** Shown on the PowerPoint slide. */
  viewTitle: string;
  rulesFileName: string;
}>;

export type ExportDependencies = Readonly<{
  layout: typeof layoutForExport;
  loadIcons: typeof loadIcons;
  rasterize: Rasterizer;
  toDataUrl: (blob: Blob) => Promise<string>;
}>;

const blobDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("unreadable image")));
    reader.onerror = () => reject(new Error("unreadable image"));
    reader.readAsDataURL(blob);
  });

export const browserExportDependencies = (): ExportDependencies => ({
  layout: layoutForExport,
  loadIcons,
  rasterize: createRasterizer(),
  toDataUrl: blobDataUrl,
});

/** `<accountId>-<view>-<YYYYMMDD-HHmm>.<ext>`, timed by the scan, not the export (decision F7). */
export const exportFileName = (context: Pick<ExportContext, "accountId" | "viewName" | "scannedAt">, format: ExportFormat): string => {
  const view = context.viewName.replace(/[^A-Za-z0-9._-]+/gu, "-").replace(/^-+|-+$/gu, "") || "view";
  const time = new Date(context.scannedAt).toISOString();
  const stamp = `${time.slice(0, 4)}${time.slice(5, 7)}${time.slice(8, 10)}-${time.slice(11, 13)}${time.slice(14, 16)}`;
  return `${context.accountId}-${view}-${stamp}.${extensions[format]}`;
};

/**
 * Builds one export of the current view. Every format is decorated through
 * `exportStamp` (AGENTS.md): CSV directly, SVG and draw.io from the stamp,
 * and PNG and PowerPoint from the stamped SVG. Groups are exported collapsed
 * and every edge kind is included (decision F1a).
 */
export const buildExport = async (
  format: ExportFormat,
  context: ExportContext,
  dependencies: ExportDependencies = browserExportDependencies(),
): Promise<Readonly<{ fileName: string; blob: Blob }>> => {
  const fileName = exportFileName(context, format);
  if (format === "csv") {
    return { fileName, blob: new Blob([inventoryCsv(context.graph, context.rules, context.warnings)], { type: "text/csv;charset=utf-8" }) };
  }
  const stamp = exportStamp(context.rules, context.warnings);
  const drawn = collapseGroups(context.graph, new Set());
  const layout = await dependencies.layout(drawn);
  const geometry = exportGeometry(drawn, layout.nodes, layout.routes);
  const roles = context.roles === undefined ? {} : { roles: context.roles };
  if (format === "drawio") {
    return { fileName, blob: new Blob([toDrawio({ geometry, stamp, typeLabel: typeLabelFor, ...roles })], { type: "application/xml" }) };
  }
  const svg = toSvg({
    geometry,
    stamp,
    icons: await dependencies.loadIcons(drawn.nodes),
    iconFor: iconFileFor,
    typeLabel: typeLabelFor,
    ...roles,
  });
  if (format === "svg") {
    return { fileName, blob: new Blob([svg], { type: "image/svg+xml" }) };
  }
  if (format === "png-1x" || format === "png-2x") {
    return { fileName, blob: await toPng(svg, format === "png-1x" ? 1 : 2, dependencies.rasterize) };
  }
  const size = svgSize(svg);
  const png = await toPng(svg, 2, dependencies.rasterize);
  const deck = await toPptx({
    slides: [{ title: context.viewTitle, pngDataUrl: await dependencies.toDataUrl(png), width: size.width, height: size.height }],
    stamp,
    notes: `Account ${context.accountId}; scanned ${context.scannedAt}; rules ${context.rulesFileName}.`,
  });
  // pptxgenjs labels its blob as a plain zip; give it the PowerPoint type.
  return { fileName, blob: new Blob([deck], { type: pptxMimeType }) };
};
