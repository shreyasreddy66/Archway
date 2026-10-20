import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import type { FastifyInstance } from "fastify";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readSavedTargets, writeSavedTargets } from "../../targets/targetStore.js";
import { startAuthenticatedApp } from "../test/authenticatedApp.js";
import type { TargetRouteDependencies } from "./targets.js";

let apps: FastifyInstance[] = [];
let sandbox: string;
let targetsPath: string;

beforeEach(async () => {
  sandbox = await mkdtemp(join(tmpdir(), "aws-diagrammer-targets-"));
  targetsPath = join(sandbox, "targets.json");
});

afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps = [];
  await rm(sandbox, { recursive: true, force: true });
});

const fileDependencies = (): TargetRouteDependencies => ({
  readTargets: () => readSavedTargets(targetsPath),
  writeTargets: (targets) => writeSavedTargets(targets, targetsPath),
});

const start = async (targets: TargetRouteDependencies = fileDependencies()) => {
  const started = await startAuthenticatedApp({ targets });
  apps.push(started.app);
  return started;
};

const target = {
  label: "GovCloud prod",
  profile: "gov",
  roleArn: "arn:aws-us-gov:iam::111122223333:role/ExampleRole",
};

describe("saved target routes", () => {
  test("lists an empty set and saves label, profile, and optional role ARN", async () => {
    const { app, headers } = await start();

    const empty = await app.inject({ method: "GET", url: "/api/targets", headers });
    expect(empty.json()).toEqual({ targets: [] });

    const saved = await app.inject({
      method: "PUT",
      url: "/api/targets",
      headers,
      payload: { targets: [target, { label: "Dev", profile: "dev" }] },
    });
    expect(saved.statusCode).toBe(200);

    const listed = await app.inject({ method: "GET", url: "/api/targets", headers });
    expect(listed.json()).toEqual({ targets: [target, { label: "Dev", profile: "dev" }] });
  });

  test.each([
    ["external ID", { ...target, externalId: "fixture-external-id" }],
    ["credential field", { ...target, secretAccessKey: "fixture-secret" }],
    ["malformed role ARN", { ...target, roleArn: "arn:aws:s3:::bucket" }],
    ["missing profile", { label: "x" }],
  ])("rejects a target with a %s and persists nothing", async (_label, invalid) => {
    const { app, headers } = await start();
    const response = await app.inject({
      method: "PUT",
      url: "/api/targets",
      headers,
      payload: { targets: [invalid] },
    });

    expect(response.statusCode).toBe(400);
    await expect(readFile(targetsPath, "utf8")).rejects.toThrow();
  });

  test("rejects unexpected top-level body fields", async () => {
    const { app, headers } = await start();
    const response = await app.inject({
      method: "PUT",
      url: "/api/targets",
      headers,
      payload: { targets: [target], externalId: "fixture-external-id" },
    });
    expect(response.statusCode).toBe(400);
  });

  test("requires the session cookie and Host/Origin checks for reads and writes", async () => {
    let writes = 0;
    const { app, headers } = await start({
      readTargets: () => Promise.resolve([]),
      writeTargets: () => {
        writes += 1;
        return Promise.resolve();
      },
    });
    const put = { method: "PUT" as const, url: "/api/targets", payload: { targets: [target] } };

    expect((await app.inject({ ...put, headers: { ...headers, cookie: "" } })).statusCode).toBe(401);
    expect((await app.inject({ ...put, headers: { host: headers.host, cookie: headers.cookie } })).statusCode).toBe(
      403,
    );
    expect(
      (await app.inject({ ...put, headers: { ...headers, origin: "http://attacker.test" } })).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: "GET", url: "/api/targets", headers: { ...headers, host: "attacker.test:80" } }))
        .statusCode,
    ).toBe(403);
    expect(writes).toBe(0);
  });

  test("returns sanitized errors when the store fails", async () => {
    const { app, headers } = await start({
      readTargets: () => Promise.reject(new Error("targets.json: unexpected token at secret")),
      writeTargets: () => Promise.reject(new Error("EACCES /home/user/.aws-diagrammer")),
    });

    const read = await app.inject({ method: "GET", url: "/api/targets", headers });
    const write = await app.inject({
      method: "PUT",
      url: "/api/targets",
      headers,
      payload: { targets: [target] },
    });

    expect(read.statusCode).toBe(500);
    expect(read.json()).toEqual({ error: "Unable to read saved targets" });
    expect(write.statusCode).toBe(500);
    expect(write.body).not.toContain("EACCES");
  });
});
