import {
  graphSchema,
  type AwsPartition,
  type CollectorResult,
  type Edge,
  type Graph,
  type Node,
  type ScanWarning,
  type SecurityGroup,
} from "@aws-diagrammer/shared";

import { gatewayEndpointEdges } from "./gatewayEndpointEdges.js";
import { assignGroupMembers } from "./groups.js";
import { loadBalancerEdges } from "./loadBalancerEdges.js";
import { assignRegionalBand, placeResources, regionalBandType } from "./placement.js";
import { computeReachability } from "./reachability.js";

export type NetworkGraphInput = Readonly<{
  partition: AwsPartition;
  regions: readonly string[];
  results: readonly CollectorResult[];
}>;

export type NetworkGraph = Readonly<{
  graph: Graph;
  warnings: ScanWarning[];
  /** Merged, region-and-ID-sorted security groups for reachability. */
  securityGroups: SecurityGroup[];
}>;

const regionContainerType = "container:region";
const azContainerType = "container:availability-zone";
const subnetType = "ec2:subnet";

/** Code-unit comparison: independent of locale and ICU data. */
const compareText = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const compareBy =
  <T>(...keys: ReadonlyArray<(item: T) => string>) =>
  (left: T, right: T): number => {
    for (const key of keys) {
      const order = compareText(key(left), key(right));
      if (order !== 0) {
        return order;
      }
    }
    return 0;
  };

export const regionContainerId = (partition: AwsPartition, region: string): string =>
  `region:${partition}:${region}`;

/** The resource ID at the end of an ARN (`.../vpc-abc` -> `vpc-abc`), or the ID itself. */
const resourceIdOf = (id: string): string => id.slice(id.lastIndexOf("/") + 1);

export const regionalBandId = (partition: AwsPartition, region: string): string =>
  `band:${partition}:${region}`;

export const azContainerId = (partition: AwsPartition, az: string, vpcNodeId: string): string =>
  `az:${partition}:${az}:${resourceIdOf(vpcNodeId)}`;

const container = (
  fields: Pick<Node, "id" | "type" | "name" | "region"> & Partial<Pick<Node, "az" | "parentId">>,
): Node => ({
  ...fields,
  attachments: [],
  tags: {},
  tagReadState: "known",
  attrs: {},
});

const sortNode = (node: Node): Node => ({
  ...node,
  attachments: [...node.attachments].sort(compareText),
  tags: Object.fromEntries(
    Object.entries(node.tags).sort(([left], [right]) => compareText(left, right)),
  ),
});

/**
 * Places subnets inside synthetic AZ containers under their VPC, and every
 * unparented resource inside its Region container. Other resources keep the
 * parent the collector assigned (a subnet, or the VPC for multi-AZ resources).
 */
const placeNode = (node: Node, partition: AwsPartition): Readonly<{ node: Node; az?: Node }> => {
  if (node.parentId === undefined) {
    return { node: { ...node, parentId: regionContainerId(partition, node.region) } };
  }
  if (node.type === subnetType && node.az !== undefined) {
    const az = container({
      id: azContainerId(partition, node.az, node.parentId),
      type: azContainerType,
      name: node.az,
      region: node.region,
      az: node.az,
      parentId: node.parentId,
    });
    return { node: { ...node, parentId: az.id }, az };
  }
  return { node };
};

/**
 * Converts collector results into the validated, deterministically ordered
 * Region > VPC > AZ > subnet containment graph. Throws a ZodError for
 * duplicate IDs or dangling parent/attachment/edge references.
 */
export const buildNetworkGraph = ({ partition, regions, results }: NetworkGraphInput): NetworkGraph => {
  const grouped = assignGroupMembers(results.flatMap((result) => result.nodes));
  const balanced = loadBalancerEdges(grouped.nodes);
  const located = placeResources(
    [...grouped.nodes, ...balanced.stubs],
    (az, vpcNodeId) => azContainerId(partition, az, vpcNodeId),
  );
  const banded = assignRegionalBand(located.nodes, (region) => regionalBandId(partition, region));
  const securityGroups = results
    .flatMap((result) => result.securityGroups ?? [])
    .sort(
      compareBy(
        (group) => group.region,
        (group) => group.groupId,
      ),
    );
  const resources = computeReachability(banded.nodes, securityGroups);
  const placed = resources.map((node) => placeNode(node, partition));

  const containers = new Map<string, Node>();
  const regionNames = new Set([...regions, ...resources.map((node) => node.region)]);
  for (const region of regionNames) {
    const id = regionContainerId(partition, region);
    containers.set(id, container({ id, type: regionContainerType, name: region, region }));
  }
  for (const region of banded.bandRegions) {
    const id = regionalBandId(partition, region);
    containers.set(
      id,
      container({
        id,
        type: regionalBandType,
        name: "Regional services",
        region,
        parentId: regionContainerId(partition, region),
      }),
    );
  }
  for (const { az } of placed) {
    if (az !== undefined) {
      containers.set(az.id, az);
    }
  }

  const nodes = [...containers.values(), ...placed.map(({ node }) => node)]
    .map(sortNode)
    .sort(compareBy((node) => node.id));
  const edges = [
    ...results.flatMap((result): Edge[] => result.edges),
    ...balanced.edges,
    ...gatewayEndpointEdges(resources),
    ...located.edges,
  ]
    .sort(
      compareBy(
        (edge) => edge.source,
        (edge) => edge.target,
        (edge) => edge.kind,
        (edge) => edge.origin,
        (edge) => edge.label ?? "",
      ),
    );
  const warnings = [...results.flatMap((result) => result.warnings), ...grouped.warnings, ...located.warnings]
    .sort(
      compareBy(
        (warning) => warning.service,
        (warning) => warning.region ?? "",
        (warning) => warning.code,
        (warning) => warning.message,
      ),
    );

  return { graph: graphSchema.parse({ nodes, edges }), warnings, securityGroups };
};
