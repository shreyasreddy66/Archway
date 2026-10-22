import { describe, expect, test } from "@jest/globals";
import { exportGeometry, exportStamp, graphSchema, toSvg } from "@aws-diagrammer/shared";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { iconFileFor } from "../../diagram/awsIcons.js";
import { typeLabelFor } from "../../diagram/flowModel.js";
import { layoutForExport } from "../../diagram/layout.js";
import { fixtureRules } from "../../test/rulesFixture.js";
import { loadIcons } from "./icons.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const iconDirectory = resolve(repositoryRoot, "frontend/public/assets/aws");

describe("SVG export with the bundled icons", () => {
  test("is a well-formed standalone document", async () => {
    const graph = graphSchema.parse(
      JSON.parse(await readFile(resolve(repositoryRoot, "fixtures/golden/arcgis-enterprise-graph.json"), "utf8")),
    );
    const layout = await layoutForExport(graph);
    const icons = await loadIcons(graph.nodes, (url) => readFile(resolve(iconDirectory, url.replace("/assets/aws/", "")), "utf8"));
    const svg = toSvg({
      geometry: exportGeometry(graph, layout.nodes, layout.routes),
      stamp: exportStamp({ ...fixtureRules, markings: { enabled: true, text: "UNCLASSIFIED", color: "#007a33" } }, []),
      icons,
      iconFor: iconFileFor,
      typeLabel: typeLabelFor,
    });
    const document = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(document.getElementsByTagName("parsererror")).toHaveLength(0);
    expect(document.documentElement.tagName).toBe("svg");
    expect(document.querySelectorAll("g.resource").length).toBeGreaterThan(10);
    expect(document.querySelectorAll("defs image").length).toBe(icons.size);
    expect(icons.size).toBeGreaterThan(5);
    expect((svg.match(/https?:\/\/[^"\s]+/gu) ?? []).filter((url) => !url.startsWith("http://www.w3.org/"))).toEqual([]);
  });
});
