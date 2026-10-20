import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { sessionCookieName, type SessionManager } from "./session.js";

const bootstrapQuerySchema = z
  .object({
    token: z.string().min(1),
  })
  .strict();

export const registerBootstrapRoute = (
  app: FastifyInstance,
  sessions: SessionManager,
): void => {
  app.get("/bootstrap", async (request, reply) => {
    const query = bootstrapQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
    const sessionToken = sessions.exchangeBootstrapToken(query.data.token);
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
    return reply
      .setCookie(sessionCookieName, sessionToken, {
        httpOnly: true,
        path: "/",
        sameSite: "strict",
      })
      .redirect("/");
  });
};
