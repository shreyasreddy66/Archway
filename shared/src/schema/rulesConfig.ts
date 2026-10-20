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
