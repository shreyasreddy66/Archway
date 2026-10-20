import { describe, expect, test } from "@jest/globals";

import { createApp } from "./app.js";
import { createSessionManager, sessionCookieName } from "./session.js";
import { serverListenOptions } from "./start.js";

const cookieFrom = (setCookie: string | string[] | undefined): string => {
  const header = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return header?.split(";", 1)[0] ?? "";
};

describe("localhost server session", () => {
  test("creates distinct bootstrap and session tokens", () => {
    let nextToken = 0;
    const sessions = createSessionManager(() => `token-${++nextToken}`);
    const firstBootstrap = sessions.createBootstrapToken();
    const secondBootstrap = sessions.createBootstrapToken();
    const session = sessions.exchangeBootstrapToken(firstBootstrap);

    expect(firstBootstrap).not.toBe(secondBootstrap);
    expect(session).not.toBe(firstBootstrap);
    expect(sessions.isValidSession(session)).toBe(true);
  });

  test("exchanges a bootstrap token once for a strict HttpOnly cookie", async () => {
    let nextToken = 0;
    const sessions = createSessionManager(() => `token-${++nextToken}`);
    const app = await createApp(sessions);
    const bootstrapToken = sessions.createBootstrapToken();

    const response = await app.inject({
      method: "GET",
      url: `/bootstrap?token=${bootstrapToken}`,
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
    });
    expect(reused.statusCode).toBe(401);
    await app.close();
  });

  test("rejects a missing or invalid session cookie and accepts a valid one", async () => {
    let nextToken = 0;
    const sessions = createSessionManager(() => `token-${++nextToken}`);
    const app = await createApp(sessions);
    const bootstrapToken = sessions.createBootstrapToken();
    const bootstrap = await app.inject({
      method: "GET",
      url: `/bootstrap?token=${bootstrapToken}`,
    });

    const missing = await app.inject({ method: "GET", url: "/api/session-check" });
    const invalid = await app.inject({
      method: "GET",
      url: "/api/session-check",
      headers: { cookie: `${sessionCookieName}=invalid` },
    });
    const valid = await app.inject({
      method: "GET",
      url: "/api/session-check",
      headers: { cookie: cookieFrom(bootstrap.headers["set-cookie"]) },
    });

    expect(missing.statusCode).toBe(401);
    expect(invalid.statusCode).toBe(401);
    expect(valid.json()).toEqual({ authenticated: true });
    expect(valid.headers["access-control-allow-origin"]).toBeUndefined();
    await app.close();
  });

  test("uses only loopback and an operating-system-assigned port", () => {
    expect(serverListenOptions).toEqual({ host: "127.0.0.1", port: 0 });
  });
});
