import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { savedTargetsSchema, type SavedTarget } from "../../targets/targetStore.js";

export type TargetRouteDependencies = Readonly<{
  readTargets: () => Promise<SavedTarget[]>;
  writeTargets: (targets: SavedTarget[]) => Promise<void>;
}>;

const targetsBodySchema = z.object({ targets: savedTargetsSchema }).strict();

/**
 * Lists and replaces saved targets (label, profile, optional role ARN). The
 * strict schema rejects external IDs and any credential field.
 */
export const registerTargetRoutes = (
  app: FastifyInstance,
  dependencies: TargetRouteDependencies,
): void => {
  app.get("/api/targets", async (_request, reply) => {
    try {
      return { targets: await dependencies.readTargets() };
    } catch {
      return reply.code(500).send({ error: "Unable to read saved targets" });
    }
  });

  app.put("/api/targets", async (request, reply) => {
    const body = targetsBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: "Invalid saved targets" });
    }
    try {
      await dependencies.writeTargets(body.data.targets);
      return { targets: body.data.targets };
    } catch {
      return reply.code(500).send({ error: "Unable to save targets" });
    }
  });
};
