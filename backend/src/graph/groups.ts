import type { Node, ScanWarning } from "@aws-diagrammer/shared";

/**
 * Group node types in precedence order: an instance in an EKS managed node
 * group belongs to the node group, not to its backing Auto Scaling group
 * (decision C8).
 */
export const groupTypes: readonly string[] = ["eks:nodegroup", "autoscaling:group"];

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

/**
 * Sets `groupId` on member instances (matched by instance ID in the group's
 * `instanceIds` attribute), records `memberCount` on each group, and warns
 * when a group lists instances that were not collected.
 */
export const assignGroupMembers = (
  nodes: readonly Node[],
): Readonly<{ nodes: Node[]; warnings: ScanWarning[] }> => {
  const instanceIds = new Map(
    nodes.flatMap((node) =>
      node.type === "ec2:instance" && typeof node.attrs.resourceId === "string"
        ? [[node.attrs.resourceId, node.id] as const]
        : [],
    ),
  );
  const owner = new Map<string, string>();
  const memberCounts = new Map<string, number>();
  const warnings: ScanWarning[] = [];

  for (const type of groupTypes) {
    for (const group of nodes.filter((node) => node.type === type)) {
      const listed = stringList(group.attrs.instanceIds);
      const present = listed.filter((id) => instanceIds.has(id));
      memberCounts.set(group.id, present.length);
      for (const instanceId of present) {
        const instanceNodeId = instanceIds.get(instanceId);
        if (instanceNodeId !== undefined && !owner.has(instanceNodeId)) {
          owner.set(instanceNodeId, group.id);
        }
      }
      if (present.length < listed.length) {
        warnings.push({
          service: type.slice(0, type.indexOf(":")),
          region: group.region,
          code: "missing-member",
          message: `${group.name} lists ${listed.length - present.length} instance(s) that were not collected`,
        });
      }
    }
  }

  return {
    nodes: nodes.map((node): Node => {
      const groupId = owner.get(node.id);
      if (groupId !== undefined) {
        return { ...node, groupId };
      }
      const memberCount = memberCounts.get(node.id);
      return memberCount === undefined ? node : { ...node, attrs: { ...node.attrs, memberCount } };
    }),
    warnings,
  };
};
