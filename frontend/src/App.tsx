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

export type AppProps = Readonly<{
  error?: string;
  loading?: boolean;
}>;

const App = ({ error, loading = false }: AppProps) => (
  <div className="app-root" role="application" aria-label="AWS Architecture Diagrammer">
    <CalciteShell>
      <CalciteNavigation slot="header" aria-label="Application header">
        <header className="app-header">
          <h1>AWS Architecture Diagrammer</h1>
          <p>Read-only account architecture</p>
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
          {loading ? (
            <CalciteLoader label="Loading architecture" scale="l" />
          ) : null}
          {error === undefined ? null : (
            <CalciteNotice kind="danger" open aria-live="assertive">
              <span slot="title">Unable to load architecture</span>
              <span slot="message">{error}</span>
            </CalciteNotice>
          )}
          {!loading && error === undefined ? (
            <section aria-label="Diagram workspace" className="canvas-placeholder">
              <p>Choose an account and regions to begin.</p>
            </section>
          ) : null}
        </main>
      </CalcitePanel>
    </CalciteShell>
  </div>
);

export default App;
