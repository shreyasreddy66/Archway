import type { ScanWarning } from "./schema/scan.js";

/** Warning codes that mean part of the account was not scanned (decision C14). */
export const coverageCodes: readonly string[] = ["access-denied", "throttled", "region-failed", "invalid-response"];

const reasonText: Readonly<Record<string, string>> = {
  "access-denied": "access denied",
  throttled: "throttled",
  "region-failed": "failed",
  "invalid-response": "unexpected response",
};

export type CoverageRegion = Readonly<{ region: string; reasons: readonly string[] }>;
export type CoverageGap = Readonly<{ service: string; regions: readonly CoverageRegion[] }>;

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** Coverage gaps grouped by service, then region, with deduplicated reasons. */
export const coverageGaps = (warnings: readonly ScanWarning[]): CoverageGap[] => {
  const byService = new Map<string, Map<string, Set<string>>>();
  for (const warning of warnings) {
    if (!coverageCodes.includes(warning.code)) {
      continue;
    }
    const regions = byService.get(warning.service) ?? new Map<string, Set<string>>();
    const region = warning.region ?? "all regions";
    regions.set(region, new Set([...(regions.get(region) ?? []), reasonText[warning.code] ?? warning.code]));
    byService.set(warning.service, regions);
  }
  return [...byService.entries()]
    .sort(([left], [right]) => compareText(left, right))
    .map(([service, regions]) => ({
      service,
      regions: [...regions.entries()]
        .sort(([left], [right]) => compareText(left, right))
        .map(([region, reasons]) => ({ region, reasons: [...reasons].sort(compareText) })),
    }));
};

/** One line per service, e.g. `rds: us-gov-west-1 (access denied)`. */
export const coverageLines = (warnings: readonly ScanWarning[]): string[] =>
  coverageGaps(warnings).map(
    (gap) =>
      `${gap.service}: ${gap.regions.map((entry) => `${entry.region} (${entry.reasons.join(", ")})`).join("; ")}`,
  );

/**
 * The coverage note stamped on the canvas and, from Milestone 5, every export.
 * Undefined when the scan has no coverage gaps.
 */
export const coverageNote = (warnings: readonly ScanWarning[]): string | undefined => {
  const lines = coverageLines(warnings);
  return lines.length === 0 ? undefined : `Partial scan. Not scanned: ${lines.join(" | ")}`;
};
