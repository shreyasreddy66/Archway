import { parse } from "yaml";
import { z } from "zod";

const nonEmptyStringSchema = z.string().trim().min(1);
const uniqueStringsSchema = z
  .array(nonEmptyStringSchema)
  .min(1)
  .refine((values) => new Set(values).size === values.length, {
    message: "values must be unique",
  });

const requiredTypesRuleSchema = z
  .object({
    types: uniqueStringsSchema,
    required: uniqueStringsSchema,
  })
  .strict();

const allowedValuesRuleSchema = z
  .object({
    key: nonEmptyStringSchema,
    allowed: uniqueStringsSchema,
  })
  .strict();

export const rulesConfigSchema = z
  .object({
    system: z
      .object({
        name: nonEmptyStringSchema,
        tagPrefix: nonEmptyStringSchema,
        subsystemSuffix: nonEmptyStringSchema,
        connectsToSuffix: nonEmptyStringSchema,
        connectsToDelimiter: nonEmptyStringSchema,
      })
      .strict(),
    markings: z
      .object({
        enabled: z.boolean(),
        text: nonEmptyStringSchema,
        color: z.string().regex(/^#[0-9a-f]{6}$/iu),
      })
      .strict(),
    defaults: z
      .object({
        required: uniqueStringsSchema,
      })
      .strict(),
    rules: z.array(z.union([requiredTypesRuleSchema, allowedValuesRuleSchema])),
    exempt: z
      .object({
        types: z
          .array(nonEmptyStringSchema)
          .refine((values) => new Set(values).size === values.length, {
            message: "values must be unique",
          }),
      })
      .strict(),
  })
  .strict();

export type RulesConfig = z.infer<typeof rulesConfigSchema>;

export const parseRulesConfigYaml = (source: string): RulesConfig =>
  rulesConfigSchema.parse(parse(source));

export const deriveTagKeys = (
  config: RulesConfig,
): Readonly<{ connectsTo: string; subsystem: string }> => ({
  connectsTo: `${config.system.tagPrefix}.${config.system.connectsToSuffix}`,
  subsystem: `${config.system.tagPrefix}.${config.system.subsystemSuffix}`,
});

export const expandRequiredTagKey = (
  key: string,
  tagPrefix: string,
): string => key.replaceAll("{prefix}", tagPrefix);

export const isConnectsToTagKey = (
  key: string,
  config: RulesConfig,
): boolean => {
  const { connectsTo } = deriveTagKeys(config);
  if (key === connectsTo) {
    return true;
  }
  const numberedSuffix = key.slice(connectsTo.length + 1);
  return (
    key.startsWith(`${connectsTo}.`) &&
    /^(?:[2-9]|[1-9][0-9]+)$/u.test(numberedSuffix)
  );
};

export const rulesSourceSchema = z.enum(["user", "example"]);

/** `GET /api/rules`: the active rules file, or a sanitized reason it is unusable. */
export const rulesResponseSchema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("ok"),
      source: rulesSourceSchema,
      fileName: nonEmptyStringSchema,
      rules: rulesConfigSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal("invalid"),
      source: rulesSourceSchema,
      fileName: nonEmptyStringSchema,
      error: nonEmptyStringSchema,
    })
    .strict(),
]);

export type RulesSource = z.infer<typeof rulesSourceSchema>;

/** File names a rules file may have; IDs are file names, never paths (decision E1). */
export const rulesFileIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.ya?ml$/u);

/** `GET /api/rules/files`: every rules file the app can use, valid or not. */
export const rulesFileEntrySchema = z
  .object({
    id: rulesFileIdSchema,
    fileName: rulesFileIdSchema,
    source: rulesSourceSchema,
    status: z.enum(["ok", "invalid"]),
    systemName: nonEmptyStringSchema.optional(),
    tagPrefix: nonEmptyStringSchema.optional(),
    error: nonEmptyStringSchema.optional(),
  })
  .strict();

export const rulesFilesResponseSchema = z.object({ files: z.array(rulesFileEntrySchema) }).strict();

export type RulesFileEntry = z.infer<typeof rulesFileEntrySchema>;
export type RulesResponse = z.infer<typeof rulesResponseSchema>;
