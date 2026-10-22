import { describe, expect, test } from "@jest/globals";
import type { ExporterSample } from "@aws-diagrammer/shared";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { fixtureRules } from "../../test/rulesFixture.js";
import { frontendExporters } from "./exporters.js";
import { unpack } from "./pptxTestSupport.js";

/** The text an exporter's decoration lives in: the output itself, or every slide of a deck. */
const inspect = async (output: string | Blob): Promise<string> =>
  typeof output === "string"
    ? output
    : [...(await unpack(output)).entries()]
        .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/u.test(name))
        .map(([, xml]) => xml)
        .join("\n");

const directory = dirname(fileURLToPath(import.meta.url));
const exporterName = /^export const ((?:to[A-Z][A-Za-z]*)|(?:[a-z][A-Za-z]*Csv)) =/gmu;

const sample: ExporterSample = {
  graph: {
    nodes: [
      {
        id: "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-sample",
        type: "ec2:instance",
        name: "sample-host",
        region: "us-gov-west-1",
        attachments: [],
        tags: {},
        tagReadState: "known",
        attrs: {},
      },
    ],
    edges: [],
  },
  rules: { ...fixtureRules, markings: { enabled: true, text: "SENTINEL-MARKING", color: "#123456" } },
  warnings: [{ service: "sentinel-service", region: "us-gov-west-1", code: "access-denied", message: "denied" }],
};
const count = (text: string, part: string): number => text.split(part).length - 1;

describe("frontend decorate-export enforcement", () => {
  test.each(frontendExporters.map((exporter) => [exporter.name, exporter] as const))(
    "%s carries the marking and the coverage note from exportStamp",
    async (_name, exporter) => {
      const output = await inspect(await exporter.run(sample));
      expect(count(output, "SENTINEL-MARKING")).toBeGreaterThanOrEqual(exporter.markingTopAndBottom ? 2 : 1);
      expect(output).toContain("sentinel-service: us-gov-west-1 (access denied)");
    },
  );

  test.each(frontendExporters.map((exporter) => [exporter.name, exporter] as const))(
    "%s adds nothing when markings are off and the scan was complete",
    async (_name, exporter) => {
      const output = await inspect(await exporter.run({ ...sample, rules: fixtureRules, warnings: [] }));
      expect(output).not.toContain("SENTINEL-MARKING");
      expect(output).not.toContain("Partial scan");
    },
  );

  test("every frontend exporter is registered", async () => {
    const found = new Set<string>();
    for (const entry of await readdir(directory)) {
      if (/\.tsx?$/u.test(entry) && !/\.test\.tsx?$/u.test(entry)) {
        for (const match of (await readFile(join(directory, entry), "utf8")).matchAll(exporterName)) {
          found.add(match[1] ?? "");
        }
      }
    }
    expect([...found].sort()).toEqual(frontendExporters.map((exporter) => exporter.name).sort());
  });
});
