import type { ExportStamp } from "./exportStamp.js";

/** Leading characters a spreadsheet may treat as a formula (decision E7). */
const formulaStart = /^[=+\-@\t\r]/u;

/** One RFC 4180 cell: formula-like values get a leading `'`; quotes, commas, and line breaks are quoted. */
export const csvCell = (value: string): string => {
  const safe = formulaStart.test(value) ? `'${value}` : value;
  return /[",\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

const csvLine = (cells: readonly string[]): string => cells.map(csvCell).join(",");

/**
 * A CSV document with the export stamp (decision E7): the marking as the
 * first and last line, the coverage note as the second line when the scan
 * was partial, then the header and rows. CRLF line ends, no BOM.
 */
export const toCsv = (header: readonly string[], rows: ReadonlyArray<readonly string[]>, stamp: ExportStamp): string => {
  const lines = [
    ...(stamp.marking === undefined ? [] : [csvLine([stamp.marking.text])]),
    ...(stamp.coverageNote === undefined ? [] : [csvLine([stamp.coverageNote])]),
    csvLine(header),
    ...rows.map(csvLine),
    ...(stamp.marking === undefined ? [] : [csvLine([stamp.marking.text])]),
  ];
  return `${lines.join("\r\n")}\r\n`;
};
