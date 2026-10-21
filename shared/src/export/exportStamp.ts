import { coverageNote } from "../coverage.js";
import type { RulesConfig } from "../schema/rulesConfig.js";
import type { ScanWarning } from "../schema/scan.js";

export type ExportStamp = Readonly<{
  /** Classification banner text and color from the rules file; absent when markings are disabled. */
  marking?: Readonly<{ text: string; color: string }>;
  /** The partial-scan note; absent when the scan covered everything. */
  coverageNote?: string;
}>;

/**
 * The one function every export uses for classification markings and the
 * coverage note (AGENTS.md; spec, "Caching and exports"). Milestone 5's SVG,
 * PNG, draw.io, and PowerPoint exports reuse it unchanged.
 */
export const exportStamp = (rules: RulesConfig | undefined, warnings: readonly ScanWarning[]): ExportStamp => {
  const note = coverageNote(warnings);
  return {
    ...(rules?.markings.enabled === true ? { marking: { text: rules.markings.text, color: rules.markings.color } } : {}),
    ...(note === undefined ? {} : { coverageNote: note }),
  };
};
