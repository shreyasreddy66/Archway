import { groupNodeTypes, type Graph } from "@aws-diagrammer/shared";
import { CalciteButton, CalciteLoader, CalciteNotice } from "@esri/calcite-components-react";
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeTypes,
} from "@xyflow/react";
import { useEffect, useMemo, useState } from "react";

import { toFlowEdges, toFlowNodes } from "./flowModel.js";
import { collapseGroups, memberCountOf } from "./groups.js";
import { layoutNetworkGraph, type ElkLayout, type LayoutNode } from "./layout.js";
import ContainerNode from "./nodes/ContainerNode.js";
import GroupNode from "./nodes/GroupNode.js";
import ResourceNode from "./nodes/ResourceNode.js";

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

const CanvasBody = ({ graph, layout, onFitView, onSelectNode }: ArchitectureCanvasProps) => {
  const [geometry, setGeometry] = useState<LayoutNode[] | undefined>();
  const [failed, setFailed] = useState(false);
  // Groups start collapsed (decision C8); this holds the ones the user expanded.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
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

  useEffect(() => {
    let active = true;
    setGeometry(undefined);
    setFailed(false);
    layoutNetworkGraph(visible, layout)
      .then((result) => {
        if (active) {
          setGeometry(result);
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
        : toFlowNodes(visible, geometry, {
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
          }),
    [visible, geometry, expanded, memberCounts],
  );
  const edges = useMemo(() => toFlowEdges(visible), [visible]);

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
          nodes={nodes}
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
