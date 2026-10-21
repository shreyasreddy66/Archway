import { rulesFileIdSchema, type RulesResponse } from "@aws-diagrammer/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { accountIdSchema } from "../../rules/accountRules.js";

export type RulesRouteDependencies = Readonly<{
  /** The account's chosen rules file, or the default when none is chosen. */
  loadRules: (accountId?: string) => Promise<RulesResponse>;
  /** Remembers a rules file for an account; false when the ID is not listed. */
  chooseRules?: (accountId: string, id: string) => Promise<boolean>;
}>;

const rulesQuerySchema = z.object({ accountId: accountIdSchema.optional() }).strict();
const chooseParamsSchema = z.object({ accountId: accountIdSchema }).strict();
const chooseBodySchema = z.object({ id: rulesFileIdSchema }).strict();

/** Serves the active rules file, read on every request so edits apply on reload (decision E2). */
export const registerRulesRoute = (app: FastifyInstance, dependencies: RulesRouteDependencies): void => {
  app.get("/api/rules", async (request, reply) => {
    const query = rulesQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "Invalid rules request" });
    }
    try {
      return await dependencies.loadRules(query.data.accountId);
    } catch {
      return reply.code(500).send({ error: "Unable to read the rules file" });
    }
  });

  const { chooseRules } = dependencies;
  if (chooseRules === undefined) {
    return;
  }
  app.put("/api/accounts/:accountId/rules", async (request, reply) => {
    const params = chooseParamsSchema.safeParse(request.params);
    const body = chooseBodySchema.safeParse(request.body);
    if (!params.success || !body.success) {
      return reply.code(400).send({ error: "Invalid rules choice" });
    }
    try {
      if (!(await chooseRules(params.data.accountId, body.data.id))) {
        return reply.code(400).send({ error: "Unknown rules file" });
      }
      return { accountId: params.data.accountId, id: body.data.id };
    } catch {
      return reply.code(500).send({ error: "Unable to save the rules choice" });
    }
  });
};
