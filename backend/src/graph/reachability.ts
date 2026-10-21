import {
  jsonValueSchema,
  type Node,
  type Reachability,
  type ReachabilityEntry,
  type SecurityGroup,
  type SecurityGroupRule,
} from "@aws-diagrammer/shared";

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

export const portText = (rule: Pick<SecurityGroupRule, "protocol" | "fromPort" | "toPort">): string => {
  if (rule.protocol === "-1" || rule.fromPort === undefined || rule.toPort === undefined) {
    return "all";
  }
  if (rule.fromPort === -1 && rule.toPort === -1) {
    return "all";
  }
  return rule.fromPort === rule.toPort ? String(rule.fromPort) : `${rule.fromPort}-${rule.toPort}`;
};

const protocolText = (protocol: string): string => (protocol === "-1" ? "all" : protocol);

const entryKey = (entry: ReachabilityEntry): string =>
  [entry.kind, entry.peer, entry.protocol, entry.ports, entry.viaGroupId].join("|");

/**
 * Computes each resource's allowed inbound sources and outbound destinations
 * from its security groups (decision C11). Referenced groups expand to the
 * resources carrying them; an unreferenced group stays a security-group
 * peer; a group referencing itself is "self". The result is stored as the
 * `reachability` attribute and never creates edges.
 */
export const computeReachability = (nodes: readonly Node[], securityGroups: readonly SecurityGroup[]): Node[] => {
  const groupsById = new Map(securityGroups.map((group) => [`${group.region}/${group.groupId}`, group]));
  const carriers = new Map<string, Node[]>();
  for (const node of nodes) {
    for (const groupId of stringList(node.attrs.securityGroupIds)) {
      const key = `${node.region}/${groupId}`;
      carriers.set(key, [...(carriers.get(key) ?? []), node]);
    }
  }

  const entriesFor = (
    node: Node,
    group: SecurityGroup,
    rules: readonly SecurityGroupRule[],
  ): ReachabilityEntry[] =>
    rules.flatMap((rule) => {
      const base = { protocol: protocolText(rule.protocol), ports: portText(rule), viaGroupId: group.groupId };
      return [
        ...rule.cidrs.map((peer): ReachabilityEntry => ({ ...base, kind: "cidr", peer })),
        ...rule.ipv6Cidrs.map((peer): ReachabilityEntry => ({ ...base, kind: "ipv6-cidr", peer })),
        ...rule.prefixListIds.map((peer): ReachabilityEntry => ({ ...base, kind: "prefix-list", peer })),
        ...rule.groupIds.flatMap((groupId): ReachabilityEntry[] => {
          if (groupId === group.groupId) {
            return [{ ...base, kind: "self", peer: groupId }];
          }
          const peers = (carriers.get(`${node.region}/${groupId}`) ?? []).filter((peer) => peer.id !== node.id);
          return peers.length === 0
            ? [{ ...base, kind: "security-group", peer: groupId }]
            : peers.map((peer): ReachabilityEntry => ({ ...base, kind: "resource", peer: peer.id, peerName: peer.name }));
        }),
      ];
    });

  const unique = (entries: ReachabilityEntry[]): ReachabilityEntry[] => {
    const byKey = new Map(entries.map((entry) => [entryKey(entry), entry]));
    return [...byKey.entries()].sort(([left], [right]) => compareText(left, right)).map(([, entry]) => entry);
  };

  return nodes.map((node): Node => {
    const groupIds = stringList(node.attrs.securityGroupIds);
    if (groupIds.length === 0) {
      return node;
    }
    const groups = groupIds.flatMap((groupId) => {
      const group = groupsById.get(`${node.region}/${groupId}`);
      return group === undefined ? [] : [group];
    });
    const reachability: Reachability = {
      state: groups.length === groupIds.length ? "known" : "unknown",
      inbound: unique(groups.flatMap((group) => entriesFor(node, group, group.ingress))),
      outbound: unique(groups.flatMap((group) => entriesFor(node, group, group.egress))),
    };
    // Validated into the JSON attribute shape (optional fields become absent keys).
    return { ...node, attrs: { ...node.attrs, reachability: jsonValueSchema.parse(reachability) } };
  });
};
