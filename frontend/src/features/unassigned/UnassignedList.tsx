import {
  sortUnassignedRows,
  unassignedCsv,
  type ExportStamp,
  type SortDirection,
  type UnassignedRow,
  type UnassignedSortKey,
} from "@aws-diagrammer/shared";
import { useMemo, useState } from "react";

import { typeLabelFor } from "../../diagram/flowModel.js";
import ExportCsvButton from "../export/ExportCsvButton.js";

export type UnassignedListProps = Readonly<{
  rows: readonly UnassignedRow[];
  /** Centers and selects a resource on the canvas. */
  onShowNode: (nodeId: string) => void;
  /** Markings and coverage note for the CSV export (shared export stamp). */
  stamp: ExportStamp;
  fileName: string;
}>;

const columns: ReadonlyArray<readonly [UnassignedSortKey, string]> = [
  ["type", "Type"],
  ["name", "Name"],
  ["region", "Region"],
  ["createdAt", "Created"],
  ["category", "Category"],
];

const categoryText = (row: UnassignedRow): string => (row.category === "orphaned" ? "Orphaned" : "Untagged");

/** Sortable list of Unassigned resources (spec, "Resources without a home"); headers are sort buttons. */
const UnassignedList = ({ rows, onShowNode, stamp, fileName }: UnassignedListProps) => {
  const [sort, setSort] = useState<Readonly<{ key: UnassignedSortKey; direction: SortDirection }> | undefined>();
  const sorted = useMemo(() => sortUnassignedRows(rows, sort?.key, sort?.direction), [rows, sort]);
  const toggle = (key: UnassignedSortKey): void =>
    setSort((current) =>
      current?.key === key
        ? { key, direction: current.direction === "ascending" ? "descending" : "ascending" }
        : { key, direction: "ascending" },
    );

  return (
    <section className="unassigned-list" aria-label="Unassigned resources">
      <ExportCsvButton label="Export Unassigned CSV" fileName={fileName} getCsv={() => unassignedCsv(sorted, stamp)} />
      <table className="details-table">
        <caption>{`Unassigned resources (${rows.length})`}</caption>
        <thead>
          <tr>
            {columns.map(([key, label]) => (
              <th key={key} scope="col" aria-sort={sort?.key === key ? sort.direction : "none"}>
                <button type="button" className="unassigned-list__sort" onClick={() => toggle(key)}>
                  {label}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.id}>
              <td>{typeLabelFor(row.type)}</td>
              <td>
                <button type="button" className="unassigned-list__link" onClick={() => onShowNode(row.id)}>
                  {row.name}
                </button>
              </td>
              <td>{row.region}</td>
              <td>{row.createdAt === undefined ? "unknown" : row.createdAt.slice(0, 10)}</td>
              <td>{categoryText(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
};

export default UnassignedList;
