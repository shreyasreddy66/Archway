import { afterEach, describe, expect, test } from "@jest/globals";
import type { FastifyInstance } from "fastify";

import { startAuthenticatedApp } from "../test/authenticatedApp.js";
import type { RulesFilesRouteDependencies } from "./rulesFiles.js";

let apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps = [];
});

const start = async (rulesFiles: RulesFilesRouteDependencies) => {
  const started = await startAuthenticatedApp({ rulesFiles });
  apps.push(started.app);
  return started;
};

const listing: RulesFilesRouteDependencies = {
  listRulesFiles: () =>
    Promise.resolve([
      { id: "tag-rules.example.yaml", fileName: "tag-rules.example.yaml", source: "example", status: "ok", systemName: "X", tagPrefix: "X" },
    ]),
};

describe("rules files route", () => {
  test("lists rules files", async () => {
    const { app, headers } = await start(listing);
    const response = await app.inject({ method: "GET", url: "/api/rules/files", headers });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ files: [expect.objectContaining({ id: "tag-rules.example.yaml" })] });
  });

  test("requires the session and the app's own Origin", async () => {
    const { app, headers } = await start(listing);
    const noCookie = await app.inject({ method: "GET", url: "/api/rules/files", headers: { host: headers.host, origin: headers.origin } });
    const foreign = await app.inject({ method: "GET", url: "/api/rules/files", headers: { ...headers, origin: "http://evil.example" } });
    expect([noCookie.statusCode, foreign.statusCode]).toEqual([401, 403]);
  });

  test("a listing failure is a sanitized 500", async () => {
    const { app, headers } = await start({ listRulesFiles: () => Promise.reject(new Error("EACCES C:\\Users\\secret")) });
    const response = await app.inject({ method: "GET", url: "/api/rules/files", headers });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("secret");
  });
});
