import { CalciteButton } from "@esri/calcite-components-react";

export type ExportCsvButtonProps = Readonly<{
  label: string;
  fileName: string;
  /** Builds the stamped CSV when clicked, so it always reflects the current view. */
  getCsv: () => string;
}>;

/** Saves a CSV through a local Blob URL; nothing leaves the machine. */
export const saveCsvFile = (fileName: string, csv: string): void => {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
};

const ExportCsvButton = ({ label, fileName, getCsv }: ExportCsvButtonProps) => (
  <CalciteButton appearance="outline" iconStart="file-csv" onClick={() => saveCsvFile(fileName, getCsv())}>
    {label}
  </CalciteButton>
);

export default ExportCsvButton;
