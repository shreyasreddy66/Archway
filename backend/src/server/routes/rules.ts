import type { RulesResponse } from "@aws-diagrammer/shared";
import type { FastifyInstance } from "fastify";

export type RulesRouteDependencies = Readonly<{
  loadRules: () => Promise<RulesResponse>;
}>;

/** Serves the active rules file, read on every request so edits apply on reload. */
export const registerRulesRoute = (app: FastifyInstance, dependencies: RulesRouteDependencies): void => {
  app.get("/api/rules", async (_request, reply) => {
    try {
      return await dependencies.loadRules();
    } catch {
      return reply.code(500).send({ error: "Unable to read the rules file" });
    }
  });
};
