import type { FastifyInstance } from "fastify";
import open from "open";

import { createApp } from "./app.js";
import { createSessionManager } from "./session.js";
import { defaultStaticRoot } from "./static.js";

export const serverListenOptions = {
  host: "127.0.0.1",
  port: 0,
} as const;

type BrowserOpener = (url: string) => Promise<void>;

const defaultBrowserOpener: BrowserOpener = async (url) => {
  await open(url, { wait: false });
};

export const startServer = async (
  openBrowser: BrowserOpener = defaultBrowserOpener,
): Promise<Readonly<{ address: string; app: FastifyInstance }>> => {
  const sessions = createSessionManager();
  const app = await createApp(sessions, { staticRoot: defaultStaticRoot });
  const address = await app.listen({ ...serverListenOptions });
  const bootstrapToken = sessions.createBootstrapToken();
  const bootstrapUrl = `${address}/bootstrap?token=${encodeURIComponent(bootstrapToken)}`;
  await openBrowser(bootstrapUrl);
  return { address, app };
};
