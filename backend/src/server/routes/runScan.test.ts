import { afterEach, describe, expect, test } from "@jest/globals";
import type { FastifyInstance } from "fastify";

import type { ScanJob, ScanJobs, ScanRequest } from "../../scan/runScan.js";
import { startAuthenticatedApp } from "../test/authenticatedApp.js";
import { externalIdHeader } from "./identity.js";

const jobId = "00000000-0000-4000-8000-000000000042";
const body = { accountId: "111122223333", regions: ["us-gov-west-1", "us-gov-east-1"], profile: "gov" };
const runningJob: ScanJob = {
  jobId,
  status: "running",
  accountId: "111122223333",
  regions: ["us-gov-east-1", "us-gov-west-1"],
  regionProgress: [
    { region: "us-gov-east-1", status: "completed" },
    { region: "us-gov-west-1", status: "running" },
  ],
  warnings: [{ service: "ec2", region: "us-gov-east-1", code: "access-denied", message: "DescribeVpcs was denied" }],
};

let apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps = [];
});

const fakeJobs = (duplicate = false) => {
  const started: ScanRequest[] = [];
  const jobs: ScanJobs = {
    start: (request) => {
      started.push(request);
      return { jobId, duplicate };
    },
    get: (id) => (id === jobId ? runningJob : undefined),
    settled: () => Promise.resolve(runningJob),
  };
  return { jobs, started };
};

const start = async (jobs: ScanJobs) => {
  const started = await startAuthenticatedApp({ scanJobs: jobs });
  apps.push(started.app);
  return started;
};

describe("scan job routes", () => {
  test("POST returns a jobId and GET reports status, progress, and warnings", async () => {
    const { jobs, started } = fakeJobs();
    const { app, headers } = await start(jobs);

    const post = await app.inject({
      method: "POST",
      url: "/api/scans",
      headers: { ...headers, [externalIdHeader]: "fixture-external-id" },
      payload: body,
    });
    const get = await app.inject({ method: "GET", url: `/api/scans/${jobId}`, headers });

    expect(post.statusCode).toBe(202);
    expect(post.json()).toEqual({ jobId });
    expect(started).toEqual([{ ...body, externalId: "fixture-external-id" }]);
    expect(get.json()).toEqual(runningJob);
    expect(`${post.body}${get.body}`).not.toContain("fixture-external-id");
  });

  test("returns 409 with the existing jobId for a duplicate target", async () => {
    const { app, headers } = await start(fakeJobs(true).jobs);
    const response = await app.inject({ method: "POST", url: "/api/scans", headers, payload: body });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ jobId });
  });

  test.each([
    ["missing account", { regions: ["us-gov-west-1"] }],
    ["bad account", { ...body, accountId: "12" }],
    ["no regions", { ...body, regions: [] }],
    ["bad region", { ...body, regions: ["../x"] }],
    ["bad role", { ...body, roleArn: "arn:aws:s3:::bucket" }],
    ["external ID in body", { ...body, externalId: "fixture-external-id" }],
    ["credential field", { ...body, secretAccessKey: "x" }],
  ])("validates every request field: %s", async (_label, payload) => {
    const { jobs, started } = fakeJobs();
    const { app, headers } = await start(jobs);
    const response = await app.inject({ method: "POST", url: "/api/scans", headers, payload });

    expect(response.statusCode).toBe(400);
    expect(started).toEqual([]);
  });

  test("validates the job ID and reports unknown jobs", async () => {
    const { app, headers } = await start(fakeJobs().jobs);

    expect((await app.inject({ method: "GET", url: "/api/scans/not-a-uuid", headers })).statusCode).toBe(400);
    expect(
      (await app.inject({ method: "GET", url: "/api/scans/00000000-0000-4000-8000-000000000099", headers }))
        .statusCode,
    ).toBe(404);
  });

  test("exposes no cancellation route", async () => {
    const { app, headers } = await start(fakeJobs().jobs);

    for (const method of ["DELETE", "PUT", "PATCH"] as const) {
      const response = await app.inject({ method, url: `/api/scans/${jobId}`, headers });
      expect(response.statusCode).toBe(404);
    }
    expect((await app.inject({ method: "POST", url: `/api/scans/${jobId}/cancel`, headers })).statusCode).toBe(404);
  });

  test("requires token and Host/Origin checks", async () => {
    const { jobs, started } = fakeJobs();
    const { app, headers } = await start(jobs);
    const post = { method: "POST" as const, url: "/api/scans", payload: body };

    expect((await app.inject({ ...post, headers: { ...headers, cookie: "" } })).statusCode).toBe(401);
    expect((await app.inject({ ...post, headers: { host: headers.host, cookie: headers.cookie } })).statusCode).toBe(403);
    expect((await app.inject({ ...post, headers: { ...headers, origin: "http://attacker.test" } })).statusCode).toBe(403);
    expect(
      (await app.inject({ method: "GET", url: `/api/scans/${jobId}`, headers: { ...headers, host: "attacker.test:80" } }))
        .statusCode,
    ).toBe(403);
    expect(started).toEqual([]);
  });
});
