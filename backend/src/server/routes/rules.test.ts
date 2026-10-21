import { afterEach, describe, expect, test } from "@jest/globals";
import type { RulesResponse } from "@aws-diagrammer/shared";
import type { FastifyInstance } from "fastify";

import { bundledExampleRulesPath, loadRules } from "../../rules/rulesFile.js";
import { startAuthenticatedApp } from "../test/authenticatedApp.js";
import type { RulesRouteDependencies } from "./rules.js";

let apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps = [];
});

const start = async (rules: RulesRouteDependencies) => {
  const started = await startAuthenticatedApp({ rules });
  apps.push(started.app);
  return started;
};

const example = (): Promise<RulesResponse> =>
  loadRules({ userPath: "missing/tag-rules.yaml", examplePath: bundledExampleRulesPath });

describe("rules route", () => {
  test("serves the active rules file", async () => {
    const { app, headers } = await start({ loadRules: example });
    const response = await app.inject({ method: "GET", url: "/api/rules", headers });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok", source: "example" });
  });

  test("requires the session cookie", async () => {
    const { app, headers } = await start({ loadRules: example });
    const response = await app.inject({
      method: "GET",
      url: "/api/rules",
      headers: { host: headers.host, origin: headers.origin },
    });
    expect(response.statusCode).toBe(401);
  });

  test("rejects a foreign Origin", async () => {
    const { app, headers } = await start({ loadRules: example });
    const response = await app.inject({
      method: "GET",
      url: "/api/rules",
      headers: { ...headers, origin: "http://evil.example" },
    });
    expect(response.statusCode).toBe(403);
  });

  test("a read failure becomes a sanitized 500", async () => {
    const { app, headers } = await start({
      loadRules: () => Promise.reject(new Error("EACCES: C:\\Users\\secret\\tag-rules.yaml")),
    });
    const response = await app.inject({ method: "GET", url: "/api/rules", headers });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("secret");
  });

  test("passes a valid account ID through and rejects malformed queries", async () => {
    const seen: Array<string | undefined> = [];
    const { app, headers } = await start({
      loadRules: (accountId) => {
        seen.push(accountId);
        return example();
      },
    });
    expect((await app.inject({ method: "GET", url: "/api/rules?accountId=111122223333", headers })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/rules?accountId=../x", headers })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/api/rules?other=1", headers })).statusCode).toBe(400);
    expect(seen).toEqual(["111122223333"]);
  });

  test("stores a per-account choice and rejects unknown files and bad IDs", async () => {
    const chosen: string[] = [];
    const { app, headers } = await start({
      loadRules: example,
      chooseRules: (accountId, id) => {
        chosen.push(`${accountId}=${id}`);
        return Promise.resolve(id === "tag-rules.acme.yaml");
      },
    });
    const put = (url: string, body: unknown) =>
      app.inject({ method: "PUT", url, headers: { ...headers, "content-type": "application/json" }, payload: JSON.stringify(body) });
    const ok = await put("/api/accounts/111122223333/rules", { id: "tag-rules.acme.yaml" });
    expect([ok.statusCode, ok.json()]).toEqual([200, { accountId: "111122223333", id: "tag-rules.acme.yaml" }]);
    expect((await put("/api/accounts/111122223333/rules", { id: "missing.yaml" })).statusCode).toBe(400);
    expect((await put("/api/accounts/111122223333/rules", { id: "../tag-rules.yaml" })).statusCode).toBe(400);
    expect((await put("/api/accounts/1234/rules", { id: "tag-rules.acme.yaml" })).statusCode).toBe(400);
    expect((await put("/api/accounts/111122223333/rules", { id: "a.yaml", path: "/etc" })).statusCode).toBe(400);
    expect(chosen).toEqual(["111122223333=tag-rules.acme.yaml", "111122223333=missing.yaml"]);
  });
});
