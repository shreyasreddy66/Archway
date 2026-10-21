import { toCsv } from "../export/csv.js";
import type { ExportStamp } from "../export/exportStamp.js";
import type { Graph } from "../schema/scan.js";
import type { Unassigned, UnassignedCategory } from "./unassigned.js";

export type UnassignedRow = Readonly<{
  id: string;
  type: string;
  name: string;
  region: string;
  /** ISO date from the collector, when the service reports one (decision E6). */
  createdAt?: string;
  category: UnassignedCategory;
}>;

export type UnassignedSortKey = "category" | "type" | "name" | "region" | "createdAt";
export type SortDirection = "ascending" | "descending";

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** Rows for the Unassigned list and its CSV, in the chosen filter. */
export const unassignedRows = (graph: Graph, result: Unassigned, filter: UnassignedCategory | "both"): UnassignedRow[] => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const categories: Array<readonly [string, UnassignedCategory]> = [
    ...(filter === "untagged" ? [] : result.orphaned.map((id) => [id, "orphaned"] as const)),
    ...(filter === "orphaned" ? [] : result.untagged.map((id) => [id, "untagged"] as const)),
  ];
  return categories.flatMap(([id, category]): UnassignedRow[] => {
    const node = byId.get(id);
    if (node === undefined) {
      return [];
    }
    const createdAt = node.attrs.createdAt;
    return [
      {
        id,
        type: node.type,
        name: node.name,
        region: node.region,
        ...(typeof createdAt === "string" ? { createdAt } : {}),
        category,
      },
    ];
  });
};

const defaultOrder: readonly UnassignedSortKey[] = ["category", "type", "name"];

/**
 * Sorts by one column (decision E10). The default order is category, type,
 * name. Unknown created dates sort last in both directions, and ties break
 * by node ID.
 */
export const sortUnassignedRows = (
  rows: readonly UnassignedRow[],
  key: UnassignedSortKey | undefined = undefined,
  direction: SortDirection = "ascending",
): UnassignedRow[] => {
  const sign = direction === "ascending" ? 1 : -1;
  const keys = key === undefined ? defaultOrder : [key];
  return [...rows].sort((left, right) => {
    for (const column of keys) {
      const a = left[column];
      const b = right[column];
      if (a === undefined || b === undefined) {
        if (a !== b) {
          return a === undefined ? 1 : -1;
        }
        continue;
      }
      const order = compareText(a, b);
      if (order !== 0) {
        return sign * order;
      }
    }
    return compareText(left.id, right.id);
  });
};

export const unassignedHeader = ["type", "id", "name", "region", "created", "category"] as const;

/** The Unassigned list as a stamped CSV, rows in the order given (the list's current sort). */
export const unassignedCsv = (rows: readonly UnassignedRow[], stamp: ExportStamp): string =>
  toCsv(
    unassignedHeader,
    rows.map((row) => [row.type, row.id, row.name, row.region, row.createdAt ?? "unknown", row.category]),
    stamp,
  );
