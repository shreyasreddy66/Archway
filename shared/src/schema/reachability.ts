import { z } from "zod";

/** One allowed peer of a resource, derived from its security groups (decision C11). */
export const reachabilityEntrySchema = z
  .object({
    /** "all" for protocol -1, else the protocol name or number. */
    protocol: z.string().min(1),
    /** "all", a single port, or an inclusive range such as "9000-9100". */
    ports: z.string().min(1),
    kind: z.enum(["cidr", "ipv6-cidr", "prefix-list", "resource", "security-group", "self"]),
    /** A CIDR, prefix-list ID, node ID (for resources), or security group ID. */
    peer: z.string().min(1),
    /** Display name for resource peers. */
    peerName: z.string().min(1).optional(),
    /** The security group on this resource that grants the access. */
    viaGroupId: z.string().min(1),
  })
  .strict();

/**
 * The `reachability` node attribute: side-panel data only, never edges.
 * `unknown` when any of the resource's security groups could not be read.
 */
export const reachabilitySchema = z
  .object({
    state: z.enum(["known", "unknown"]),
    inbound: z.array(reachabilityEntrySchema),
    outbound: z.array(reachabilityEntrySchema),
  })
  .strict();

export type Reachability = z.infer<typeof reachabilitySchema>;
export type ReachabilityEntry = z.infer<typeof reachabilityEntrySchema>;
