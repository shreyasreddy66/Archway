import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { ScanCache } from "../../cache/scanCache.js";

const regionPattern = /^[a-z]{2}(?:-iso[a-z]?|-gov)?-[a-z]+-[0-9]+$/u;

/** `?accountId=<12 digits>&regions=<comma-separated region names>`. */
export const scanKeyQuerySchema = z
  .object({
    accountId: z.string().regex(/^[0-9]{12}$/u),
    regions: z
      .string()
      .transform((value) => value.split(","))
      .pipe(z.array(z.string().regex(regionPattern)).min(1).max(64)),
  })
  .strict();

/**
 * Cache reads for the frontend. A miss is a normal 200 response; corrupt
 * entries are quarantined by the cache and surfaced as warnings.
 */
export const registerScanCacheRoutes = (app: FastifyInstance, cache: ScanCache): void => {
  app.get("/api/scans/latest", async (request, reply) => {
    const query = scanKeyQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "Invalid scan request" });
    }
    try {
      const { scan, warnings } = await cache.readLatestValidScan(query.data.accountId, query.data.regions);
      return scan === undefined ? { status: "miss", warnings } : { status: "hit", scan, warnings };
    } catch {
      return reply.code(500).send({ error: "Unable to read the scan cache" });
    }
  });

  app.get("/api/scans", async (request, reply) => {
    const query = scanKeyQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "Invalid scan request" });
    }
    try {
      return { scans: await cache.listScanSummaries(query.data.accountId, query.data.regions) };
    } catch {
      return reply.code(500).send({ error: "Unable to read the scan cache" });
    }
  });
};
