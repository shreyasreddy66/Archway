import { CalciteButton } from "@esri/calcite-components-react";

import { saveFile } from "./saveFile.js";

export type ExportCsvButtonProps = Readonly<{
  label: string;
  fileName: string;
  /** Builds the stamped CSV when clicked, so it always reflects the current view. */
  getCsv: () => string;
}>;

/** Saves already-stamped CSV text as a local file. */
export const saveCsvFile = (fileName: string, csv: string): void =>
  saveFile(fileName, new Blob([csv], { type: "text/csv;charset=utf-8" }));

const ExportCsvButton = ({ label, fileName, getCsv }: ExportCsvButtonProps) => (
  <CalciteButton appearance="outline" iconStart="file-csv" onClick={() => saveCsvFile(fileName, getCsv())}>
    {label}
  </CalciteButton>
);

export default ExportCsvButton;
