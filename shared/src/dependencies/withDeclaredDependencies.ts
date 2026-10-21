import type { Edge } from "../schema/edge.js";
import type { Node } from "../schema/node.js";
import type { RulesConfig } from "../schema/rulesConfig.js";
import type { Graph } from "../schema/scan.js";
import { resolveConnectsTo, type ReferenceResolution } from "./resolveConnectsTo.js";

/** Top-level container for declared references that match nothing in the account (decision D5). */
export const externalContainerId = "outside-account";
export const externalContainerType = "container:external";
export const declaredStubType = "external:declared";

/** One stub per distinct unresolved reference, shared by every caller. */
export const declaredStubId = (reference: string): string => `external:declared:${reference}`;

export type DeclaredDependencies = Readonly<{
  /** The scan graph plus declared edges, external stubs, and their container. */
  graph: Graph;
  resolutions: readonly ReferenceResolution[];
}>;

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const externalNode = (fields: Pick<Node, "id" | "type" | "name"> & Partial<Node>): Node => ({
  region: "external",
  attachments: [],
  tags: {},
  tagReadState: "known",
  attrs: {},
  ...fields,
});

/**
 * The one entry point the canvas and exporters use: resolves ConnectsTo tags
 * at view time (decision D2) and draws unresolved references as stubs outside
 * the account boundary. The input graph is not modified.
 */
export const withDeclaredDependencies = (graph: Graph, config: RulesConfig): DeclaredDependencies => {
  const { edges, resolutions } = resolveConnectsTo(graph, config);
  const unresolved = resolutions.filter((resolution) => resolution.status === "unresolved");
  const references = [...new Set(unresolved.map((resolution) => resolution.reference))].sort(compareText);
  const stubs = references.map((reference) =>
    externalNode({
      id: declaredStubId(reference),
      type: declaredStubType,
      name: reference,
      parentId: externalContainerId,
      attrs: { reference },
    }),
  );
  const stubEdges: Edge[] = unresolved.map((resolution) => ({
    source: resolution.sourceId,
    target: declaredStubId(resolution.reference),
    kind: "connects-to",
    origin: "declared",
  }));
  const container =
    stubs.length === 0
      ? []
      : [externalNode({ id: externalContainerId, type: externalContainerType, name: "Outside this account" })];
  const declaredEdges = [...edges, ...stubEdges].sort(
    (left, right) => compareText(left.source, right.source) || compareText(left.target, right.target),
  );
  return {
    graph: { nodes: [...graph.nodes, ...container, ...stubs], edges: [...graph.edges, ...declaredEdges] },
    resolutions,
  };
};
