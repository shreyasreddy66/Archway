import { describe, expect, test } from "@jest/globals";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { RulesConfig } from "../schema/rulesConfig.js";
import { ec2Arn, node } from "../test/graphFixture.js";
import { rulesWith } from "../test/rulesFixture.js";
import { exportStamp, type ExportStamp } from "./exportStamp.js";
import { sharedExporters, type ExporterSample } from "./exporters.js";

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Exporters are named `to<Format>` or `<thing>Csv`; every one must be registered. */
const exporterName = /^export const ((?:to[A-Z][A-Za-z]*)|(?:[a-z][A-Za-z]*Csv)) =/gmu;

const sourceFiles = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        return entry.name === "test" ? [] : sourceFiles(path);
      }
      return /\.ts$/u.test(entry.name) && !entry.name.endsWith(".test.ts") ? [path] : [];
    }),
  );
  return nested.flat();
};

const marked: RulesConfig = { ...rulesWith(), markings: { enabled: true, text: "SENTINEL-MARKING", color: "#123456" } };
const sample: ExporterSample = {
  graph: {
    nodes: [
      node({ id: ec2Arn("instance/i-sample"), type: "ec2:instance", name: "sample-host" }),
      node({ id: ec2Arn("instance/i-homed"), type: "ec2:instance", name: "homed", tags: { "Fixture.Subsystem": "X" } }),
    ],
    edges: [],
  },
  rules: marked,
  warnings: [{ service: "sentinel-service", region: "us-gov-west-1", code: "access-denied", message: "denied" }],
};
const count = (text: string, part: string): number => text.split(part).length - 1;

describe("decorate-export enforcement", () => {
  test.each(sharedExporters.map((exporter) => [exporter.name, exporter] as const))(
    "%s carries the marking and the coverage note from exportStamp",
    (_name, exporter) => {
      const output = exporter.run(sample);
      expect(count(output, "SENTINEL-MARKING")).toBe(exporter.markingTopAndBottom ? 2 : 1);
      expect(output).toContain("sentinel-service: us-gov-west-1 (access denied)");
    },
  );

  test.each(sharedExporters.map((exporter) => [exporter.name, exporter] as const))(
    "%s adds nothing when markings are off and the scan was complete",
    (_name, exporter) => {
      const output = exporter.run({ ...sample, rules: rulesWith(), warnings: [] });
      expect(output).not.toContain("SENTINEL-MARKING");
      expect(output).not.toContain("Partial scan");
    },
  );

  test("every exporter in shared is registered", async () => {
    const found = new Set<string>();
    for (const file of await sourceFiles(sourceRoot)) {
      for (const match of (await readFile(file, "utf8")).matchAll(exporterName)) {
        found.add(match[1] ?? "");
      }
    }
    expect(found.size).toBeGreaterThanOrEqual(3);
    expect([...found].sort()).toEqual(sharedExporters.map((exporter) => exporter.name).sort());
  });

  test("a stamp cannot be built by hand, only by exportStamp", () => {
    // @ts-expect-error: an object literal lacks the private brand.
    const forged: ExportStamp = { marking: { text: "FORGED", color: "#000000" } };
    expect(forged.marking?.text).toBe("FORGED");
    expect(exportStamp(marked, []).marking).toEqual({ text: "SENTINEL-MARKING", color: "#123456" });
  });
});
