import type { Edge, Node, ScanWarning } from "@aws-diagrammer/shared";

/** Nodes that are themselves containers or are placed by their own collector. */
const selfPlacedTypes = new Set(["ec2:vpc", "ec2:subnet"]);

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

export type PlacementResult = Readonly<{ nodes: Node[]; edges: Edge[]; warnings: ScanWarning[] }>;

/**
 * Places resources that collectors described only by `subnetIds`, `vpcId`,
 * and `az` attributes (decision C6):
 * - one subnet: the resource sits in that subnet;
 * - several subnets in one VPC: VPC level, `attachments`, and
 *   `subnet-attachment` edges from the resource to each subnet;
 * - no resolvable subnet: its AZ container when one exists, else its VPC;
 * - subnets in different VPCs: a `placement-conflict` warning and Region level.
 * Nodes that already have a parent are left unchanged.
 */
export const placeResources = (
  nodes: readonly Node[],
  azContainerIdFor: (az: string, vpcNodeId: string) => string,
): PlacementResult => {
  const subnets = new Map(
    nodes.flatMap((node) =>
      node.type === "ec2:subnet" && typeof node.attrs.resourceId === "string"
        ? [[`${node.region}/${node.attrs.resourceId}`, node] as const]
        : [],
    ),
  );
  const vpcs = new Map(
    nodes.flatMap((node) =>
      node.type === "ec2:vpc" && typeof node.attrs.resourceId === "string"
        ? [[`${node.region}/${node.attrs.resourceId}`, node.id] as const]
        : [],
    ),
  );
  const azContainers = new Set(
    [...subnets.values()].flatMap((subnet) =>
      subnet.az !== undefined && subnet.parentId !== undefined ? [azContainerIdFor(subnet.az, subnet.parentId)] : [],
    ),
  );
  const edges: Edge[] = [];
  const warnings: ScanWarning[] = [];

  const placed = nodes.map((node): Node => {
    if (node.parentId !== undefined || selfPlacedTypes.has(node.type) || node.type.startsWith("container:")) {
      return node;
    }
    const resolved = stringList(node.attrs.subnetIds)
      .flatMap((id) => {
        const subnet = subnets.get(`${node.region}/${id}`);
        return subnet === undefined ? [] : [subnet];
      })
      .sort((left, right) => compareText(left.id, right.id));
    const vpcIds = [...new Set(resolved.flatMap((subnet) => (subnet.parentId === undefined ? [] : [subnet.parentId])))];

    if (vpcIds.length > 1) {
      warnings.push({
        service: node.type.slice(0, node.type.indexOf(":")),
        region: node.region,
        code: "placement-conflict",
        message: `${node.name} has subnets in more than one VPC`,
      });
      return node;
    }
    const [single] = resolved;
    if (resolved.length === 1 && single !== undefined) {
      return { ...node, parentId: single.id, ...(single.az === undefined ? {} : { az: single.az }) };
    }
    const [vpcNodeId] = vpcIds;
    if (resolved.length > 1 && vpcNodeId !== undefined) {
      for (const subnet of resolved) {
        edges.push({ source: node.id, target: subnet.id, kind: "subnet-attachment", origin: "discovered" });
      }
      // A VPC-level resource spans AZs, so it carries no single AZ.
      const vpcLevel: Node = { ...node, parentId: vpcNodeId, attachments: resolved.map((subnet) => subnet.id) };
      delete vpcLevel.az;
      return vpcLevel;
    }
    const vpcId = typeof node.attrs.vpcId === "string" ? vpcs.get(`${node.region}/${node.attrs.vpcId}`) : undefined;
    if (vpcId === undefined) {
      return node;
    }
    const azContainer = node.az === undefined ? undefined : azContainerIdFor(node.az, vpcId);
    return { ...node, parentId: azContainer !== undefined && azContainers.has(azContainer) ? azContainer : vpcId };
  });

  return { nodes: placed, edges, warnings };
};

/** Types that sit in the Region's regional-services band when not in a VPC (decision C5). */
export const regionalServiceTypes: ReadonlySet<string> = new Set([
  "s3:bucket",
  "dynamodb:table",
  "lambda:function",
  "opensearch:domain",
]);

export const regionalBandType = "container:regional-services";

/**
 * Moves unplaced regional services into a band container per region. Returns
 * the updated nodes and the band containers to add (parented by the builder).
 */
export const assignRegionalBand = (
  nodes: readonly Node[],
  bandIdFor: (region: string) => string,
): Readonly<{ nodes: Node[]; bandRegions: string[] }> => {
  const regions = new Set<string>();
  const updated = nodes.map((node): Node => {
    if (node.parentId !== undefined || !regionalServiceTypes.has(node.type)) {
      return node;
    }
    regions.add(node.region);
    return { ...node, parentId: bandIdFor(node.region) };
  });
  return { nodes: updated, bandRegions: [...regions].sort(compareText) };
};
