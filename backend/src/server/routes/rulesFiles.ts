import type { RulesFileEntry } from "@aws-diagrammer/shared";
import type { FastifyInstance } from "fastify";

export type RulesFilesRouteDependencies = Readonly<{
  listRulesFiles: () => Promise<RulesFileEntry[]>;
}>;

/** Lists the rules files the user can choose between; IDs are file names, never paths. */
export const registerRulesFilesRoute = (app: FastifyInstance, dependencies: RulesFilesRouteDependencies): void => {
  app.get("/api/rules/files", async (_request, reply) => {
    try {
      return { files: await dependencies.listRulesFiles() };
    } catch {
      return reply.code(500).send({ error: "Unable to list rules files" });
    }
  });
};
