import { z } from "zod";

import { edgeSchema } from "./edge.js";
import { groupNodeTypes, nodeSchema } from "./node.js";
import { securityGroupSchema } from "./securityGroup.js";

const nonEmptyStringSchema = z.string().trim().min(1);
const regionSchema = z.string().regex(/^[a-z]{2}(?:-iso[a-z]?|-gov)?-[a-z]+-[0-9]+$/u);

export const awsPartitionSchema = z.enum([
  "aws",
  "aws-us-gov",
  "aws-iso",
  "aws-iso-b",
]);

export const awsIdentitySchema = z
  .object({
    accountId: z.string().regex(/^[0-9]{12}$/u),
    alias: nonEmptyStringSchema.optional(),
    principalArn: z.string().regex(/^arn:[a-z0-9-]+:[^:]*:[^:]*:[0-9]*:.+$/u),
    partition: awsPartitionSchema,
  })
  .strict()
  .superRefine((identity, context) => {
    const arnPartition = identity.principalArn.split(":")[1];
    if (arnPartition !== identity.partition) {
      context.addIssue({
        code: "custom",
        message: "principal ARN partition must match identity partition",
        path: ["principalArn"],
      });
    }
  });

export const scanWarningSchema = z
  .object({
    service: nonEmptyStringSchema,
    region: regionSchema.optional(),
    code: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
    message: nonEmptyStringSchema,
  })
  .strict();

export const collectorResultSchema = z
  .object({
    nodes: z.array(nodeSchema),
    edges: z.array(edgeSchema),
    warnings: z.array(scanWarningSchema),
    /** Side-panel data for reachability; never drawn (decision C11). */
    securityGroups: z.array(securityGroupSchema).optional(),
  })
  .strict();

export const graphSchema = z
  .object({
    nodes: z.array(nodeSchema),
    edges: z.array(edgeSchema),
  })
  .strict()
  .superRefine((graph, context) => {
    const seenIds = new Set<string>();
    const typeById = new Map(graph.nodes.map((node) => [node.id, node.type]));
    graph.nodes.forEach((node, index) => {
      if (node.groupId !== undefined && !groupNodeTypes.includes(typeById.get(node.groupId) ?? "")) {
        context.addIssue({
          code: "custom",
          message: `groupId must reference a group node: ${node.groupId}`,
          path: ["nodes", index, "groupId"],
        });
      }
      if (seenIds.has(node.id)) {
        context.addIssue({
          code: "custom",
          message: `duplicate node ID: ${node.id}`,
          path: ["nodes", index, "id"],
        });
      }
      seenIds.add(node.id);
    });
    graph.nodes.forEach((node, index) => {
      if (node.parentId !== undefined && !seenIds.has(node.parentId)) {
        context.addIssue({
          code: "custom",
          message: `dangling parent reference: ${node.parentId}`,
          path: ["nodes", index, "parentId"],
        });
      }
      node.attachments.forEach((attachment, attachmentIndex) => {
        if (!seenIds.has(attachment)) {
          context.addIssue({
            code: "custom",
            message: `dangling attachment reference: ${attachment}`,
            path: ["nodes", index, "attachments", attachmentIndex],
          });
        }
      });
    });
    graph.edges.forEach((edge, index) => {
      (["source", "target"] as const).forEach((end) => {
        if (!seenIds.has(edge[end])) {
          context.addIssue({
            code: "custom",
            message: `dangling edge ${end}: ${edge[end]}`,
            path: ["edges", index, end],
          });
        }
      });
    });
  });

export const scanSchema = z
  .object({
    schemaVersion: z.literal(1),
    scanId: z.uuid(),
    scannedAt: z.iso.datetime({ offset: true }),
    appVersion: nonEmptyStringSchema,
    identity: awsIdentitySchema,
    regions: z.array(regionSchema).min(1),
    graph: graphSchema,
    warnings: z.array(scanWarningSchema),
    /** Optional so scans cached before Milestone 2 stay valid. */
    securityGroups: z.array(securityGroupSchema).optional(),
  })
  .strict()
  .superRefine((scan, context) => {
    if (new Set(scan.regions).size !== scan.regions.length) {
      context.addIssue({
        code: "custom",
        message: "regions must be unique",
        path: ["regions"],
      });
    }
  });

export type AwsIdentity = z.infer<typeof awsIdentitySchema>;
export type AwsPartition = z.infer<typeof awsPartitionSchema>;
export type CollectorResult = z.infer<typeof collectorResultSchema>;
export type Graph = z.infer<typeof graphSchema>;
export type Scan = z.infer<typeof scanSchema>;
export type ScanWarning = z.infer<typeof scanWarningSchema>;
