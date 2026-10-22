import {
  CalciteAction,
  CalciteActionBar,
  CalciteLoader,
  CalciteNavigation,
  CalciteNotice,
  CalcitePanel,
  CalciteShell,
  CalciteShellPanel,
} from "@esri/calcite-components-react";
import { useEffect, useMemo, useState } from "react";

import {
  evaluateCompliance,
  exportStamp,
  subsystemIndex,
  subsystemView,
  unassigned,
  unassignedIds,
  unassignedRows,
  withContext,
  withDeclaredDependencies,
  type Scan,
} from "@aws-diagrammer/shared";

import type { ApiClient } from "./api/client.js";
import AccountForm, { type ConfirmedAccount } from "./features/account/AccountForm.js";
import ScanAge from "./features/scan/ScanAge.js";
import ScanControls from "./features/scan/ScanControls.js";
import ArchitectureCanvas from "./diagram/ArchitectureCanvas.js";
import CoverageBanner from "./features/coverage/CoverageBanner.js";
import SidePanel from "./features/details/SidePanel.js";
import UnassignedList from "./features/unassigned/UnassignedList.js";
import MarkingBanner from "./features/markings/MarkingBanner.js";
import ExportMenu from "./features/export/ExportMenu.js";
import RulesNotice from "./features/rules/RulesNotice.js";
import RulesPicker from "./features/rules/RulesPicker.js";
import { readyRules, useRules } from "./features/rules/useRules.js";
import SubsystemPicker, {
  allResources,
  unassignedValue,
  type UnassignedFilter,
} from "./features/subsystems/SubsystemPicker.js";

export type AppProps = Readonly<{
  error?: string;
  loading?: boolean;
  /** API client; omitted when rendering the bare shell. */
  client?: ApiClient;
  /** Clock for the scan-age header; injected in tests. */
  now?: () => Date;
}>;

const App = ({ error, loading = false, client, now = () => new Date() }: AppProps) => {
  const [account, setAccount] = useState<ConfirmedAccount | undefined>();
  const [scan, setScan] = useState<Scan | undefined>();
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [subsystem, setSubsystem] = useState<string>(allResources);
  const [unassignedFilter, setUnassignedFilter] = useState<UnassignedFilter>("both");
  const [centerRequest, setCenterRequest] = useState<Readonly<{ nodeId: string }> | undefined>();
  const [rulesVersion, setRulesVersion] = useState(0);
  const rules = useRules(client, account?.identity.accountId, rulesVersion);
  const ready = readyRules(rules);
  const activeRules = ready?.rules;
  // Declared dependencies are computed at view time and never cached (decision D2).
  const view = useMemo(
    () =>
      scan === undefined
        ? undefined
        : activeRules === undefined
          ? { graph: scan.graph, resolutions: undefined }
          : withDeclaredDependencies(scan.graph, activeRules),
    [scan, activeRules],
  );
  const subsystems = useMemo(
    () => (view === undefined || ready === undefined ? undefined : subsystemIndex(view.graph, ready.tagKeys)),
    [view, ready],
  );
  const homeless = useMemo(
    () => (view === undefined || ready === undefined ? undefined : unassigned(view.graph, ready.tagKeys, ready.rules)),
    [view, ready],
  );
  const selection = useMemo(() => {
    if (view === undefined || ready === undefined || subsystem === allResources) {
      return undefined;
    }
    if (subsystem === unassignedValue) {
      // Unassigned resources drawn in place, with their containers as context.
      const ids = homeless === undefined ? [] : unassignedIds(homeless, unassignedFilter);
      return withContext(view.graph, ids.map((id) => ({ id, role: "member" as const })));
    }
    return subsystemView(view.graph, ready.tagKeys, subsystem);
  }, [view, ready, subsystem, homeless, unassignedFilter]);
  const compliance = useMemo(
    () =>
      view === undefined || activeRules === undefined
        ? undefined
        : new Map(evaluateCompliance(view.graph, activeRules).map((result) => [result.nodeId, result])),
    [view, activeRules],
  );
  const roles = useMemo(
    () => (selection === undefined ? undefined : new Map(selection.entries.map((entry) => [entry.id, entry]))),
    [selection],
  );
  const unassignedList = useMemo(
    () =>
      subsystem !== unassignedValue || view === undefined || homeless === undefined
        ? undefined
        : unassignedRows(view.graph, homeless, unassignedFilter),
    [subsystem, view, homeless, unassignedFilter],
  );
  // A rules switch can remove the selected sub-system value; fall back to the whole account.
  useEffect(() => {
    if (
      subsystem !== allResources &&
      subsystem !== unassignedValue &&
      subsystems !== undefined &&
      !subsystems.values.some((entry) => entry.value === subsystem)
    ) {
      setSubsystem(allResources);
    }
  }, [subsystem, subsystems]);
  const revealHidden = (nodeId: string): void => {
    setSubsystem(allResources);
    setCenterRequest({ nodeId });
  };
  const selectedCompliance = selectedId === undefined ? undefined : compliance?.get(selectedId);
  const selected = view?.graph.nodes.find((node) => node.id === selectedId);
  const nameOf = (nodeId: string): string => view?.graph.nodes.find((node) => node.id === nodeId)?.name ?? nodeId;
  const closeDetails = (): void => {
    const nodeId = selectedId;
    setSelectedId(undefined);
    // Return focus to the node that opened the panel.
    if (nodeId !== undefined) {
      requestAnimationFrame(() => {
        [...document.querySelectorAll<HTMLElement>(".react-flow__node")].find((element) => element.dataset.id === nodeId)?.focus();
      });
    }
  };
  return (
    <div className="app-root" role="application" aria-label="AWS Architecture Diagrammer">
      <CalciteShell>
        <CalciteNavigation slot="header" aria-label="Application header">
          <header className="app-header" slot="content-start">
            <h1>AWS Architecture Diagrammer</h1>
            <p>
              {account === undefined
                ? "Read-only account architecture"
                : `Account ${account.identity.accountId}${
                    account.identity.alias === undefined ? "" : ` (${account.identity.alias})`
                  } · ${account.identity.partition}`}
            </p>
            {account === undefined ? null : <ScanAge scannedAt={scan?.scannedAt} now={now()} />}
          </header>
        </CalciteNavigation>

        <CalciteShellPanel slot="panel-start" position="start" widthScale="s">
          <CalciteActionBar aria-label="Diagram actions" layout="vertical">
            <CalciteAction icon="layers" text="Account" />
            <CalciteAction icon="refresh" text="Scan" />
            <CalciteAction icon="map" text="Fit diagram" />
          </CalciteActionBar>
        </CalciteShellPanel>

        <CalcitePanel heading="Architecture canvas">
          <main className="app-main">
            <MarkingBanner markings={activeRules?.markings} position="top" />
            {loading ? (
              <CalciteLoader label="Loading architecture" scale="l" />
            ) : null}
            {error === undefined ? null : (
              <CalciteNotice kind="danger" open aria-live="assertive">
                <span slot="title">Unable to load architecture</span>
                <span slot="message">{error}</span>
              </CalciteNotice>
            )}
            {client === undefined ? null : <RulesNotice state={rules} />}
            {client !== undefined && account !== undefined ? (
              <RulesPicker
                client={client}
                accountId={account.identity.accountId}
                activeFileName={rules.status === "ready" || rules.status === "invalid" ? rules.fileName : undefined}
                onChanged={() => setRulesVersion((version) => version + 1)}
              />
            ) : null}
            {client !== undefined && account === undefined ? (
              <AccountForm client={client} onConfirmed={setAccount} />
            ) : null}
            {client !== undefined && account !== undefined ? (
              <ScanControls client={client} account={account} onScanLoaded={(loaded) => setScan(loaded)} />
            ) : null}
            {scan === undefined ? null : <CoverageBanner warnings={scan.warnings} />}
            {subsystems === undefined ? null : (
              <SubsystemPicker
                index={subsystems}
                value={subsystem}
                onChange={setSubsystem}
                {...(homeless === undefined ? {} : { unassignedCount: homeless.orphaned.length + homeless.untagged.length })}
                unassignedFilter={unassignedFilter}
                onUnassignedFilterChange={setUnassignedFilter}
              />
            )}
            {!loading && error === undefined && scan !== undefined ? <ArchitectureCanvas
                graph={selection?.graph ?? view?.graph ?? scan.graph}
                searchGraph={view?.graph ?? scan.graph}
                onSelectNode={setSelectedId}
                onRevealHidden={revealHidden}
                {...(centerRequest === undefined ? {} : { centerRequest })}
                {...(roles === undefined ? {} : { roles })}
                {...(compliance === undefined ? {} : { compliance })}
              /> : null}
            {scan === undefined || view === undefined || activeRules === undefined ? null : (
              <ExportMenu
                context={{
                  graph: selection?.graph ?? view.graph,
                  ...(roles === undefined ? {} : { roles }),
                  rules: activeRules,
                  warnings: scan.warnings,
                  accountId: scan.identity.accountId,
                  scannedAt: scan.scannedAt,
                  viewName: subsystem === allResources ? "all" : subsystem === unassignedValue ? "unassigned" : subsystem,
                  viewTitle: subsystem === allResources ? "All resources" : subsystem === unassignedValue ? "Unassigned" : subsystem,
                  rulesFileName: ready?.fileName ?? "rules",
                }}
              />
            )}
            {unassignedList === undefined ? null : (
              <UnassignedList
                rows={unassignedList}
                onShowNode={(nodeId) => setCenterRequest({ nodeId })}
                stamp={exportStamp(activeRules, scan?.warnings ?? [])}
                fileName={`unassigned-${scan?.identity.accountId ?? "account"}.csv`}
              />
            )}
            {!loading && error === undefined && scan === undefined ? (
              <section aria-label="Diagram workspace" className="canvas-placeholder">
                <p>Choose an account and regions to begin.</p>
              </section>
            ) : null}
            <MarkingBanner markings={activeRules?.markings} position="bottom" />
          </main>
        </CalcitePanel>
        {selected === undefined ? null : (
          <CalciteShellPanel slot="panel-end" position="end" widthScale="m">
            <SidePanel
              node={selected}
              onClose={closeDetails}
              {...(view?.resolutions === undefined
                ? {}
                : {
                    connections: {
                      resolutions: view.resolutions,
                      nameOf,
                      onShowNode: (nodeId: string) => setCenterRequest({ nodeId }),
                    },
                  })}
              {...(selectedCompliance === undefined ? {} : { compliance: selectedCompliance })}
            />
          </CalciteShellPanel>
        )}
      </CalciteShell>
    </div>
  );
};

export default App;
