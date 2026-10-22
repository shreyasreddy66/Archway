import { describe, expect, test } from "@jest/globals";
import {
  deriveTagKeys,
  exportGeometry,
  exportStamp,
  graphSchema,
  parseRulesConfigYaml,
  subsystemView,
  toDrawio,
  withDeclaredDependencies,
  type Graph,
} from "@aws-diagrammer/shared";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { typeLabelFor } from "../../diagram/flowModel.js";
import { layoutForExport } from "../../diagram/layout.js";

/** Reverses nodes, edges, and tags: input order must never change the export. */
const shuffled = (graph: Graph): Graph => ({
  nodes: [...graph.nodes].reverse().map((node) => ({ ...node, tags: Object.fromEntries(Object.entries(node.tags).reverse()) })),
  edges: [...graph.edges].reverse(),
});

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

/** The fixture system's own rules file (markings enabled). */
const loadRules = async () =>
  parseRulesConfigYaml(await readFile(resolve(repositoryRoot, "fixtures/config/tag-rules.egis.yaml"), "utf8"));

const maritime = async () => {
  const rules = await loadRules();
  const graph = graphSchema.parse(
    JSON.parse(await readFile(resolve(repositoryRoot, "fixtures/golden/arcgis-enterprise-graph.json"), "utf8")),
  );
  const declared = withDeclaredDependencies(graph, rules).graph;
  return subsystemView(declared, deriveTagKeys(rules), "Maritime");
};

const exportXml = async (view: Awaited<ReturnType<typeof maritime>>): Promise<string> => {
  const rules = await loadRules();
  const layout = await layoutForExport(view.graph);
  return toDrawio({
    geometry: exportGeometry(view.graph, layout.nodes, layout.routes),
    roles: new Map(view.entries.map((entry) => [entry.id, entry])),
    stamp: exportStamp(rules, [{ service: "es", region: "us-gov-west-1", code: "access-denied", message: "denied" }]),
    typeLabel: typeLabelFor,
  });
};

describe("draw.io export of the ArcGIS Maritime view", () => {
  test("parses as XML, with every parent, source, and target cell present", async () => {
    const view = await maritime();
    const document = new DOMParser().parseFromString(await exportXml(view), "application/xml");
    expect(document.getElementsByTagName("parsererror")).toHaveLength(0);
    expect(document.documentElement.tagName).toBe("mxfile");
    const cells = [...document.getElementsByTagName("mxCell")];
    const ids = new Set(cells.map((cell) => cell.getAttribute("id")));
    expect(ids.size).toBe(cells.length);
    for (const cell of cells.filter((entry) => entry.getAttribute("id") !== "0")) {
      expect(ids.has(cell.getAttribute("parent"))).toBe(true);
    }
    const edges = cells.filter((cell) => cell.getAttribute("edge") === "1");
    expect(edges.length).toBe(view.graph.edges.length);
    for (const edge of edges) {
      expect(ids.has(edge.getAttribute("source"))).toBe(true);
      expect(ids.has(edge.getAttribute("target"))).toBe(true);
    }
    const vertices = cells.filter((cell) => cell.getAttribute("vertex") === "1");
    expect(vertices.length).toBe(view.graph.nodes.length + 3);
  });

  test("contains no http(s) URL and no embedded image", async () => {
    const xml = await exportXml(await maritime());
    expect(xml).not.toMatch(/https?:/u);
    expect(xml).not.toMatch(/image=|data:image/u);
  });

  test("is identical for shuffled input", async () => {
    const view = await maritime();
    expect(await exportXml({ ...view, graph: shuffled(view.graph) })).toBe(await exportXml(view));
  });
});
