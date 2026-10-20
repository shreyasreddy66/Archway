import cookie from "@fastify/cookie";
import Fastify, { type FastifyInstance } from "fastify";

import { registerBootstrapRoute } from "./bootstrap.js";
import {
  createSessionManager,
  sessionCookieName,
  type SessionManager,
} from "./session.js";

export const createApp = async (
  sessions: SessionManager = createSessionManager(),
): Promise<FastifyInstance> => {
  const app = Fastify({ logger: false });
  await app.register(cookie);

  app.addHook("onRequest", async (request, reply) => {
    if (
      request.url.startsWith("/api/") &&
      !sessions.isValidSession(request.cookies[sessionCookieName])
    ) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
  });

  registerBootstrapRoute(app, sessions);
  app.get("/", () => ({ application: "AWS Architecture Diagrammer" }));
  app.get("/api/session-check", () => ({ authenticated: true }));

  return app;
};
