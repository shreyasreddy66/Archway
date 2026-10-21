import type { Scan, ScanWarning } from "@aws-diagrammer/shared";
import {
  CalciteBlock,
  CalciteButton,
  CalciteCheckbox,
  CalciteLabel,
  CalciteNotice,
} from "@esri/calcite-components-react";
import { useEffect, useState } from "react";

import { ApiError, type ApiClient, type ScanJob } from "../../api/client.js";
import type { ConfirmedAccount } from "../account/AccountForm.js";
import { loadRegionPreference, saveRegionPreference, type PreferenceStorage } from "./regionPreferences.js";

export type ScanApi = Pick<ApiClient, "getRegions" | "startScan" | "getScanJob" | "getLatestScan">;

export type ScanControlsProps = Readonly<{
  client: ScanApi;
  /** Scanning is disabled until identity is confirmed. */
  account: ConfirmedAccount | undefined;
  onScanLoaded: (scan: Scan | undefined, warnings: readonly ScanWarning[]) => void;
  storage?: PreferenceStorage | undefined;
  /** Waits between status polls; injected for deterministic tests. */
  wait?: (milliseconds: number) => Promise<void>;
  pollIntervalMs?: number;
}>;

const defaultWait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

const isFinished = (job: ScanJob): boolean => job.status === "completed" || job.status === "failed";

/** One-line description of the selection for the collapsed region picker. */
export const regionSummary = (selected: readonly string[]): string =>
  selected.length === 0
    ? "No regions selected"
    : selected.length <= 3
      ? selected.join(", ")
      : `${selected.length} regions: ${selected.slice(0, 2).join(", ")}, …`;

const errorText = (error: unknown): string =>
  error instanceof ApiError ? error.message : "Something went wrong";

const ScanControls = ({
  client,
  account,
  onScanLoaded,
  storage,
  wait = defaultWait,
  pollIntervalMs = 1000,
}: ScanControlsProps) => {
  const [available, setAvailable] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  // Undefined until the user toggles: collapsed when a selection exists.
  const [regionsExpanded, setRegionsExpanded] = useState<boolean | undefined>();
  const [job, setJob] = useState<ScanJob | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [warnings, setWarnings] = useState<readonly ScanWarning[]>([]);
  const accountId = account?.identity.accountId;
  const partition = account?.identity.partition;
  const homeRegion = account?.selection.region;

  useEffect(() => {
    if (accountId === undefined || partition === undefined) {
      return;
    }
    let active = true;
    client
      .getRegions(partition)
      .then((regions) => {
        if (!active) {
          return;
        }
        const preferred = (loadRegionPreference(accountId, storage) ?? []).filter((region) => regions.includes(region));
        const initial =
          preferred.length > 0
            ? preferred
            : homeRegion !== undefined && regions.includes(homeRegion)
              ? [homeRegion]
              : [];
        setAvailable(regions);
        setSelected(initial);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(errorText(cause));
        }
      });
    return () => {
      active = false;
    };
  }, [client, accountId, partition, homeRegion, storage]);

  const loadLatest = async (regions: readonly string[]): Promise<void> => {
    if (accountId === undefined || regions.length === 0) {
      return;
    }
    const latest = await client.getLatestScan(accountId, regions);
    setWarnings((current) => [...current, ...latest.warnings]);
    onScanLoaded(latest.scan, [...(latest.scan?.warnings ?? []), ...latest.warnings]);
  };

  // Reload the cached scan whenever the account or region set changes.
  const selectedKey = selected.join(",");
  useEffect(() => {
    setWarnings([]);
    loadLatest(selectedKey === "" ? [] : selectedKey.split(",")).catch((cause: unknown) =>
      setError(errorText(cause)),
    );
  }, [accountId, selectedKey]);

  const toggle = (region: string, checked: boolean): void => {
    const next = checked
      ? [...new Set([...selected, region])].sort()
      : selected.filter((entry) => entry !== region);
    setSelected(next);
    if (accountId !== undefined) {
      saveRegionPreference(accountId, next, storage);
    }
  };

  const scan = async (): Promise<void> => {
    if (account === undefined) {
      return;
    }
    setError(undefined);
    try {
      const { jobId } = await client.startScan({
        accountId: account.identity.accountId,
        regions: selected,
        profile: account.selection.profile,
        roleArn: account.selection.roleArn,
        externalId: account.selection.externalId,
      });
      let current = await client.getScanJob(jobId);
      setJob(current);
      while (!isFinished(current)) {
        await wait(pollIntervalMs);
        current = await client.getScanJob(jobId);
        setJob(current);
      }
      setWarnings(current.warnings);
      if (current.status === "completed") {
        await loadLatest(selected);
      } else {
        setError(current.error ?? "The scan failed");
      }
    } catch (cause: unknown) {
      setError(errorText(cause));
    }
  };

  const scanning = job !== undefined && !isFinished(job);
  const scanDisabled = account === undefined || selected.length === 0 || scanning;

  return (
    <section className="scan-controls" aria-label="Scan">
      <CalciteBlock
        heading="Regions"
        description={regionSummary(selected)}
        collapsible
        expanded={regionsExpanded ?? selected.length === 0}
        onCalciteBlockExpand={() => setRegionsExpanded(true)}
        onCalciteBlockCollapse={() => setRegionsExpanded(false)}
      >
        <fieldset disabled={account === undefined} aria-label="Regions">
          {available.map((region) => (
            <CalciteLabel key={region} layout="inline">
              <CalciteCheckbox
                label={region}
                checked={selected.includes(region)}
                onCalciteCheckboxChange={(event: Event) => {
                  const target = event.target;
                  toggle(region, target !== null && "checked" in target && target.checked === true);
                }}
              />
              {region}
            </CalciteLabel>
          ))}
        </fieldset>
      </CalciteBlock>

      <CalciteButton disabled={scanDisabled} onClick={() => void scan()}>
        {scanning ? "Scanning…" : "Scan"}
      </CalciteButton>

      {job === undefined ? null : (
        <ul aria-label="Region progress" className="scan-progress">
          {job.regionProgress.map((entry) => (
            <li key={entry.region}>
              {entry.region}: {entry.status}
            </li>
          ))}
        </ul>
      )}

      {warnings.length === 0 ? null : (
        <CalciteNotice kind="warning" open>
          <span slot="title">Coverage warnings</span>
          <ul slot="message" aria-label="Scan warnings">
            {warnings.map((warning, index) => (
              <li key={`${warning.code}-${warning.region ?? ""}-${index}`}>
                {warning.region === undefined ? "" : `${warning.region}: `}
                {warning.message}
              </li>
            ))}
          </ul>
        </CalciteNotice>
      )}

      {error === undefined ? null : (
        <CalciteNotice kind="danger" open role="alert">
          <span slot="title">Scan problem</span>
          <span slot="message">{error}</span>
        </CalciteNotice>
      )}
    </section>
  );
};

export default ScanControls;
