import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { supportedPartitionSchema, type SupportedAwsPartition } from "../../aws/partition.js";
import type { ProfileCatalog } from "../../aws/profiles.js";

export type ProfileRouteDependencies = Readonly<{
  discoverProfiles: () => Promise<ProfileCatalog>;
  regionCatalog: (partition: SupportedAwsPartition) => Promise<string[]>;
}>;

/** The only profile fields the browser ever receives. */
export const profileDtoSchema = z
  .object({
    name: z.string().min(1),
    kind: z.enum(["credential-process", "default", "role", "standard"]),
    region: z.string().min(1).optional(),
    supported: z.boolean(),
    unsupportedReason: z.string().min(1).optional(),
  })
  .strict();

export const profilesResponseSchema = z
  .object({
    usingEnvironmentCredentials: z.boolean(),
    profileSelectionEnabled: z.boolean(),
    profiles: z.array(profileDtoSchema),
  })
  .strict();

export type ProfilesResponse = z.infer<typeof profilesResponseSchema>;

/**
 * Builds the sanitized profile DTO. With credential environment variables
 * active, only that state is returned and profile selection is disabled.
 */
export const toProfilesResponse = (catalog: ProfileCatalog): ProfilesResponse =>
  profilesResponseSchema.parse(
    catalog.usingEnvironmentCredentials
      ? { usingEnvironmentCredentials: true, profileSelectionEnabled: false, profiles: [] }
      : {
          usingEnvironmentCredentials: false,
          profileSelectionEnabled: true,
          profiles: catalog.profiles.map((profile) => ({
            name: profile.name,
            kind: profile.kind,
            supported: profile.supported,
            ...(profile.region === undefined ? {} : { region: profile.region }),
            ...(profile.unsupportedReason === undefined
              ? {}
              : { unsupportedReason: profile.unsupportedReason }),
          })),
        },
  );

const regionsQuerySchema = z.object({ partition: supportedPartitionSchema }).strict();

export const registerProfileRoutes = (
  app: FastifyInstance,
  dependencies: ProfileRouteDependencies,
): void => {
  app.get("/api/profiles", async (_request, reply) => {
    try {
      return toProfilesResponse(await dependencies.discoverProfiles());
    } catch {
      return reply.code(500).send({ error: "Unable to read the AWS profile configuration" });
    }
  });

  app.get("/api/regions", async (request, reply) => {
    const query = regionsQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "Invalid region request" });
    }
    try {
      return { regions: await dependencies.regionCatalog(query.data.partition) };
    } catch {
      return reply.code(500).send({ error: "Unable to build the region catalog" });
    }
  });
};
