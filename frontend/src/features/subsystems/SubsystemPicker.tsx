import type { SubsystemIndex } from "@aws-diagrammer/shared";
import { CalciteLabel, CalciteOption, CalciteSelect } from "@esri/calcite-components-react";

import { eventValue } from "../../calciteEvents.js";

/** The picker's value for the whole account. */
export const allResources = "";

export type SubsystemPickerProps = Readonly<{
  index: SubsystemIndex;
  /** The selected sub-system value, or `allResources`. */
  value: string;
  onChange: (value: string) => void;
}>;

/** Chooses a sub-system view; values carry their resource counts (decision D6: no Unassigned yet). */
const SubsystemPicker = ({ index, value, onChange }: SubsystemPickerProps) => (
  <div className="subsystem-picker">
    <CalciteLabel>
      Sub-system
      <CalciteSelect
        label="Sub-system"
        value={value}
        onCalciteSelectChange={(event: Event) => onChange(eventValue(event))}
      >
        <CalciteOption value={allResources}>All resources</CalciteOption>
        {index.values.map((entry) => (
          <CalciteOption key={entry.value} value={entry.value}>
            {`${entry.value} (${entry.count})`}
          </CalciteOption>
        ))}
      </CalciteSelect>
    </CalciteLabel>
    {index.unreadable === 0 ? null : (
      <p className="subsystem-picker__note">
        {`${index.unreadable} resource${index.unreadable === 1 ? " has" : "s have"} unreadable tags and cannot be placed in a sub-system.`}
      </p>
    )}
  </div>
);

export default SubsystemPicker;
