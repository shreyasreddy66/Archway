import type { Node } from "@aws-diagrammer/shared";

/** Tags read from the Resource Groups Tagging API for one region. */
export type RegionTags = Readonly<{
  region: string;
  /** False when `GetResources` was denied or failed; fallback tags then apply. */
  available: boolean;
  tagsByArn: ReadonlyMap<string, Readonly<Record<string, string>>>;
}>;

/**
 * Node types whose untagged resources the Tagging API covers: when the API
 * answered for the region and omits such a resource, it has no tags (known,
 * empty). Other types keep their per-service fallback state (decision C2a).
 */
export const taggingApiCoveredTypes: ReadonlySet<string> = new Set([
  "ec2:vpc",
  "ec2:subnet",
  "ec2:route-table",
  "ec2:internet-gateway",
  "ec2:nat-gateway",
  "ec2:vpc-endpoint",
  "ec2:instance",
  "ec2:transit-gateway",
  "ec2:vpc-peering-connection",
  "elb:load-balancer",
  "elb:target-group",
  "eks:cluster",
  "eks:nodegroup",
  "ecs:cluster",
  "ecs:service",
  "lambda:function",
  "rds:db-instance",
  "rds:db-cluster",
  "dynamodb:table",
  "s3:bucket",
  "efs:file-system",
  "elasticache:replication-group",
  "elasticache:cache-cluster",
  "opensearch:domain",
]);

const sortedTags = (tags: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(tags).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));

/**
 * Applies Tagging API results to collected nodes (decision C2): API tags win;
 * per-service tags are the fallback when the API omits the resource or was
 * unavailable; a resource with no source stays `unknown`, never empty.
 * Containers and external stubs are left unchanged.
 */
export const applyTags = (nodes: readonly Node[], regionTags: readonly RegionTags[]): Node[] => {
  const byRegion = new Map(regionTags.map((entry) => [entry.region, entry]));
  return nodes.map((node): Node => {
    if (!node.id.startsWith("arn:")) {
      return node;
    }
    const source = byRegion.get(node.region);
    if (source === undefined || !source.available) {
      return node;
    }
    const apiTags = source.tagsByArn.get(node.id);
    if (apiTags !== undefined) {
      return { ...node, tags: sortedTags(apiTags), tagReadState: "known" };
    }
    if (node.tagReadState === "known" || !taggingApiCoveredTypes.has(node.type)) {
      return node;
    }
    return { ...node, tags: {}, tagReadState: "known" };
  });
};
