import { coverageNote } from "../coverage.js";
import type { RulesConfig } from "../schema/rulesConfig.js";
import type { ScanWarning } from "../schema/scan.js";

/** Type-only brand: no value of this symbol exists, so only this module can mint stamps. */
declare const decorated: unique symbol;

/**
 * Classification markings and the coverage note for one export. Branded so
 * that the only way to obtain one is `exportStamp`: an exporter that takes an
 * `ExportStamp` cannot be fed a hand-built object (decision F10).
 */
export type ExportStamp = Readonly<{
  /** Classification banner text and color from the rules file; absent when markings are disabled. */
  marking?: Readonly<{ text: string; color: string }>;
  /** The partial-scan note; absent when the scan covered everything. */
  coverageNote?: string;
}> & { readonly [decorated]: true };

/**
 * The decorate-export function: the one function every export uses for
 * classification markings and the coverage note (AGENTS.md; spec, "Caching
 * and exports"). The CSV, SVG, PNG, draw.io, and PowerPoint exporters all
 * take its result.
 */
export const exportStamp = (rules: RulesConfig | undefined, warnings: readonly ScanWarning[]): ExportStamp => {
  const note = coverageNote(warnings);
  const stamp = {
    ...(rules?.markings.enabled === true ? { marking: { text: rules.markings.text, color: rules.markings.color } } : {}),
    ...(note === undefined ? {} : { coverageNote: note }),
  };
  // The brand exists only in the type system; this is the single place it is applied.
  return stamp as ExportStamp;
};
