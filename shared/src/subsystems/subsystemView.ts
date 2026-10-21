import type { Edge } from "../schema/edge.js";
import { groupNodeTypes, type Node } from "../schema/node.js";
import type { Graph } from "../schema/scan.js";
import { isContextNode, subsystemOf, type SubsystemTagKeys } from "./subsystemIndex.js";

export type ViewRole = "member" | "shared" | "context";

/** Why a member is drawn with a badge (decision D7). */
export type ViewFlag = "needs-subsystem-tag" | "tags-unreadable";

export type ViewEntry = Readonly<{
  id: string;
  role: ViewRole;
  flag?: ViewFlag;
  /** For shared nodes: the sub-system they belong to, when tagged. */
  subsystem?: string;
}>;

export type SubsystemView = Readonly<{
  /** Visible nodes with their roles, sorted by ID. */
  entries: readonly ViewEntry[];
  /** The visible subgraph: nodes sorted by ID, and edges whose ends are both visible. */
  graph: Graph;
}>;

/** Edge kinds that make up the routing path from a visible subnet or VPC. */
const routingEdgeKinds: readonly Edge["kind"][] = ["route", "endpoint", "tgw-attachment", "peering"];

/** Edge kinds followed as dependencies; the rest are routing context (decision D9). */
export const dependencyEdgeKinds: readonly Edge["kind"][] = ["lb-target", "connects-to"];

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const isDependency = (edge: Edge): boolean => dependencyEdgeKinds.includes(edge.kind);

const flagFor = (node: Node): ViewFlag => (node.tagReadState === "known" ? "needs-subsystem-tag" : "tags-unreadable");

/**
 * Members and the stop rule: start from resources tagged with `value`, follow
 * dependency edges outbound. Untagged resources join as flagged members and
 * traversal continues (D7); a resource of another sub-system, or an external
 * stub, is shared and traversal stops there.
 */
const followDependencies = (
  graph: Graph,
  tagKeys: SubsystemTagKeys,
  value: string,
): Map<string, ViewEntry> => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const outbound = new Map<string, string[]>();
  for (const edge of [...graph.edges].filter(isDependency).sort((left, right) => compareText(left.target, right.target))) {
    outbound.set(edge.source, [...(outbound.get(edge.source) ?? []), edge.target]);
  }
  const entries = new Map<string, ViewEntry>();
  const queue: string[] = [];
  for (const node of graph.nodes) {
    if (!isContextNode(node) && subsystemOf(node, tagKeys) === value) {
      entries.set(node.id, { id: node.id, role: "member" });
      queue.push(node.id);
    }
  }
  queue.sort(compareText);
  while (queue.length > 0) {
    const current = queue.shift() ?? "";
    for (const targetId of outbound.get(current) ?? []) {
      const target = byId.get(targetId);
      if (target === undefined || entries.has(targetId)) {
        continue;
      }
      if (target.type.startsWith("external:")) {
        entries.set(targetId, { id: targetId, role: "shared" });
        continue;
      }
      if (isContextNode(target)) {
        continue;
      }
      const targetValue = subsystemOf(target, tagKeys);
      if (targetValue !== undefined && targetValue !== value) {
        entries.set(targetId, { id: targetId, role: "shared", subsystem: targetValue });
        continue;
      }
      entries.set(
        targetId,
        targetValue === value ? { id: targetId, role: "member" } : { id: targetId, role: "member", flag: flagFor(target) },
      );
      queue.push(targetId);
    }
  }
  return entries;
};

/**
 * One hop of inbound callers into members, drawn as shared. A target group and
 * the load balancers forwarding to it count as one caller (decision D8).
 */
const addInboundCallers = (graph: Graph, tagKeys: SubsystemTagKeys, entries: Map<string, ViewEntry>): void => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const dependencies = graph.edges.filter(isDependency);
  const addShared = (id: string): void => {
    const caller = byId.get(id);
    if (caller === undefined || entries.has(id) || isContextNode(caller)) {
      return;
    }
    const callerValue = subsystemOf(caller, tagKeys);
    entries.set(id, callerValue === undefined ? { id, role: "shared" } : { id, role: "shared", subsystem: callerValue });
  };
  const memberIds = new Set([...entries.values()].filter((entry) => entry.role === "member").map((entry) => entry.id));
  const callers = [
    ...new Set(dependencies.filter((edge) => memberIds.has(edge.target) && !memberIds.has(edge.source)).map((edge) => edge.source)),
  ].sort(compareText);
  for (const callerId of callers) {
    addShared(callerId);
    if (byId.get(callerId)?.type === "elb:target-group") {
      dependencies
        .filter((edge) => edge.target === callerId && edge.kind === "lb-target")
        .map((edge) => edge.source)
        .sort(compareText)
        .forEach(addShared);
    }
  }
};

/** A group node takes the strongest role among its visible members. */
const addGroups = (graph: Graph, entries: Map<string, ViewEntry>): void => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  for (const entry of [...entries.values()].sort((left, right) => compareText(left.id, right.id))) {
    const groupId = byId.get(entry.id)?.groupId;
    if (groupId === undefined || !groupNodeTypes.includes(byId.get(groupId)?.type ?? "")) {
      continue;
    }
    const existing = entries.get(groupId);
    if (existing === undefined || (existing.role !== "member" && entry.role === "member")) {
      entries.set(groupId, { id: groupId, role: entry.role === "member" ? "member" : "shared" });
    }
  }
};

const attrText = (node: Node, key: string): string | undefined => {
  const value = node.attrs[key];
  return typeof value === "string" ? value : undefined;
};

/**
 * A subnet's route table: the one named by its `routeTableId` attribute, or,
 * for scans cached before that attribute existed, its VPC's main table.
 */
const routeTableOf = (subnet: Node, nodes: readonly Node[]): Node | undefined => {
  const vpcId = attrText(subnet, "vpcId");
  const tables = nodes.filter((node) => node.type === "ec2:route-table" && attrText(node, "vpcId") === vpcId);
  const tableId = attrText(subnet, "routeTableId");
  return tableId === undefined
    ? tables.find((table) => table.attrs.main === true)
    : tables.find((table) => attrText(table, "resourceId") === tableId);
};

/**
 * Muted context: the containers of every visible node, the subnets a
 * multi-AZ resource attaches to, the routing path of visible subnets and
 * VPCs (route, endpoint, transit gateway, and peering targets, repeated for
 * the subnets those targets sit in), and the route table of each visible
 * subnet (decision D11 as amended). Security groups are never added.
 */
const addContext = (graph: Graph, entries: Map<string, ViewEntry>): void => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const routing = new Map<string, string[]>();
  for (const edge of graph.edges.filter((entry) => routingEdgeKinds.includes(entry.kind))) {
    routing.set(edge.source, [...(routing.get(edge.source) ?? []), edge.target]);
  }
  const queue: string[] = [];
  const addContextNode = (id: string): void => {
    if (!entries.has(id) && byId.has(id)) {
      entries.set(id, { id, role: "context" });
      queue.push(id);
    }
  };
  for (const entry of entries.values()) {
    queue.push(entry.id);
  }
  for (const node of [...entries.keys()].map((id) => byId.get(id))) {
    node?.attachments.forEach(addContextNode);
  }
  while (queue.length > 0) {
    const node = byId.get(queue.shift() ?? "");
    if (node === undefined) {
      continue;
    }
    if (node.parentId !== undefined) {
      addContextNode(node.parentId);
    }
    if (node.type === "ec2:subnet" || node.type === "ec2:vpc") {
      (routing.get(node.id) ?? []).forEach(addContextNode);
    }
    if (node.type === "ec2:subnet") {
      const table = routeTableOf(node, graph.nodes);
      if (table !== undefined) {
        addContextNode(table.id);
      }
    }
  }
};

const edgeKey = (edge: Edge): string => [edge.source, edge.target, edge.kind, edge.origin, edge.label ?? ""].join("|");

/**
 * Completes a view from its chosen nodes: their group nodes, then muted
 * context (containers and routing path), then the visible subgraph. Shared by
 * sub-system views and the Unassigned view.
 */
export const withContext = (graph: Graph, chosen: readonly ViewEntry[]): SubsystemView => {
  const entries = new Map(chosen.map((entry) => [entry.id, entry]));
  addGroups(graph, entries);
  addContext(graph, entries);
  const nodes = graph.nodes.filter((node) => entries.has(node.id)).sort((left, right) => compareText(left.id, right.id));
  const edges = graph.edges
    .filter((edge) => entries.has(edge.source) && entries.has(edge.target))
    .sort((left, right) => compareText(edgeKey(left), edgeKey(right)));
  return {
    entries: [...entries.values()].sort((left, right) => compareText(left.id, right.id)),
    graph: { nodes, edges },
  };
};

/** The sub-system view for `value`: which nodes are drawn, and how. Pure and order-independent. */
export const subsystemView = (graph: Graph, tagKeys: SubsystemTagKeys, value: string): SubsystemView => {
  const entries = followDependencies(graph, tagKeys, value);
  addInboundCallers(graph, tagKeys, entries);
  return withContext(graph, [...entries.values()]);
};
