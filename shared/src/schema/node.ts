import { z } from "zod";

export type JsonValue =
  | boolean
  | null
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

const nonEmptyStringSchema = z.string().trim().min(1);

export const tagReadStateSchema = z.enum(["known", "unknown"]);

export const nodeSchema = z
  .object({
    id: nonEmptyStringSchema,
    type: z.string().regex(/^[a-z0-9-]+:[a-z0-9-]+$/u),
    name: nonEmptyStringSchema,
    region: nonEmptyStringSchema,
    az: nonEmptyStringSchema.optional(),
    parentId: nonEmptyStringSchema.optional(),
    attachments: z.array(nonEmptyStringSchema).default([]),
    groupId: nonEmptyStringSchema.optional(),
    tags: z.record(z.string(), z.string()),
    tagReadState: tagReadStateSchema,
    attrs: z.record(z.string(), jsonValueSchema),
  })
  .strict()
  .superRefine((node, context) => {
    if (new Set(node.attachments).size !== node.attachments.length) {
      context.addIssue({
        code: "custom",
        message: "attachments must not contain duplicate node IDs",
        path: ["attachments"],
      });
    }
  });

export type Node = z.infer<typeof nodeSchema>;

/**
 * Node types that act as collapsible groups (decision C8); a node's `groupId`
 * must reference one of these. EKS node groups take precedence over the Auto
 * Scaling groups that back them.
 */
export const groupNodeTypes: readonly string[] = ["eks:nodegroup", "autoscaling:group"];
export type TagReadState = z.infer<typeof tagReadStateSchema>;
