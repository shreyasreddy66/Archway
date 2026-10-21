import { z } from "zod";

/** One permission of a security group rule; sources (ingress) or destinations (egress). */
export const securityGroupRuleSchema = z
  .object({
    /** IP protocol name or number; "-1" means all traffic. */
    protocol: z.string().min(1),
    fromPort: z.number().int().optional(),
    toPort: z.number().int().optional(),
    cidrs: z.array(z.string()),
    ipv6Cidrs: z.array(z.string()),
    prefixListIds: z.array(z.string()),
    /** Referenced security group IDs; may belong to other accounts. */
    groupIds: z.array(z.string()),
  })
  .strict();

/** Security groups are side-panel data only; they never become canvas nodes or edges. */
export const securityGroupSchema = z
  .object({
    groupId: z.string().min(1),
    name: z.string().min(1),
    region: z.string().min(1),
    vpcId: z.string().min(1).optional(),
    ingress: z.array(securityGroupRuleSchema),
    egress: z.array(securityGroupRuleSchema),
  })
  .strict();

export type SecurityGroup = z.infer<typeof securityGroupSchema>;
export type SecurityGroupRule = z.infer<typeof securityGroupRuleSchema>;
