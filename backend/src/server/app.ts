import cookie from "@fastify/cookie";
import Fastify, { type FastifyInstance } from "fastify";

import { registerBootstrapRoute } from "./bootstrap.js";
import { authorityFromAddress, evaluateRequestPolicy } from "./requestPolicy.js";
import {
  createSessionManager,
  sessionCookieName,
  type SessionManager,
} from "./session.js";
import { registerIdentityRoute, type ConfirmIdentity } from "./routes/identity.js";
import type { ScanCache } from "../cache/scanCache.js";
import { registerProfileRoutes, type ProfileRouteDependencies } from "./routes/profiles.js";
import type { ScanJobs } from "../scan/runScan.js";
import { registerRulesRoute, type RulesRouteDependencies } from "./routes/rules.js";
import { registerRulesFilesRoute, type RulesFilesRouteDependencies } from "./routes/rulesFiles.js";
import { registerRunScanRoutes } from "./routes/runScan.js";
import { registerScanCacheRoutes } from "./routes/scans.js";
import { registerTargetRoutes, type TargetRouteDependencies } from "./routes/targets.js";
import { registerStaticFrontend } from "./static.js";

export type AppOptions = Readonly<{
  /** Directory holding the built frontend; omitted in API-only tests. */
  staticRoot?: string;
  /** Identity confirmation service; omitted in tests that do not need AWS. */
  confirmIdentity?: ConfirmIdentity;
  profiles?: ProfileRouteDependencies;
  targets?: TargetRouteDependencies;
  scanCache?: ScanCache;
  scanJobs?: ScanJobs;
  rules?: RulesRouteDependencies;
  rulesFiles?: RulesFilesRouteDependencies;
}>;

const singleHeader = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? undefined : value;

export const createApp = async (
  sessions: SessionManager = createSessionManager(),
  options: AppOptions = {},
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
  if (options.staticRoot === undefined) {
    app.get("/", () => ({ application: "AWS Architecture Diagrammer" }));
  } else {
    await registerStaticFrontend(app, options.staticRoot);
  }
  app.get("/api/session-check", () => ({ authenticated: true }));
  if (options.confirmIdentity !== undefined) {
    registerIdentityRoute(app, options.confirmIdentity);
  }
  if (options.profiles !== undefined) {
    registerProfileRoutes(app, options.profiles);
  }
  if (options.targets !== undefined) {
    registerTargetRoutes(app, options.targets);
  }
  if (options.scanCache !== undefined) {
    registerScanCacheRoutes(app, options.scanCache);
  }
  if (options.rules !== undefined) {
    registerRulesRoute(app, options.rules);
  }
  if (options.rulesFiles !== undefined) {
    registerRulesFilesRoute(app, options.rulesFiles);
  }
  if (options.scanJobs !== undefined) {
    registerRunScanRoutes(app, options.scanJobs);
  }

  return app;
};
