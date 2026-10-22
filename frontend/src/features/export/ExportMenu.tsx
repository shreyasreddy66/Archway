import { CalciteButton, CalciteLabel, CalciteOption, CalciteSelect } from "@esri/calcite-components-react";
import { useState } from "react";

import { eventValue } from "../../calciteEvents.js";
import {
  browserExportDependencies,
  buildExport,
  exportFormats,
  formatLabels,
  type ExportContext,
  type ExportDependencies,
  type ExportFormat,
} from "./exportView.js";
import { saveFile } from "./saveFile.js";

export type ExportMenuProps = Readonly<{
  context: ExportContext;
  /** Injected in tests; the browser implementations otherwise. */
  dependencies?: ExportDependencies;
  save?: (fileName: string, blob: Blob) => void;
}>;

const isFormat = (value: string): value is ExportFormat => (exportFormats as readonly string[]).includes(value);

/** Exports the current view in a chosen format and saves the file locally (spec, "Caching and exports"). */
const ExportMenu = ({ context, dependencies, save = saveFile }: ExportMenuProps) => {
  const [format, setFormat] = useState<ExportFormat>("pptx");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const run = async (): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      const { fileName, blob } = await buildExport(format, context, dependencies ?? browserExportDependencies());
      save(fileName, blob);
    } catch {
      setError("The export could not be created");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="export-menu" role="group" aria-label="Export">
      <CalciteLabel layout="inline">
        Export format
        <CalciteSelect
          label="Export format"
          value={format}
          onCalciteSelectChange={(event: Event) => {
            const chosen = eventValue(event);
            if (isFormat(chosen)) {
              setFormat(chosen);
            }
          }}
        >
          {exportFormats.map((entry) => (
            <CalciteOption key={entry} value={entry}>
              {formatLabels[entry]}
            </CalciteOption>
          ))}
        </CalciteSelect>
      </CalciteLabel>
      <CalciteButton iconStart="export" disabled={busy} onClick={() => void run()}>
        {busy ? "Exporting…" : "Export view"}
      </CalciteButton>
      {error === undefined ? null : <p role="alert">{error}</p>}
    </div>
  );
};

export default ExportMenu;
