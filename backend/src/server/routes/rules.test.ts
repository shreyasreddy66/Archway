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
});
