import { describe, expect, test } from "@jest/globals";
import {
  deriveTagKeys,
  graphSchema,
  parseRulesConfigYaml,
  subsystemView,
  withDeclaredDependencies,
  type RulesConfig,
} from "@aws-diagrammer/shared";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { layoutForExport } from "../../diagram/layout.js";
import { samplePngDataUrl } from "./exporters.js";
import { buildExport, type ExportContext, type ExportDependencies, type ExportFormat } from "./exportView.js";
import { loadIcons } from "./icons.js";
import { svgSize } from "./png.js";
import { blobBytes, unpack } from "./pptxTestSupport.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const fromRoot = (path: string): string => resolve(repositoryRoot, path);
const iconDirectory = fromRoot("frontend/public/assets/aws");

/** Bytes as a binary string (Latin-1), so CRLF and UTF-8 are compared exactly. */
const latin1 = (bytes: ArrayBuffer): string => Array.from(new Uint8Array(bytes), (byte) => String.fromCharCode(byte)).join("");
const utf8 = (bytes: ArrayBuffer): string => Buffer.from(bytes).toString("utf8");

const golden = async (file: string, content: Buffer): Promise<Buffer> => {
  const path = fromRoot(`fixtures/golden/${file}`);
  if (process.env.WRITE_GOLDEN === "1") {
    await writeFile(path, content);
  }
  return readFile(path);
};

/** One fixture scan, one view: the ArcGIS Maritime view, scanned with OpenSearch denied. */
const contextFor = async (rulesFile: string): Promise<ExportContext> => {
  const rules: RulesConfig = parseRulesConfigYaml(await readFile(fromRoot(rulesFile), "utf8"));
  const graph = graphSchema.parse(JSON.parse(await readFile(fromRoot("fixtures/golden/arcgis-enterprise-graph.json"), "utf8")));
  const view = subsystemView(withDeclaredDependencies(graph, rules).graph, deriveTagKeys(rules), "Maritime");
  return {
    graph: view.graph,
    roles: new Map(view.entries.map((entry) => [entry.id, entry])),
    rules,
    warnings: [{ service: "es", region: "us-gov-west-1", code: "access-denied", message: "denied" }],
    accountId: "111122223333",
    scannedAt: "2026-10-21T14:05:00.000Z",
    viewName: "Maritime",
    viewTitle: "Maritime",
    rulesFileName: rulesFile.split("/").pop() ?? rulesFile,
  };
};

/** The real ELK layout and the real bundled icons; only rasterizing is stood in for (F12). */
const dependencies = (rasterized: Array<Readonly<{ svg: string; width: number; height: number }>>): ExportDependencies => ({
  layout: layoutForExport,
  loadIcons: (nodes) => loadIcons(nodes, (url) => readFile(resolve(iconDirectory, url.replace("/assets/aws/", "")), "utf8")),
  rasterize: (svg, width, height) => {
    rasterized.push({ svg, width, height });
    return Promise.resolve(new Blob(["png"], { type: "image/png" }));
  },
  toDataUrl: () => Promise.resolve(samplePngDataUrl),
});

const exportBytes = async (format: ExportFormat, context: ExportContext, rasterized: Parameters<typeof dependencies>[0] = []) =>
  blobBytes((await buildExport(format, context, dependencies(rasterized))).blob);

const egis = "fixtures/config/tag-rules.egis.yaml";

describe("export goldens for the ArcGIS Maritime view (one fixture scan)", () => {
  test.each<[ExportFormat, string]>([
    ["svg", "arcgis-enterprise-maritime.svg"],
    ["drawio", "arcgis-enterprise-maritime.drawio"],
    ["csv", "arcgis-enterprise-maritime.csv"],
  ])("%s matches its golden byte for byte", async (format, file) => {
    const produced = await exportBytes(format, await contextFor(egis));
    expect(latin1(produced)).toBe(latin1(Uint8Array.from(await golden(file, Buffer.from(produced))).buffer));
  });

  test("PowerPoint slide XML matches its golden (the zip itself carries timestamps, F12)", async () => {
    const parts = await unpack(new Blob([await exportBytes("pptx", await contextFor(egis))]));
    const slide = parts.get("ppt/slides/slide1.xml") ?? "";
    expect(slide).toBe((await golden("arcgis-enterprise-maritime.pptx-slide1.xml", Buffer.from(slide, "utf8"))).toString("utf8"));
  });

  test("PNG renders the stamped SVG at 1x and 2x of its size (pixels depend on the browser, F12)", async () => {
    const context = await contextFor(egis);
    const svg = utf8(await exportBytes("svg", context));
    const size = svgSize(svg);
    for (const [format, scale] of [
      ["png-1x", 1],
      ["png-2x", 2],
    ] as const) {
      const rasterized: Parameters<typeof dependencies>[0] = [];
      await exportBytes(format, context, rasterized);
      expect(rasterized).toEqual([{ svg, width: Math.round(size.width * scale), height: Math.round(size.height * scale) }]);
    }
  });

  test("draw.io parses as XML and contains no http(s) URL", async () => {
    const xml = utf8(await exportBytes("drawio", await contextFor(egis)));
    expect(new DOMParser().parseFromString(xml, "application/xml").getElementsByTagName("parsererror")).toHaveLength(0);
    expect(xml).not.toMatch(/https?:/u);
  });

  test("the second rules file's marking appears in every format", async () => {
    const context = await contextFor("fixtures/config/tag-rules.acme.yaml");
    for (const format of ["svg", "drawio", "csv"] as const) {
      expect({ format, marked: utf8(await exportBytes(format, context)).includes("CONTROLLED") }).toEqual({ format, marked: true });
    }
    const rasterized: Parameters<typeof dependencies>[0] = [];
    await exportBytes("png-2x", context, rasterized);
    expect(rasterized[0]?.svg).toContain("CONTROLLED");
    const slide = (await unpack(new Blob([await exportBytes("pptx", context)]))).get("ppt/slides/slide1.xml") ?? "";
    expect(slide).toContain("CONTROLLED");
  });
});
