import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import type { FastifyInstance } from "fastify";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createApp } from "./app.js";
import { authorityFromAddress } from "./requestPolicy.js";
import { createSessionManager } from "./session.js";
import { serverListenOptions } from "./start.js";
import { defaultStaticRoot, isSpaRoute } from "./static.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const indexHtml = '<!doctype html><html><body><div id="root"></div></body></html>\n';

let sandbox: string;
let app: FastifyInstance;
let host: string;

beforeEach(async () => {
  sandbox = await mkdtemp(join(tmpdir(), "aws-diagrammer-static-"));
  const root = join(sandbox, "dist");
  await mkdir(join(root, "assets"), { recursive: true });
  await writeFile(join(root, "index.html"), indexHtml);
  await writeFile(join(root, "assets", "app.js"), "console.log('local');\n");
  await writeFile(join(root, ".env"), "HIDDEN=1\n");
  await writeFile(join(sandbox, "secret.txt"), "outside the static root\n");

  app = await createApp(createSessionManager(), { staticRoot: root });
  await app.listen({ ...serverListenOptions });
  const authority = authorityFromAddress(app.server.address());
  if (authority === undefined) {
    throw new Error("server did not bind");
  }
  host = authority;
});

afterEach(async () => {
  await app.close();
  await rm(sandbox, { recursive: true, force: true });
});

describe("static frontend", () => {
  test("serves the local index and a local static asset", async () => {
    const index = await app.inject({ method: "GET", url: "/", headers: { host } });
    const asset = await app.inject({ method: "GET", url: "/assets/app.js", headers: { host } });

    expect(index.statusCode).toBe(200);
    expect(index.body).toBe(indexHtml);
    expect(asset.statusCode).toBe(200);
    expect(asset.body).toContain("local");
  });

  test("returns the SPA shell for a client route", async () => {
    const response = await app.inject({ method: "GET", url: "/scans/latest?tab=1", headers: { host } });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.body).toBe(indexHtml);
  });

  test("returns 404 for a missing asset instead of the SPA shell", async () => {
    const response = await app.inject({ method: "GET", url: "/assets/missing.js", headers: { host } });
    expect(response.statusCode).toBe(404);
  });

  test("does not use SPA fallback for an unknown API route", async () => {
    const unauthenticated = await app.inject({
      method: "GET",
      url: "/api/unknown",
      headers: { host, "sec-fetch-site": "same-origin" },
    });
    expect(unauthenticated.statusCode).toBe(401);
    expect(unauthenticated.body).not.toContain("<html");
    expect(isSpaRoute("GET", "/api/unknown")).toBe(false);
  });

  test("keeps the Host policy in front of static files", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/",
      headers: { host: "attacker.test:80" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.body).not.toContain("root");
  });

  test.each([
    "/../secret.txt",
    "/..%2fsecret.txt",
    "/assets/..%2f..%2fsecret.txt",
    "/%2e%2e/secret.txt",
    "/.env",
  ])("rejects path traversal and dotfiles: %s", async (url) => {
    const response = await app.inject({ method: "GET", url, headers: { host } });
    expect(response.body).not.toContain("outside the static root");
    expect(response.body).not.toContain("HIDDEN");
    expect(response.statusCode).not.toBe(200);
  });
});

describe("runtime HTML", () => {
  test("defaults to the frontend build directory", () => {
    expect(defaultStaticRoot).toBe(join(repositoryRoot, "frontend", "dist"));
  });

  test("contains no CDN, telemetry, remote-font, or update-check URL", async () => {
    const html = await readFile(join(repositoryRoot, "frontend", "index.html"), "utf8");
    expect(html).not.toMatch(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/iu);
  });
});
