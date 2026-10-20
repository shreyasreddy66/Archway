import type { AwsIdentity } from "@aws-diagrammer/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { IdentityRequest } from "../../aws/identity.js";

export type ConfirmIdentity = (request: IdentityRequest) => Promise<AwsIdentity>;

/** External IDs travel in a header so they never appear in URLs or access logs. */
export const externalIdHeader = "x-aws-external-id";

const identityQuerySchema = z
  .object({
    region: z.string().regex(/^[a-z]{2}(?:-iso[a-z]?|-gov)?-[a-z]+-[0-9]+$/u),
    profile: z.string().trim().min(1).max(128).optional(),
    roleArn: z
      .string()
      .regex(/^arn:(?:aws|aws-us-gov|aws-iso|aws-iso-b):iam::[0-9]{12}:role\/[\w+=,.@/-]{1,512}$/u)
      .optional(),
  })
  .strict();

const externalIdSchema = z
  .string()
  .regex(/^[\w+=,.@:/-]{2,1224}$/u)
  .optional();

export const registerIdentityRoute = (app: FastifyInstance, confirm: ConfirmIdentity): void => {
  app.get("/api/identity", async (request, reply) => {
    const query = identityQuerySchema.safeParse(request.query);
    const externalId = externalIdSchema.safeParse(request.headers[externalIdHeader]);
    if (!query.success || !externalId.success) {
      return reply.code(400).send({ error: "Invalid identity request" });
    }
    try {
      return await confirm({ ...query.data, externalId: externalId.data });
    } catch {
      return reply.code(502).send({ error: "Unable to confirm the AWS identity" });
    }
  });
};
