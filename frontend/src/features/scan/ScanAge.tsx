export const agedAfterHours = 24;

export type ScanAgeState = Readonly<
  { kind: "missing" } | { kind: "fresh" | "aged"; text: string; scannedAt: string }
>;

const plural = (value: number, unit: string): string => `${value} ${unit}${value === 1 ? "" : "s"}`;

/** Pure age description; `now` is injected so rendering is deterministic. */
export const describeScanAge = (scannedAt: string | undefined, now: Date): ScanAgeState => {
  if (scannedAt === undefined) {
    return { kind: "missing" };
  }
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(scannedAt).getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const text =
    minutes < 1
      ? "Scanned just now"
      : minutes < 60
        ? `Scanned ${plural(minutes, "minute")} ago`
        : hours < 24
          ? `Scanned ${plural(hours, "hour")} ago`
          : `Scanned ${plural(days, "day")} ago`;
  return { kind: hours >= agedAfterHours ? "aged" : "fresh", text, scannedAt };
};

export type ScanAgeProps = Readonly<{ scannedAt?: string | undefined; now: Date }>;

const ScanAge = ({ scannedAt, now }: ScanAgeProps) => {
  const state = describeScanAge(scannedAt, now);
  if (state.kind === "missing") {
    return (
      <p className="scan-age scan-age--missing" aria-live="polite">
        No cached scan
      </p>
    );
  }
  return (
    <p className={`scan-age scan-age--${state.kind}`} aria-live="polite">
      <time dateTime={state.scannedAt}>{state.text}</time>
      {state.kind === "aged" ? " · consider rescanning" : null}
    </p>
  );
};

export default ScanAge;
