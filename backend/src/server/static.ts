import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

/** `frontend/dist`, resolved from either `backend/src/server` or `backend/dist/server`. */
export const defaultStaticRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../frontend/dist",
);

const isApiPath = (path: string): boolean => path === "/api" || path.startsWith("/api/");

/** Client routes have no file extension in their last segment; assets do. */
export const isSpaRoute = (method: string, path: string): boolean =>
  (method === "GET" || method === "HEAD") &&
  !isApiPath(path) &&
  !(path.split("/").at(-1) ?? "").includes(".");

/**
 * Serves the prebuilt frontend from `root` with an SPA fallback to
 * `index.html`. Runs behind the app's Host/Origin and session hooks.
 */
export const registerStaticFrontend = async (app: FastifyInstance, root: string): Promise<void> => {
  await app.register(fastifyStatic, {
    root,
    index: ["index.html"],
    wildcard: true,
    dotfiles: "deny",
  });

  app.setNotFoundHandler(async (request, reply) => {
    const path = request.url.split("?", 1)[0] ?? "";
    if (isSpaRoute(request.method, path)) {
      const shell = await readFile(join(root, "index.html"));
      return reply.type("text/html; charset=utf-8").send(shell);
    }
    return reply.code(404).send({ error: "Not Found" });
  });
};
