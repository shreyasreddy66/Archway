import type { Edge } from "../schema/edge.js";
import type { Node } from "../schema/node.js";

export const fixtureRegion = "us-gov-west-1";
const account = "111122223333";

export const ec2Arn = (resource: string): string => `arn:aws-us-gov:ec2:${fixtureRegion}:${account}:${resource}`;
export const rdsArn = (name: string): string => `arn:aws-us-gov:rds:${fixtureRegion}:${account}:db:${name}`;
export const bucketArn = (name: string): string => `arn:aws-us-gov:s3:::${name}`;
export const elbArn = (resource: string): string =>
  `arn:aws-us-gov:elasticloadbalancing:${fixtureRegion}:${account}:${resource}`;

/** A resource node with known, empty tags unless overridden. */
export const node = (fields: Partial<Node> & Pick<Node, "id" | "type">): Node => ({
  name: fields.id.split(/[/:]/u).pop() ?? fields.id,
  region: fixtureRegion,
  attachments: [],
  tags: {},
  tagReadState: "known",
  attrs: {},
  ...fields,
});

export const edge = (source: string, target: string, kind: Edge["kind"], origin: Edge["origin"] = "discovered"): Edge => ({
  source,
  target,
  kind,
  origin,
});

/** Reverses nodes, edges, and every node's tag order: input order must never change output. */
export const shuffledGraph = <T extends Readonly<{ nodes: readonly Node[]; edges: readonly Edge[] }>>(graph: T): T => ({
  ...graph,
  nodes: [...graph.nodes].reverse().map((entry) => ({
    ...entry,
    attachments: [...entry.attachments].reverse(),
    tags: Object.fromEntries(Object.entries(entry.tags).reverse()),
  })),
  edges: [...graph.edges].reverse(),
});
