import cookie from "@fastify/cookie";
import Fastify, { type FastifyInstance } from "fastify";

import { registerBootstrapRoute } from "./bootstrap.js";
import { authorityFromAddress, evaluateRequestPolicy } from "./requestPolicy.js";
import {
  createSessionManager,
  sessionCookieName,
  type SessionManager,
} from "./session.js";

const singleHeader = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? undefined : value;

export const createApp = async (
  sessions: SessionManager = createSessionManager(),
): Promise<FastifyInstance> => {
  const app = Fastify({ logger: false });
  await app.register(cookie);

  app.addHook("onRequest", async (request, reply) => {
    const { headers } = request;
    const hostHeaders = request.raw.rawHeaders.filter(
      (_value, index, raw) => index % 2 === 0 && raw[index]?.toLowerCase() === "host",
    );
    const decision = evaluateRequestPolicy(
      {
        method: request.method,
        url: request.url,
        host: hostHeaders.length === 1 ? singleHeader(headers.host) : undefined,
        origin: singleHeader(headers.origin),
        secFetchSite: singleHeader(headers["sec-fetch-site"]),
      },
      authorityFromAddress(app.server.address()),
    );
    if (!decision.allowed) {
      return reply.code(403).send({ error: "Forbidden" });
    }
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
