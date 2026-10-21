import type { Edge, Node } from "@aws-diagrammer/shared";

type Record_ = Readonly<Record<string, unknown>>;

const records = (value: unknown): Record_[] =>
  Array.isArray(value) ? value.filter((entry): entry is Record_ => typeof entry === "object" && entry !== null) : [];

const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
const num = (value: unknown): number | undefined => (typeof value === "number" ? value : undefined);

/** Partition and region come from the target group's ARN, never a constant. */
const arnParts = (arn: string): Readonly<{ partition: string; region: string }> => {
  const [, partition = "", , region = ""] = arn.split(":");
  return { partition, region };
};

const stubKinds: Readonly<Record<string, string>> = {
  instance: "instance",
  ip: "ip-address",
  lambda: "lambda-function",
};

const label = (port: number | undefined, state: string | undefined): string | undefined => {
  const portText = port === undefined ? undefined : String(port);
  if (state === undefined || state === "healthy") {
    return portText;
  }
  return portText === undefined ? state : `${portText} (${state})`;
};

/**
 * Emits `lb-target` edges in traffic direction (decision C7): load balancer →
 * target group (listener protocol and port) and target group → registered
 * target (target port, plus state when not healthy). Targets resolve to
 * collected instances, Lambda functions, or instances owning the target IP;
 * anything else becomes an external stub, never a dangling edge.
 */
export const loadBalancerEdges = (nodes: readonly Node[]): Readonly<{ stubs: Node[]; edges: Edge[] }> => {
  const ids = new Set(nodes.map((node) => node.id));
  const instancesById = new Map(
    nodes.flatMap((node) =>
      node.type === "ec2:instance" && typeof node.attrs.resourceId === "string" ? [[node.attrs.resourceId, node.id] as const] : [],
    ),
  );
  const instancesByIp = new Map(
    nodes.flatMap((node) =>
      node.type === "ec2:instance" && typeof node.attrs.privateIp === "string" ? [[node.attrs.privateIp, node.id] as const] : [],
    ),
  );
  const stubs = new Map<string, Node>();
  const edges = new Map<string, Edge>();
  const add = (edge: Edge): void => {
    edges.set([edge.source, edge.target, edge.label ?? ""].join("\u0000"), edge);
  };

  for (const loadBalancer of nodes.filter((node) => node.type === "elb:load-balancer")) {
    for (const listener of records(loadBalancer.attrs.listenerTargets)) {
      const targetGroupArn = text(listener.targetGroupArn);
      if (targetGroupArn === undefined || !ids.has(targetGroupArn)) {
        continue;
      }
      const protocol = text(listener.protocol);
      const port = num(listener.port);
      add({
        source: loadBalancer.id,
        target: targetGroupArn,
        kind: "lb-target",
        origin: "discovered",
        ...(port === undefined ? {} : { label: [protocol, String(port)].filter((part) => part !== undefined).join(" ") }),
      });
    }
  }

  for (const targetGroup of nodes.filter((node) => node.type === "elb:target-group")) {
    const targetType = text(targetGroup.attrs.targetType) ?? "instance";
    const { partition, region } = arnParts(targetGroup.id);
    for (const target of records(targetGroup.attrs.targets)) {
      const id = text(target.id);
      if (id === undefined) {
        continue;
      }
      const resolved =
        targetType === "instance"
          ? instancesById.get(id)
          : targetType === "ip"
            ? instancesByIp.get(id)
            : ids.has(id)
              ? id
              : undefined;
      let targetId = resolved;
      if (targetId === undefined) {
        targetId = `external:${partition}:${region}:${id}`;
        if (!stubs.has(targetId)) {
          stubs.set(targetId, {
            id: targetId,
            type: `external:${stubKinds[targetType] ?? "target"}`,
            name: id,
            region: targetGroup.region,
            attachments: [],
            tags: {},
            tagReadState: "unknown",
            attrs: { resourceId: id, external: true },
          });
        }
      }
      const edgeLabel = label(num(target.port), text(target.state));
      add({
        source: targetGroup.id,
        target: targetId,
        kind: "lb-target",
        origin: "discovered",
        ...(edgeLabel === undefined ? {} : { label: edgeLabel }),
      });
    }
  }

  return {
    stubs: [...stubs.values()].filter((stub) => !ids.has(stub.id)),
    edges: [...edges.values()],
  };
};
