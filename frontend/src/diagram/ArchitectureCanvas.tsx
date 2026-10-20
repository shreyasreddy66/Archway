import type { Graph } from "@aws-diagrammer/shared";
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
import { layoutNetworkGraph, type ElkLayout, type LayoutNode } from "./layout.js";
import ContainerNode from "./nodes/ContainerNode.js";
import ResourceNode from "./nodes/ResourceNode.js";

const nodeTypes: NodeTypes = { container: ContainerNode, resource: ResourceNode };

export type ArchitectureCanvasProps = Readonly<{
  graph: Graph;
  /** ELK runner; injected in tests. */
  layout?: ElkLayout;
  /** Called after a fit-to-screen request completes. */
  onFitView?: () => void;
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

const CanvasBody = ({ graph, layout, onFitView }: ArchitectureCanvasProps) => {
  const [geometry, setGeometry] = useState<LayoutNode[] | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setGeometry(undefined);
    setFailed(false);
    layoutNetworkGraph(graph, layout)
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
  }, [graph, layout]);

  const nodes = useMemo(() => (geometry === undefined ? [] : toFlowNodes(graph, geometry)), [graph, geometry]);
  const edges = useMemo(() => toFlowEdges(graph), [graph]);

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
      <div className="canvas-flow">
        <ReactFlow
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
