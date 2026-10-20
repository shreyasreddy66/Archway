export const graphSchemaVersion = 1;

export {
  jsonValueSchema,
  nodeSchema,
  tagReadStateSchema,
} from "./schema/node.js";
export type { JsonValue, Node, TagReadState } from "./schema/node.js";
export { edgeKindSchema, edgeOriginSchema, edgeSchema } from "./schema/edge.js";
export type { Edge, EdgeKind, EdgeOrigin } from "./schema/edge.js";
