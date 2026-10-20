import { afterEach, describe, expect, test } from "@jest/globals";
import type { FastifyInstance } from "fastify";

import { createApp } from "./app.js";
import { authorityFromAddress } from "./requestPolicy.js";
import { createSessionManager, sessionCookieName, type SessionManager } from "./session.js";
import { serverListenOptions } from "./start.js";

const cookieFrom = (setCookie: string | string[] | undefined): string => {
  const header = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return header?.split(";", 1)[0] ?? "";
};

type BoundApp = Readonly<{
  app: FastifyInstance;
  host: string;
  origin: string;
}>;

let openApps: FastifyInstance[] = [];

const listenApp = async (sessions: SessionManager): Promise<BoundApp> => {
  const app = await createApp(sessions);
  openApps.push(app);
  await app.listen({ ...serverListenOptions });
  const host = authorityFromAddress(app.server.address());
  if (host === undefined) {
    throw new Error("server did not bind");
  }
  return { app, host, origin: `http://${host}` };
};

const counterSessions = (): SessionManager => {
  let nextToken = 0;
  return createSessionManager(() => `token-${++nextToken}`);
};

afterEach(async () => {
  await Promise.all(openApps.map((app) => app.close()));
  openApps = [];
});

describe("localhost server session", () => {
  test("creates distinct bootstrap and session tokens", () => {
    const sessions = counterSessions();
    const firstBootstrap = sessions.createBootstrapToken();
    const secondBootstrap = sessions.createBootstrapToken();
    const session = sessions.exchangeBootstrapToken(firstBootstrap);

    expect(firstBootstrap).not.toBe(secondBootstrap);
    expect(session).not.toBe(firstBootstrap);
    expect(sessions.isValidSession(session)).toBe(true);
  });

  test("exchanges a bootstrap token once for a strict HttpOnly cookie", async () => {
    const sessions = counterSessions();
    const { app, host } = await listenApp(sessions);
    const bootstrapToken = sessions.createBootstrapToken();

    const response = await app.inject({
      method: "GET",
      url: `/bootstrap?token=${bootstrapToken}`,
      headers: { host },
    });
    const setCookie = response.headers["set-cookie"];

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe("/");
    expect(setCookie).toEqual(expect.stringContaining("HttpOnly"));
    expect(setCookie).toEqual(expect.stringContaining("SameSite=Strict"));
    expect(response.body).not.toContain(bootstrapToken);

    const reused = await app.inject({
      method: "GET",
      url: `/bootstrap?token=${bootstrapToken}`,
      headers: { host },
    });
    expect(reused.statusCode).toBe(401);
  });

  test("rejects a missing or invalid session cookie and accepts a valid one", async () => {
    const sessions = counterSessions();
    const { app, host, origin } = await listenApp(sessions);
    const bootstrapToken = sessions.createBootstrapToken();
    const bootstrap = await app.inject({
      method: "GET",
      url: `/bootstrap?token=${bootstrapToken}`,
      headers: { host },
    });

    const missing = await app.inject({
      method: "GET",
      url: "/api/session-check",
      headers: { host, origin },
    });
    const invalid = await app.inject({
      method: "GET",
      url: "/api/session-check",
      headers: { host, origin, cookie: `${sessionCookieName}=invalid` },
    });
    const valid = await app.inject({
      method: "GET",
      url: "/api/session-check",
      headers: { host, origin, cookie: cookieFrom(bootstrap.headers["set-cookie"]) },
    });

    expect(missing.statusCode).toBe(401);
    expect(invalid.statusCode).toBe(401);
    expect(valid.json()).toEqual({ authenticated: true });
    expect(valid.headers["access-control-allow-origin"]).toBeUndefined();
  });

  test("uses only loopback and an operating-system-assigned port", () => {
    expect(serverListenOptions).toEqual({ host: "127.0.0.1", port: 0 });
  });
});

describe("Host and Origin policy", () => {
  const authenticated = async (): Promise<BoundApp & Readonly<{ cookie: string }>> => {
    const sessions = counterSessions();
    const bound = await listenApp(sessions);
    const bootstrap = await bound.app.inject({
      method: "GET",
      url: `/bootstrap?token=${sessions.createBootstrapToken()}`,
      headers: { host: bound.host },
    });
    return { ...bound, cookie: cookieFrom(bootstrap.headers["set-cookie"]) };
  };

  test("accepts a static GET with the bound Host and no Origin", async () => {
    const { app, host } = await listenApp(counterSessions());
    const response = await app.inject({ method: "GET", url: "/", headers: { host } });
    expect(response.statusCode).toBe(200);
  });

  test.each([
    ["foreign Host", "example.test"],
    ["deceptive suffix", "127.0.0.1.attacker.test"],
    ["localhost alias", "localhost"],
    ["malformed Host", "127.0.0.1:1:2"],
  ])("rejects a %s before routing", async (_label, hostname) => {
    const { app, host } = await listenApp(counterSessions());
    const port = host.slice(host.lastIndexOf(":") + 1);
    const badHost = hostname.includes(":") ? hostname : `${hostname}:${port}`;
    const response = await app.inject({ method: "GET", url: "/", headers: { host: badHost } });
    expect(response.statusCode).toBe(403);
  });

  test("rejects the wrong port and a missing port", async () => {
    const { app, host } = await listenApp(counterSessions());
    const port = Number(host.slice(host.lastIndexOf(":") + 1));
    const wrongPort = await app.inject({
      method: "GET",
      url: "/",
      headers: { host: `127.0.0.1:${port === 65_535 ? port - 1 : port + 1}` },
    });
    const noPort = await app.inject({ method: "GET", url: "/", headers: { host: "127.0.0.1" } });
    expect(wrongPort.statusCode).toBe(403);
    expect(noPort.statusCode).toBe(403);
  });

  test("rejects a bootstrap exchange with a foreign Host and keeps the token unused", async () => {
    const sessions = counterSessions();
    const { app, host } = await listenApp(sessions);
    const token = sessions.createBootstrapToken();
    const foreign = await app.inject({
      method: "GET",
      url: `/bootstrap?token=${token}`,
      headers: { host: "attacker.test:80" },
    });
    expect(foreign.statusCode).toBe(403);
    expect(foreign.headers["set-cookie"]).toBeUndefined();
    const valid = await app.inject({
      method: "GET",
      url: `/bootstrap?token=${token}`,
      headers: { host },
    });
    expect(valid.statusCode).toBe(302);
  });

  test("accepts an API request with the cookie and exact Origin", async () => {
    const { app, host, origin, cookie } = await authenticated();
    const response = await app.inject({
      method: "GET",
      url: "/api/session-check",
      headers: { host, origin, cookie },
    });
    expect(response.statusCode).toBe(200);
  });

  test("accepts an API request with the cookie and Sec-Fetch-Site same-origin", async () => {
    const { app, host, cookie } = await authenticated();
    const response = await app.inject({
      method: "GET",
      url: "/api/session-check",
      headers: { host, cookie, "sec-fetch-site": "same-origin" },
    });
    expect(response.statusCode).toBe(200);
  });

  test("rejects an API request with the cookie but no same-origin signal", async () => {
    const { app, host, cookie } = await authenticated();
    const response = await app.inject({
      method: "GET",
      url: "/api/session-check",
      headers: { host, cookie },
    });
    expect(response.statusCode).toBe(403);
    expect(response.body).not.toContain("authenticated");
  });

  test.each([
    ["foreign Origin", (host: string) => `http://attacker.test:${host.slice(host.lastIndexOf(":") + 1)}`],
    ["wrong scheme", (host: string) => `https://${host}`],
    [
      "wrong port",
      (host: string) => {
        const port = Number(host.slice(host.lastIndexOf(":") + 1));
        return `http://127.0.0.1:${port === 65_535 ? port - 1 : port + 1}`;
      },
    ],
  ])("rejects a %s on an authenticated API request", async (_label, makeOrigin) => {
    const { app, host, cookie } = await authenticated();
    const response = await app.inject({
      method: "GET",
      url: "/api/session-check",
      headers: { host, cookie, origin: makeOrigin(host) },
    });
    expect(response.statusCode).toBe(403);
    expect(response.body).not.toContain("authenticated");
  });

  test("fails closed when the app is not bound to a socket", async () => {
    const app = await createApp(counterSessions());
    openApps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/",
      headers: { host: "127.0.0.1:49152" },
    });
    expect(response.statusCode).toBe(403);
  });
});
