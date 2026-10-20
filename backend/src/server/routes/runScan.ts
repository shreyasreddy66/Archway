import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { ScanJobs } from "../../scan/runScan.js";
import { externalIdHeader } from "./identity.js";

const regionPattern = /^[a-z]{2}(?:-iso[a-z]?|-gov)?-[a-z]+-[0-9]+$/u;

export const startScanBodySchema = z
  .object({
    accountId: z.string().regex(/^[0-9]{12}$/u),
    regions: z.array(z.string().regex(regionPattern)).min(1).max(64),
    profile: z.string().trim().min(1).max(128).optional(),
    roleArn: z
      .string()
      .regex(/^arn:(?:aws|aws-us-gov|aws-iso|aws-iso-b):iam::[0-9]{12}:role\/[\w+=,.@/-]{1,512}$/u)
      .optional(),
  })
  .strict();

const externalIdSchema = z
  .string()
  .regex(/^[\w+=,.@:/-]{2,1224}$/u)
  .optional();

const jobParamsSchema = z.object({ jobId: z.uuid() }).strict();

/** `POST /api/scans` starts a job; `GET /api/scans/:jobId` polls it. No cancellation. */
export const registerRunScanRoutes = (app: FastifyInstance, jobs: ScanJobs): void => {
  app.post("/api/scans", async (request, reply) => {
    const body = startScanBodySchema.safeParse(request.body);
    const externalId = externalIdSchema.safeParse(request.headers[externalIdHeader]);
    if (!body.success || !externalId.success) {
      return reply.code(400).send({ error: "Invalid scan request" });
    }
    const { jobId, duplicate } = jobs.start({ ...body.data, externalId: externalId.data });
    return reply.code(duplicate ? 409 : 202).send({ jobId });
  });

  app.get("/api/scans/:jobId", async (request, reply) => {
    const params = jobParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "Invalid job ID" });
    }
    const job = jobs.get(params.data.jobId);
    return job === undefined ? reply.code(404).send({ error: "Unknown scan job" }) : job;
  });
};
