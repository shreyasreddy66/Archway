import type { RulesFileEntry } from "@aws-diagrammer/shared";
import { CalciteButton, CalciteLabel, CalciteOption, CalciteSelect } from "@esri/calcite-components-react";
import { useEffect, useState } from "react";

import { ApiError, type ApiClient } from "../../api/client.js";
import { eventValue } from "../../calciteEvents.js";

export type RulesPickerProps = Readonly<{
  client: Pick<ApiClient, "getRulesFiles" | "chooseRules">;
  accountId: string;
  /** The file the account currently uses, if the rules loaded. */
  activeFileName: string | undefined;
  /** Called after a choice is saved or Reload is pressed; the parent re-reads the rules. */
  onChanged: () => void;
}>;

const optionText = (file: RulesFileEntry): string =>
  file.status === "ok"
    ? `${file.fileName} (${file.tagPrefix ?? ""})`
    : `${file.fileName} (invalid: ${file.error ?? "unreadable"})`;

/** Chooses the rules file for this account and reloads it without a rescan (decisions E1, E2). */
const RulesPicker = ({ client, accountId, activeFileName, onChanged }: RulesPickerProps) => {
  const [files, setFiles] = useState<RulesFileEntry[]>([]);
  const [listVersion, setListVersion] = useState(0);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    let active = true;
    client.getRulesFiles().then(
      (listed) => {
        if (active) {
          setFiles(listed);
          setError(undefined);
        }
      },
      (failure: unknown) => {
        if (active) {
          setError(failure instanceof ApiError ? failure.message : "Unable to list rules files");
        }
      },
    );
    return () => {
      active = false;
    };
  }, [client, listVersion]);

  const choose = async (id: string): Promise<void> => {
    try {
      await client.chooseRules(accountId, id);
      setError(undefined);
      onChanged();
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Unable to save the rules choice");
    }
  };

  return (
    <div className="rules-picker">
      <CalciteLabel>
        Rules file
        <CalciteSelect
          label="Rules file"
          value={activeFileName ?? ""}
          onCalciteSelectChange={(event: Event) => void choose(eventValue(event))}
        >
          {files.map((file) => (
            <CalciteOption key={file.id} value={file.id} disabled={file.status !== "ok"}>
              {optionText(file)}
            </CalciteOption>
          ))}
        </CalciteSelect>
      </CalciteLabel>
      <CalciteButton
        appearance="outline"
        iconStart="refresh"
        onClick={() => {
          setListVersion((version) => version + 1);
          onChanged();
        }}
      >
        Reload rules
      </CalciteButton>
      {error === undefined ? null : (
        <p role="alert" className="rules-picker__error">
          {error}
        </p>
      )}
    </div>
  );
};

export default RulesPicker;
