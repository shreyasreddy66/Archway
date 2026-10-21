import { groupNodeTypes, type ComplianceResult, type EdgeKind, type Graph, type ViewEntry } from "@aws-diagrammer/shared";
import { CalciteButton, CalciteCheckbox, CalciteLabel, CalciteLoader, CalciteNotice } from "@esri/calcite-components-react";
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeTypes,
} from "@xyflow/react";
import { useEffect, useMemo, useRef, useState } from "react";

import ComplianceChip from "../features/compliance/ComplianceChip.js";
import EdgeLegend, { presentEdgeKinds } from "../features/legend/EdgeLegend.js";
import SearchBox from "../features/search/SearchBox.js";
import { toFlowEdges, toFlowNodes } from "./flowModel.js";
import { collapseGroups, memberCountOf } from "./groups.js";
import { layoutNetworkGraph, type ElkLayout, type LayoutNode } from "./layout.js";
import ContainerNode from "./nodes/ContainerNode.js";
import GroupNode from "./nodes/GroupNode.js";
import ResourceNode from "./nodes/ResourceNode.js";
import ZoomMinimap from "./ZoomMinimap.js";

// "group" is a built-in React Flow type with its own styling, so groups use "resourceGroup".
const nodeTypes: NodeTypes = { container: ContainerNode, resource: ResourceNode, resourceGroup: GroupNode };

export type ArchitectureCanvasProps = Readonly<{
  graph: Graph;
  /** ELK runner; injected in tests. */
  layout?: ElkLayout;
  /** Called after a fit-to-screen request completes. */
  onFitView?: () => void;
  /** Called when a node is selected by click or by Enter on a focused node. */
  onSelectNode?: (nodeId: string) => void;
  /** Called after the canvas centers on a searched node. */
  onCentered?: (nodeId: string) => void;
  /** A request (new object each time) to center on and select a node, e.g. from the side panel. */
  centerRequest?: Readonly<{ nodeId: string }>;
  /** Sub-system view roles for the drawn nodes; omitted for "All resources". */
  roles?: ReadonlyMap<string, ViewEntry>;
  /** The whole account, so search also finds resources the current view hides. */
  searchGraph?: Graph;
  /** Called when search picks a resource the current view hides. */
  onRevealHidden?: (nodeId: string) => void;
  /** Tag compliance by node ID; the summary chip counts the drawn view (decision E4). */
  compliance?: ReadonlyMap<string, ComplianceResult>;
}>;

const FitButton = ({ onFitView }: Readonly<{ onFitView: (() => void) | undefined }>) => {
  const { fitView } = useReactFlow();
  const fit = async (): Promise<void> => {
    await fitView({ padding: 0.1 });
    onFitView?.();
  };
  return (
    <CalciteButton appearance="outline" iconStart="zoom-to-object" onClick={() => void fit()}>
      Fit to screen
    </CalciteButton>
  );
};

/** Fits the viewport each time `token` changes (a new graph finished laying out). */
const FitOnChange = ({ token }: Readonly<{ token: number }>) => {
  const { fitView } = useReactFlow();
  useEffect(() => {
    if (token > 0) {
      void fitView({ padding: 0.1 });
    }
  }, [token, fitView]);
  return null;
};

/** Centers the viewport on the highlighted node once it is laid out. */
const CenterOn = ({
  nodeId,
  ready,
  onCentered,
}: Readonly<{ nodeId: string | undefined; ready: boolean; onCentered: ((nodeId: string) => void) | undefined }>) => {
  const { getInternalNode, setCenter } = useReactFlow();
  useEffect(() => {
    if (nodeId === undefined || !ready) {
      return;
    }
    const internal = getInternalNode(nodeId);
    if (internal === undefined) {
      return;
    }
    const { x, y } = internal.internals.positionAbsolute;
    void setCenter(x + (internal.width ?? 0) / 2, y + (internal.height ?? 0) / 2, { zoom: 1.2 }).then(() =>
      onCentered?.(nodeId),
    );
  }, [nodeId, ready, getInternalNode, setCenter, onCentered]);
  return null;
};

const CanvasBody = ({
  graph,
  layout,
  onFitView,
  onSelectNode,
  onCentered,
  centerRequest,
  roles,
  searchGraph,
  onRevealHidden,
  compliance,
}: ArchitectureCanvasProps) => {
  const [geometry, setGeometry] = useState<LayoutNode[] | undefined>();
  const [failed, setFailed] = useState(false);
  // Groups start collapsed (decision C8); this holds the ones the user expanded.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [highlighted, setHighlighted] = useState<string | undefined>();
  // Hidden edge kinds persist across views for the session; layout ignores them.
  const [hiddenKinds, setHiddenKinds] = useState<ReadonlySet<EdgeKind>>(new Set());
  // The tag overlay outlines non-compliant resources on any view (Task 2.3).
  const [overlay, setOverlay] = useState(false);
  const showResult = (nodeId: string): void => {
    // A match hidden inside a collapsed group expands that group first.
    const groupId = graph.nodes.find((node) => node.id === nodeId)?.groupId;
    if (groupId !== undefined && !expanded.has(groupId)) {
      setExpanded((current) => new Set([...current, groupId]));
    }
    setHighlighted(nodeId);
    onSelectNode?.(nodeId);
  };
  const visible = useMemo(() => collapseGroups(graph, expanded), [graph, expanded]);
  const memberCounts = useMemo(
    () =>
      new Map(
        graph.nodes
          .filter((node) => groupNodeTypes.includes(node.type))
          .map((node) => [node.id, memberCountOf(graph, node.id)]),
      ),
    [graph],
  );

  // A new graph (another sub-system view, a rescan) resets groups and fits the
  // viewport once laid out, but keeps the canvas mounted: the old geometry
  // stays until the new layout lands, so React Flow is never torn down.
  const mounted = useRef(false);
  const fitPending = useRef(false);
  const [fitToken, setFitToken] = useState(0);
  useEffect(() => {
    setExpanded(new Set());
    setHighlighted(undefined);
    fitPending.current = mounted.current;
    mounted.current = true;
  }, [graph]);

  useEffect(() => {
    if (centerRequest !== undefined) {
      showResult(centerRequest.nodeId);
    }
    // Only a new request object re-centers; showResult changes on every render.
  }, [centerRequest]);

  useEffect(() => {
    let active = true;
    setFailed(false);
    layoutNetworkGraph(visible, layout)
      .then((result) => {
        if (active) {
          setGeometry(result);
          if (fitPending.current) {
            fitPending.current = false;
            setFitToken((token) => token + 1);
          }
        }
      })
      .catch(() => {
        if (active) {
          setFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [visible, layout]);

  const nodes = useMemo(
    () =>
      geometry === undefined
        ? []
        : toFlowNodes(
            visible,
            geometry,
            {
            expanded,
            memberCounts,
            onToggle: (groupId) =>
              setExpanded((current) => {
                const next = new Set(current);
                if (!next.delete(groupId)) {
                  next.add(groupId);
                }
                return next;
              }),
            },
            roles,
          ),
    [visible, geometry, expanded, memberCounts, roles],
  );
  const edges = useMemo(
    () => toFlowEdges({ ...visible, edges: visible.edges.filter((edge) => !hiddenKinds.has(edge.kind)) }),
    [visible, hiddenKinds],
  );
  const kinds = useMemo(() => presentEdgeKinds(visible), [visible]);
  const complianceCounts = useMemo(() => {
    if (compliance === undefined) {
      return undefined;
    }
    const states = graph.nodes.map((node) => compliance.get(node.id)?.state);
    return {
      nonCompliant: states.filter((state) => state === "non-compliant").length,
      unknown: states.filter((state) => state === "unknown").length,
    };
  }, [graph, compliance]);
  const displayedNodes = useMemo(
    () =>
      nodes.map((node) => {
        const flagged = overlay && compliance?.get(node.id)?.state === "non-compliant";
        const isHighlighted = node.id === highlighted;
        if (!flagged && !isHighlighted) {
          return node;
        }
        // Role, overlay, and highlight classes combine; none replaces another.
        const className = [node.className, flagged ? "diagram-node--non-compliant" : "", isHighlighted ? "diagram-node--highlight" : ""]
          .filter(Boolean)
          .join(" ");
        return {
          ...node,
          className,
          ...(flagged ? { ariaLabel: `${node.ariaLabel ?? node.id}, non-compliant` } : {}),
          ...(isHighlighted ? { selected: true } : {}),
        };
      }),
    [nodes, highlighted, overlay, compliance],
  );

  if (failed) {
    return (
      <CalciteNotice kind="danger" open role="alert">
        <span slot="message">Unable to lay out the diagram.</span>
      </CalciteNotice>
    );
  }
  if (geometry === undefined) {
    return <CalciteLoader label="Laying out diagram" scale="l" />;
  }
  return (
    <>
      <div className="canvas-toolbar">
        <FitButton onFitView={onFitView} />
        <SearchBox
          graph={searchGraph ?? graph}
          onSelect={(nodeId) =>
            graph.nodes.some((node) => node.id === nodeId) ? showResult(nodeId) : onRevealHidden?.(nodeId)
          }
        />
        {complianceCounts === undefined ? null : (
          <>
            <ComplianceChip
              nonCompliant={complianceCounts.nonCompliant}
              unknown={complianceCounts.unknown}
              onActivate={() => setOverlay(true)}
            />
            <CalciteLabel layout="inline">
              <CalciteCheckbox
                label="Tag overlay"
                checked={overlay}
                onCalciteCheckboxChange={(event: Event) => {
                  const target = event.target;
                  setOverlay(target !== null && "checked" in target && target.checked === true);
                }}
              />
              Tag overlay
            </CalciteLabel>
          </>
        )}
        <EdgeLegend
          kinds={kinds}
          hidden={hiddenKinds}
          onToggle={(kind, show) =>
            setHiddenKinds((current) => {
              const next = new Set(current);
              if (show) {
                next.delete(kind);
              } else {
                next.add(kind);
              }
              return next;
            })
          }
        />
      </div>
      <div
        className="canvas-flow"
        onKeyDown={(event) => {
          const target = event.target;
          if (event.key !== "Enter" || !(target instanceof HTMLElement)) {
            return;
          }
          const nodeId = target.closest<HTMLElement>(".react-flow__node")?.dataset.id;
          if (nodeId !== undefined && target.classList.contains("react-flow__node")) {
            onSelectNode?.(nodeId);
          }
        }}
      >
        <ReactFlow
          onNodeClick={(_event, node) => onSelectNode?.(node.id)}
          nodes={displayedNodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          minZoom={0.1}
          maxZoom={2}
          nodesDraggable={false}
          nodesConnectable={false}
          panOnDrag
          zoomOnScroll
          proOptions={{ hideAttribution: true }}
          ariaLabelConfig={{ "node.a11yDescription.default": "Press Tab to move between resources." }}
        >
          <Controls showInteractive={false} aria-label="Zoom controls" />
          <Background gap={24} />
          <ZoomMinimap minZoom={0.1} maxZoom={2} />
          <FitOnChange token={fitToken} />
          <CenterOn
            nodeId={highlighted}
            ready={nodes.some((node) => node.id === highlighted)}
            onCentered={onCentered}
          />
        </ReactFlow>
      </div>
    </>
  );
};

/** Nested Region > VPC > AZ > subnet canvas rendered from a cached graph. */
const ArchitectureCanvas = (props: ArchitectureCanvasProps) => (
  <section className="architecture-canvas" aria-label="Architecture diagram">
    <ReactFlowProvider>
      <CanvasBody {...props} />
    </ReactFlowProvider>
  </section>
);

export default ArchitectureCanvas;
