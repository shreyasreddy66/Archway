import {
  DescribeTargetHealthCommand,
  paginateDescribeListeners,
  paginateDescribeLoadBalancers,
  paginateDescribeTargetGroups,
  type ElasticLoadBalancingV2Client,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import type { CollectorResult, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import {
  collectCall,
  collectPages,
  compareText,
  definedAttrs,
  isoTimestamp,
  readTags,
  type RegionContext,
  timestampSchema,
} from "./common/collect.js";

/** Collector declaration: ALB/NLB, listeners, target groups, and target health. */
export const elbCollector = {
  service: "elasticloadbalancing",
  regionScope: "regional",
  iamActions: [
    "elasticloadbalancing:DescribeListeners",
    "elasticloadbalancing:DescribeLoadBalancers",
    "elasticloadbalancing:DescribeTargetGroups",
    "elasticloadbalancing:DescribeTargetHealth",
  ],
} as const;

const loadBalancerSchema = z.object({
  CreatedTime: timestampSchema,
  LoadBalancerArn: z.string().min(1),
  LoadBalancerName: z.string().min(1),
  Type: z.string().optional(),
  Scheme: z.string().optional(),
  VpcId: z.string().optional(),
  AvailabilityZones: z.array(z.object({ SubnetId: z.string().optional(), ZoneName: z.string().optional() })).optional(),
  SecurityGroups: z.array(z.string()).optional(),
  State: z.object({ Code: z.string().optional() }).optional(),
});

const listenerSchema = z.object({
  LoadBalancerArn: z.string().min(1),
  Port: z.number().optional(),
  Protocol: z.string().optional(),
  DefaultActions: z
    .array(
      z.object({
        TargetGroupArn: z.string().optional(),
        ForwardConfig: z.object({ TargetGroups: z.array(z.object({ TargetGroupArn: z.string().optional() })).optional() }).optional(),
      }),
    )
    .optional(),
});

const targetGroupSchema = z.object({
  TargetGroupArn: z.string().min(1),
  TargetGroupName: z.string().min(1),
  Protocol: z.string().optional(),
  Port: z.number().optional(),
  TargetType: z.string().optional(),
  VpcId: z.string().optional(),
  LoadBalancerArns: z.array(z.string()).optional(),
});

const targetHealthSchema = z.object({
  TargetHealthDescriptions: z
    .array(
      z.object({
        Target: z.object({ Id: z.string().min(1), Port: z.number().optional(), AvailabilityZone: z.string().optional() }),
        TargetHealth: z.object({ State: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

type LoadBalancer = z.infer<typeof loadBalancerSchema>;
type Listener = z.infer<typeof listenerSchema>;
type TargetGroup = z.infer<typeof targetGroupSchema>;
export type RegisteredTarget = Readonly<{ id: string; port?: number; availabilityZone?: string; state?: string }>;

/** Gateway Load Balancers and Classic Load Balancers are not collected in v1 (decision C18). */
const collectedTypes = new Set(["application", "network"]);

const sortedStrings = (values: ReadonlyArray<string | undefined>): string[] =>
  [...new Set(values.filter((value): value is string => value !== undefined))].sort(compareText);

const listenerTargetGroups = (listener: Listener): string[] =>
  sortedStrings(
    (listener.DefaultActions ?? []).flatMap((action) => [
      action.TargetGroupArn,
      ...(action.ForwardConfig?.TargetGroups ?? []).map((group) => group.TargetGroupArn),
    ]),
  );

export const normalizeLoadBalancer = (
  loadBalancer: LoadBalancer,
  listeners: readonly Listener[],
  context: RegionContext,
): Node => {
  const ordered = [...listeners].sort(
    (left, right) => (left.Port ?? 0) - (right.Port ?? 0) || compareText(left.Protocol ?? "", right.Protocol ?? ""),
  );
  return {
    id: loadBalancer.LoadBalancerArn,
    type: "elb:load-balancer",
    name: loadBalancer.LoadBalancerName,
    region: context.region,
    attachments: [],
    ...readTags(undefined),
    attrs: definedAttrs({
      resourceId: loadBalancer.LoadBalancerName,
      createdAt: isoTimestamp(loadBalancer.CreatedTime),
      loadBalancerType: loadBalancer.Type,
      scheme: loadBalancer.Scheme,
      state: loadBalancer.State?.Code,
      vpcId: loadBalancer.VpcId,
      subnetIds: sortedStrings((loadBalancer.AvailabilityZones ?? []).map((zone) => zone.SubnetId)),
      securityGroupIds: sortedStrings(loadBalancer.SecurityGroups ?? []),
      listeners: ordered.map((listener) => ({ port: listener.Port ?? 0, protocol: listener.Protocol ?? "" })),
      listenerTargets: ordered.flatMap((listener) =>
        listenerTargetGroups(listener).map((targetGroupArn) => ({
          port: listener.Port ?? 0,
          protocol: listener.Protocol ?? "",
          targetGroupArn,
        })),
      ),
    }),
  };
};

export const normalizeTargetGroup = (
  targetGroup: TargetGroup,
  targets: readonly RegisteredTarget[] | undefined,
  context: RegionContext,
): Node => ({
  id: targetGroup.TargetGroupArn,
  type: "elb:target-group",
  name: targetGroup.TargetGroupName,
  region: context.region,
  attachments: [],
  ...readTags(undefined),
  attrs: definedAttrs({
    resourceId: targetGroup.TargetGroupName,
    protocol: targetGroup.Protocol,
    port: targetGroup.Port,
    targetType: targetGroup.TargetType,
    vpcId: targetGroup.VpcId,
    loadBalancerArns: sortedStrings(targetGroup.LoadBalancerArns ?? []),
    targetsKnown: targets !== undefined,
    targets: [...(targets ?? [])]
      .sort((left, right) => compareText(left.id, right.id) || (left.port ?? 0) - (right.port ?? 0))
      .map((target) => definedAttrs({ ...target }) as Record<string, string | number>),
  }),
});

/**
 * Collects one region. Load balancers and target groups are independent; a
 * denied listener or target-health read keeps the resource and warns.
 */
export const collectElbRegion = async (
  client: ElasticLoadBalancingV2Client,
  context: RegionContext,
): Promise<CollectorResult> => {
  const service = elbCollector.service;
  const warnings: ScanWarning[] = [];
  const [loadBalancers, targetGroups] = await Promise.all([
    collectPages(service, "DescribeLoadBalancers", context.region, paginateDescribeLoadBalancers({ client }, {}), (page) =>
      z.object({ LoadBalancers: z.array(loadBalancerSchema).optional() }).parse(page).LoadBalancers ?? [],
    ),
    collectPages(service, "DescribeTargetGroups", context.region, paginateDescribeTargetGroups({ client }, {}), (page) =>
      z.object({ TargetGroups: z.array(targetGroupSchema).optional() }).parse(page).TargetGroups ?? [],
    ),
  ]);

  const nodes: Node[] = [];
  if (loadBalancers.ok) {
    for (const loadBalancer of loadBalancers.items.filter((entry) => collectedTypes.has(entry.Type ?? ""))) {
      const listeners = await collectPages(
        service,
        "DescribeListeners",
        context.region,
        paginateDescribeListeners({ client }, { LoadBalancerArn: loadBalancer.LoadBalancerArn }),
        (page) => z.object({ Listeners: z.array(listenerSchema).optional() }).parse(page).Listeners ?? [],
      );
      if (!listeners.ok) {
        warnings.push(listeners.warning);
      }
      nodes.push(normalizeLoadBalancer(loadBalancer, listeners.ok ? listeners.items : [], context));
    }
  } else {
    warnings.push(loadBalancers.warning);
  }

  if (targetGroups.ok) {
    for (const targetGroup of targetGroups.items) {
      const health = await collectCall(service, "DescribeTargetHealth", context.region, async () =>
        targetHealthSchema.parse(
          await client.send(new DescribeTargetHealthCommand({ TargetGroupArn: targetGroup.TargetGroupArn })),
        ),
      );
      if (!health.ok) {
        warnings.push(health.warning);
      }
      const targets = health.ok
        ? (health.items[0]?.TargetHealthDescriptions ?? []).map(
            (description): RegisteredTarget => ({
              id: description.Target.Id,
              ...(description.Target.Port === undefined ? {} : { port: description.Target.Port }),
              ...(description.Target.AvailabilityZone === undefined
                ? {}
                : { availabilityZone: description.Target.AvailabilityZone }),
              ...(description.TargetHealth?.State === undefined ? {} : { state: description.TargetHealth.State }),
            }),
          )
        : undefined;
      nodes.push(normalizeTargetGroup(targetGroup, targets, context));
    }
  } else {
    warnings.push(targetGroups.warning);
  }

  return { nodes: nodes.sort((left, right) => compareText(left.id, right.id)), edges: [], warnings };
};
