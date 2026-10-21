import { getNodesBounds, getViewportForBounds, MiniMap, useNodes, useStore } from "@xyflow/react";

/** Zoom-in factor over the fit-to-screen zoom at which the minimap appears (decision C13). */
export const minimapZoomFactor = 1.5;

export const shouldShowMinimap = (zoom: number, fitZoom: number): boolean => zoom > fitZoom * minimapZoomFactor;

/** Shows the React Flow minimap only while the user is zoomed in past the fit view. */
const ZoomMinimap = ({ minZoom, maxZoom }: Readonly<{ minZoom: number; maxZoom: number }>) => {
  const nodes = useNodes();
  const zoom = useStore((state) => state.transform[2]);
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  if (nodes.length === 0 || width === 0 || height === 0) {
    return null;
  }
  const fitZoom = getViewportForBounds(getNodesBounds(nodes), width, height, minZoom, maxZoom, 0.1).zoom;
  return shouldShowMinimap(zoom, fitZoom) ? (
    <MiniMap ariaLabel="Diagram overview" pannable zoomable position="bottom-right" />
  ) : null;
};

export default ZoomMinimap;
