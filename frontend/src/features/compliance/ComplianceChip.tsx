import { CalciteChip } from "@esri/calcite-components-react";

export type ComplianceChipProps = Readonly<{
  /** Non-compliant resources in the drawn view (decision E4). */
  nonCompliant: number;
  /** Resources in the view whose tags could not be read. */
  unknown: number;
  /** Turns on the tag overlay; the chip is display-only without it. */
  onActivate?: () => void;
}>;

const summaryText = (nonCompliant: number, unknown: number): string =>
  `${nonCompliant} non-compliant${unknown === 0 ? "" : `, ${unknown} unknown`}`;

/** Summary count of tag-compliance results for the current view. */
const ComplianceChip = ({ nonCompliant, unknown, onActivate }: ComplianceChipProps) => {
  const text = summaryText(nonCompliant, unknown);
  const chip = (
    <CalciteChip kind={nonCompliant === 0 ? "neutral" : "inverse"} icon="tag" scale="s" label={text}>
      {text}
    </CalciteChip>
  );
  return onActivate === undefined ? (
    <span className="compliance-chip" role="status">
      {chip}
    </span>
  ) : (
    <button type="button" className="compliance-chip compliance-chip--button" aria-label={`${text}: show the tag overlay`} onClick={onActivate}>
      {chip}
    </button>
  );
};

export default ComplianceChip;
