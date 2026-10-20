import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { scanSchema, type Scan } from "@aws-diagrammer/shared";
import type { FastifyInstance } from "fastify";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createScanCache, quarantineSuffix, scanFileName, type ScanCache } from "../../cache/scanCache.js";
import { startAuthenticatedApp } from "../test/authenticatedApp.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const accountId = "111122223333";
const latestUrl = `/api/scans/latest?accountId=${accountId}&regions=us-gov-west-1`;

let apps: FastifyInstance[] = [];
let root: string;
let cache: ScanCache;
let baseScan: Scan;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "aws-diagrammer-scans-"));
  cache = createScanCache({ root });
  baseScan = scanSchema.parse(
    JSON.parse(await readFile(join(repositoryRoot, "fixtures/scans/minimal-network-scan.json"), "utf8")),
  );
});

afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps = [];
  await rm(root, { recursive: true, force: true });
});

const start = async () => {
  const started = await startAuthenticatedApp({ scanCache: cache });
  apps.push(started.app);
  return started;
};

const scanAt = (minute: number): Scan => ({
  ...baseScan,
  scanId: `00000000-0000-4000-8000-${String(minute).padStart(12, "0")}`,
  scannedAt: `2026-10-20T12:${String(minute).padStart(2, "0")}:00Z`,
});

const plantCorrupt = async (minute: number, contents: string): Promise<string> => {
  const directory = join(root, accountId, "us-gov-west-1");
  await mkdir(directory, { recursive: true });
  const path = join(directory, scanFileName(scanAt(minute)));
  await writeFile(path, contents);
  return path;
};

describe("GET /api/scans/latest", () => {
  test("returns the latest scan for an account and normalized region set", async () => {
    await cache.writeScan(scanAt(1));
    await cache.writeScan(scanAt(2));
    await cache.writeScan({ ...scanAt(3), regions: ["us-gov-west-1", "us-gov-east-1"] });
    const { app, headers } = await start();

    const single = await app.inject({ method: "GET", url: latestUrl, headers });
    const multi = await app.inject({
      method: "GET",
      url: `/api/scans/latest?accountId=${accountId}&regions=us-gov-west-1,us-gov-east-1,us-gov-west-1`,
      headers,
    });

    expect(single.json()).toEqual({ status: "hit", scan: scanAt(2), warnings: [] });
    expect(multi.json<{ scan: Scan }>().scan.scanId).toBe(scanAt(3).scanId);
  });

  test("returns a cache miss without treating it as a server failure", async () => {
    const { app, headers } = await start();
    const response = await app.inject({ method: "GET", url: latestUrl, headers });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "miss", warnings: [] });
  });

  test.each([
    "/api/scans/latest",
    `/api/scans/latest?accountId=1234&regions=us-gov-west-1`,
    `/api/scans/latest?accountId=${accountId}&regions=`,
    `/api/scans/latest?accountId=${accountId}&regions=../../etc`,
    `/api/scans/latest?accountId=${accountId}&regions=us-gov-west-1&extra=1`,
  ])("rejects invalid path/query input: %s", async (url) => {
    const { app, headers } = await start();
    expect((await app.inject({ method: "GET", url, headers })).statusCode).toBe(400);
  });

  test("quarantines corrupt or credential-shaped content and never returns it", async () => {
    await cache.writeScan(scanAt(1));
    const corrupt = await plantCorrupt(2, "{ not json");
    const [first, ...rest] = scanAt(3).graph.nodes;
    const leakyScan = {
      ...scanAt(3),
      graph: {
        nodes: first === undefined ? rest : [{ ...first, attrs: { SecretAccessKey: "fixture" } }, ...rest],
        edges: [],
      },
    };
    expect(scanSchema.safeParse(leakyScan).success).toBe(true);
    await plantCorrupt(3, JSON.stringify(leakyScan));
    const { app, headers } = await start();

    const response = await app.inject({ method: "GET", url: latestUrl, headers });
    const body = response.json<{ status: string; scan: Scan; warnings: Array<{ code: string }> }>();

    expect(body.status).toBe("hit");
    expect(body.scan.scanId).toBe(scanAt(1).scanId);
    expect(body.warnings.map((warning) => warning.code)).toEqual(["cache-corrupt", "cache-corrupt"]);
    expect(response.body).not.toContain("SecretAccessKey");
    const names = await readdir(dirname(corrupt));
    expect(names).toContain(`${scanFileName(scanAt(2))}${quarantineSuffix}`);
    expect(names).toContain(`${scanFileName(scanAt(3))}${quarantineSuffix}`);
  });

  test("requires token and Host/Origin checks", async () => {
    const { app, headers } = await start();

    expect((await app.inject({ method: "GET", url: latestUrl, headers: { ...headers, cookie: "" } })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: latestUrl, headers: { ...headers, origin: "http://attacker.test" } }))
        .statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: "GET", url: latestUrl, headers: { ...headers, host: "attacker.test:80" } }))
        .statusCode,
    ).toBe(403);
  });
});

describe("GET /api/scans", () => {
  test("lists cached scan metadata newest first", async () => {
    await cache.writeScan(scanAt(1));
    await cache.writeScan(scanAt(2));
    const { app, headers } = await start();
    const response = await app.inject({
      method: "GET",
      url: `/api/scans?accountId=${accountId}&regions=us-gov-west-1`,
      headers,
    });

    expect(response.json()).toEqual({
      scans: [
        { scanId: scanAt(2).scanId, scannedAt: "2026-10-20T12:02:00.000Z" },
        { scanId: scanAt(1).scanId, scannedAt: "2026-10-20T12:01:00.000Z" },
      ],
    });
  });
});
