import { z } from "zod";

const nodeIdSchema = z.string().trim().min(1);

export const edgeKindSchema = z.enum([
  "route",
  "peering",
  "tgw-attachment",
  "lb-target",
  "endpoint",
  "subnet-attachment",
  "connects-to",
]);

export const edgeOriginSchema = z.enum(["discovered", "declared"]);

export const edgeSchema = z
  .object({
    source: nodeIdSchema,
    target: nodeIdSchema,
    kind: edgeKindSchema,
    origin: edgeOriginSchema,
    label: z.string().trim().min(1).optional(),
  })
  .strict();

export type Edge = z.infer<typeof edgeSchema>;
export type EdgeKind = z.infer<typeof edgeKindSchema>;
export type EdgeOrigin = z.infer<typeof edgeOriginSchema>;
