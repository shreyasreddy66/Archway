import type { RulesConfig } from "../schema/rulesConfig.js";
import type { Graph, ScanWarning } from "../schema/scan.js";
import { sortUnassignedRows, unassignedCsv, unassignedRows } from "../subsystems/unassignedRows.js";
import { unassigned } from "../subsystems/unassigned.js";
import { deriveTagKeys } from "../schema/rulesConfig.js";
import { toCsv } from "./csv.js";
import { exportStamp } from "./exportStamp.js";
import { inventoryCsv } from "./inventory.js";

/** What every registered exporter is run against in the decoration tests. */
export type ExporterSample = Readonly<{
  graph: Graph;
  rules: RulesConfig;
  warnings: readonly ScanWarning[];
}>;

export type RegisteredExporter = Readonly<{
  /** The exported function's name, checked by the registry guard test. */
  name: string;
  format: "csv" | "svg" | "drawio";
  /** Whether the format places the marking at both the top and the bottom. */
  markingTopAndBottom: boolean;
  /** Runs the exporter on a sample, decorating through `exportStamp` as production code does. */
  run: (sample: ExporterSample) => string;
}>;

/**
 * Every exporter in `shared`. A test runs each one with sentinel markings and
 * a coverage gap and fails unless both appear; a guard test fails if an
 * exporter exists that is not listed here (decision F10).
 */
export const sharedExporters: readonly RegisteredExporter[] = [
  {
    name: "toCsv",
    format: "csv",
    markingTopAndBottom: true,
    run: ({ rules, warnings }) => toCsv(["type"], [["sample"]], exportStamp(rules, warnings)),
  },
  {
    name: "inventoryCsv",
    format: "csv",
    markingTopAndBottom: true,
    run: ({ graph, rules, warnings }) => inventoryCsv(graph, rules, warnings),
  },
  {
    name: "unassignedCsv",
    format: "csv",
    markingTopAndBottom: true,
    run: ({ graph, rules, warnings }) =>
      unassignedCsv(
        sortUnassignedRows(unassignedRows(graph, unassigned(graph, deriveTagKeys(rules), rules), "both")),
        exportStamp(rules, warnings),
      ),
  },
];
