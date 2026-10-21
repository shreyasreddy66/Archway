import type { ScanWarning, SecurityGroup, SecurityGroupRule } from "@aws-diagrammer/shared";
import { z } from "zod";

import { compareText, type Ec2RegionContext } from "./ec2Common.js";

const permissionSchema = z.object({
  IpProtocol: z.string().optional(),
  FromPort: z.number().optional(),
  ToPort: z.number().optional(),
  IpRanges: z.array(z.object({ CidrIp: z.string().optional() })).optional(),
  Ipv6Ranges: z.array(z.object({ CidrIpv6: z.string().optional() })).optional(),
  PrefixListIds: z.array(z.object({ PrefixListId: z.string().optional() })).optional(),
  UserIdGroupPairs: z.array(z.object({ GroupId: z.string().optional() })).optional(),
});

export const securityGroupApiSchema = z.object({
  GroupId: z.string().min(1),
  GroupName: z.string().optional(),
  VpcId: z.string().optional(),
  IpPermissions: z.array(permissionSchema).optional(),
  IpPermissionsEgress: z.array(permissionSchema).optional(),
});

type Permission = z.infer<typeof permissionSchema>;
type ApiSecurityGroup = z.infer<typeof securityGroupApiSchema>;

const sorted = (values: ReadonlyArray<string | undefined> | undefined): string[] =>
  [...new Set((values ?? []).filter((value): value is string => value !== undefined))].sort(compareText);

/** A permission with no recognizable source or destination; reported, not guessed. */
const isUnknownShape = (rule: SecurityGroupRule): boolean =>
  rule.cidrs.length + rule.ipv6Cidrs.length + rule.prefixListIds.length + rule.groupIds.length === 0;

const normalizeRule = (permission: Permission): SecurityGroupRule => ({
  protocol: permission.IpProtocol ?? "-1",
  ...(permission.FromPort === undefined ? {} : { fromPort: permission.FromPort }),
  ...(permission.ToPort === undefined ? {} : { toPort: permission.ToPort }),
  cidrs: sorted(permission.IpRanges?.map((range) => range.CidrIp)),
  ipv6Cidrs: sorted(permission.Ipv6Ranges?.map((range) => range.CidrIpv6)),
  prefixListIds: sorted(permission.PrefixListIds?.map((entry) => entry.PrefixListId)),
  groupIds: sorted(permission.UserIdGroupPairs?.map((pair) => pair.GroupId)),
});

const ruleKey = (rule: SecurityGroupRule): string =>
  [rule.protocol, rule.fromPort ?? "", rule.toPort ?? "", ...rule.cidrs, ...rule.ipv6Cidrs, ...rule.prefixListIds, ...rule.groupIds].join("|");

/**
 * Normalizes security groups into the scan-level table used for reachability
 * (decision C11). Rules are kept structurally; permissions with no
 * recognizable source are dropped with an `unknown-rule` warning.
 */
export const normalizeSecurityGroups = (
  groups: readonly ApiSecurityGroup[],
  context: Ec2RegionContext,
): Readonly<{ securityGroups: SecurityGroup[]; warnings: ScanWarning[] }> => {
  let unknown = 0;
  const rules = (permissions: readonly Permission[] | undefined): SecurityGroupRule[] =>
    (permissions ?? [])
      .map(normalizeRule)
      .filter((rule) => {
        if (isUnknownShape(rule)) {
          unknown += 1;
          return false;
        }
        return true;
      })
      .sort((left, right) => compareText(ruleKey(left), ruleKey(right)));

  const securityGroups = groups
    .map(
      (group): SecurityGroup => ({
        groupId: group.GroupId,
        name: group.GroupName ?? group.GroupId,
        region: context.region,
        ...(group.VpcId === undefined ? {} : { vpcId: group.VpcId }),
        ingress: rules(group.IpPermissions),
        egress: rules(group.IpPermissionsEgress),
      }),
    )
    .sort((left, right) => compareText(left.groupId, right.groupId));
  const warnings: ScanWarning[] =
    unknown === 0
      ? []
      : [
          {
            service: "ec2",
            region: context.region,
            code: "unknown-rule",
            message: `${unknown} security group rule(s) have no recognizable source or destination`,
          },
        ];
  return { securityGroups, warnings };
};
