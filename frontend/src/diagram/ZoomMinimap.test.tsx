import { beforeAll, describe, expect, test } from "@jest/globals";
import type { Graph, Node } from "@aws-diagrammer/shared";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ElkNode } from "elkjs";

import { installReactFlowEnvironment } from "../test/reactFlowEnvironment.js";
import ArchitectureCanvas from "./ArchitectureCanvas.js";
import type { ElkLayout } from "./layout.js";
import { minimapZoomFactor, shouldShowMinimap } from "./ZoomMinimap.js";

const node = (id: string, type: string, parentId?: string): Node => ({
  id,
  type,
  name: id,
  region: "us-gov-west-1",
  ...(parentId === undefined ? {} : { parentId }),
  attachments: [],
  tags: {},
  tagReadState: "known",
  attrs: {},
});

const graph: Graph = { nodes: [node("region", "container:region"), node("vpc", "ec2:vpc", "region")], edges: [] };
const layout: ElkLayout = (elkGraph) => {
  const place = (entry: ElkNode): ElkNode => {
    const children = entry.children?.map((child) => ({ ...place(child), x: 20, y: 40 }));
    return { ...entry, ...(children === undefined ? {} : { children }) };
  };
  return Promise.resolve(place(elkGraph));
};

beforeAll(() => {
  installReactFlowEnvironment();
});

describe("minimap visibility", () => {
  test("appears only beyond the zoom factor over the fit-to-screen zoom", () => {
    expect(minimapZoomFactor).toBe(1.5);
    expect(shouldShowMinimap(1, 1)).toBe(false);
    expect(shouldShowMinimap(1.5, 1)).toBe(false);
    expect(shouldShowMinimap(1.51, 1)).toBe(true);
    expect(shouldShowMinimap(0.5, 0.3)).toBe(true);
  });

  test("is hidden at fit view and follows zooming in and back out", async () => {
    render(<ArchitectureCanvas graph={graph} layout={layout} />);
    const zoomIn = await screen.findByRole("button", { name: /zoom in/iu });
    expect(screen.queryByLabelText("Diagram overview")).toBeNull();

    for (let step = 0; step < 4; step += 1) {
      await act(async () => {
        fireEvent.click(zoomIn);
        await Promise.resolve();
      });
    }
    await waitFor(() => expect(screen.getByLabelText("Diagram overview")).not.toBeNull());

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Fit to screen" }));
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.queryByLabelText("Diagram overview")).toBeNull());
  });
});
