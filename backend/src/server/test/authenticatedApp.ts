import type { FastifyInstance } from "fastify";

import { createApp, type AppOptions } from "../app.js";
import { authorityFromAddress } from "../requestPolicy.js";
import { createSessionManager } from "../session.js";
import { serverListenOptions } from "../start.js";

export type AuthenticatedApp = Readonly<{
  app: FastifyInstance;
  /** Host, exact Origin, and session cookie for an accepted API request. */
  headers: Readonly<{ host: string; origin: string; cookie: string }>;
}>;

/** Starts the app on 127.0.0.1:0 and completes the one-time bootstrap exchange. */
export const startAuthenticatedApp = async (options: AppOptions): Promise<AuthenticatedApp> => {
  const sessions = createSessionManager();
  const app = await createApp(sessions, options);
  await app.listen({ ...serverListenOptions });
  const host = authorityFromAddress(app.server.address());
  if (host === undefined) {
    throw new Error("server did not bind");
  }
  const bootstrap = await app.inject({
    method: "GET",
    url: `/bootstrap?token=${sessions.createBootstrapToken()}`,
    headers: { host },
  });
  const setCookie = bootstrap.headers["set-cookie"];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie)?.split(";", 1)[0] ?? "";
  return { app, headers: { host, origin: `http://${host}`, cookie } };
};
