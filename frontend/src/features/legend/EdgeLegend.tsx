import type { EdgeKind, Graph } from "@aws-diagrammer/shared";
import { CalciteCheckbox, CalciteLabel } from "@esri/calcite-components-react";

const kindLabels: Readonly<Record<EdgeKind, string>> = {
  route: "Routes",
  endpoint: "Endpoint routes",
  "subnet-attachment": "Subnet attachments",
  "tgw-attachment": "Transit gateway attachments",
  peering: "VPC peering",
  "lb-target": "Load balancer targets",
  "connects-to": "Declared dependencies (ConnectsTo)",
};

const kindOrder = Object.keys(kindLabels) as EdgeKind[];

/** Edge kinds present in a graph, in legend order. */
export const presentEdgeKinds = (graph: Graph): EdgeKind[] => {
  const present = new Set(graph.edges.map((edge) => edge.kind));
  return kindOrder.filter((kind) => present.has(kind));
};

export type EdgeLegendProps = Readonly<{
  kinds: readonly EdgeKind[];
  hidden: ReadonlySet<EdgeKind>;
  onToggle: (kind: EdgeKind, visible: boolean) => void;
}>;

/** One labelled switch per edge kind drawn in the current view (decision C18). */
const EdgeLegend = ({ kinds, hidden, onToggle }: EdgeLegendProps) =>
  kinds.length === 0 ? null : (
    <fieldset className="edge-legend" aria-label="Edge kinds">
      <legend>Show edges</legend>
      {kinds.map((kind) => (
        <CalciteLabel key={kind} layout="inline">
          <CalciteCheckbox
            label={kindLabels[kind]}
            checked={!hidden.has(kind)}
            onCalciteCheckboxChange={(event: Event) => {
              const target = event.target;
              onToggle(kind, target !== null && "checked" in target && target.checked === true);
            }}
          />
          <span className={`edge-legend__swatch edge-legend__swatch--${kind}`} aria-hidden="true" />
          {kindLabels[kind]}
        </CalciteLabel>
      ))}
    </fieldset>
  );

export default EdgeLegend;
