import { isConnectsToTagKey, type RulesConfig } from "../schema/rulesConfig.js";

/** Type prefixes a ConnectsTo reference may carry (spec, "Declared dependencies"). */
export const referenceTypes = ["ec2", "rds", "s3", "efs", "elb"] as const;
export type ReferenceType = (typeof referenceTypes)[number];

export type ConnectsToReference = Readonly<{
  /** The reference as written, prefix included; used for display and stub IDs. */
  text: string;
  /** The name, ID, or ARN being referenced, without its type prefix. */
  value: string;
  type?: ReferenceType;
}>;

export type ParsedConnectsTo = Readonly<{
  references: readonly ConnectsToReference[];
  /** Parts that could not form a reference, such as a lone trailing type prefix. */
  malformed: readonly string[];
}>;

const isReferenceType = (value: string): value is ReferenceType =>
  (referenceTypes as readonly string[]).includes(value);

/** 1 for the base key, `n` for `<key>.<n>`; keys are read in this order. */
const keyOrder = (key: string, baseKey: string): number => (key === baseKey ? 1 : Number(key.slice(baseKey.length + 1)));

/**
 * ARN fields after `arn:` when the delimiter is `:` (decision D3a): partition,
 * service, region, account, and the resource, whose own colons depend on the
 * service.
 */
const arnFieldCount = (service: string | undefined): number => {
  switch (service) {
    case "autoscaling":
      return 7;
    case "rds":
    case "lambda":
    case "elasticache":
      return 6;
    default:
      return 5;
  }
};

const typed = (type: ReferenceType, value: string): ConnectsToReference => ({ text: `${type}:${value}`, value, type });

/** Splits one tag value into references, binding type prefixes and ARNs that the delimiter split apart. */
const splitValue = (value: string, delimiter: string): { references: ConnectsToReference[]; malformed: string[] } => {
  // Empty parts are kept until the loop so ARN fields (S3's empty region and account) stay aligned.
  const parts = value.split(delimiter).map((part) => part.trim());
  const references: ConnectsToReference[] = [];
  const malformed: string[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? "";
    if (part === "") {
      continue;
    }
    if (delimiter === ":" && part === "arn") {
      const fields = arnFieldCount(parts[index + 2]);
      const arnParts = parts.slice(index, index + 1 + fields);
      if (arnParts.length < 1 + fields) {
        malformed.push(arnParts.join(":"));
        break;
      }
      const arn = arnParts.join(":");
      references.push({ text: arn, value: arn });
      index += fields;
      continue;
    }
    if (isReferenceType(part) && delimiter === ":") {
      const nextIndex = parts.findIndex((candidate, at) => at > index && candidate !== "");
      const next = nextIndex === -1 ? undefined : parts[nextIndex];
      if (next === undefined) {
        malformed.push(part);
        break;
      }
      references.push(typed(part, next));
      index = nextIndex;
      continue;
    }
    const colon = part.indexOf(":");
    const head = colon === -1 ? "" : part.slice(0, colon);
    if (isReferenceType(head) && part.length > colon + 1) {
      references.push(typed(head, part.slice(colon + 1)));
      continue;
    }
    references.push({ text: part, value: part });
  }
  return { references, malformed };
};

/**
 * Reads every `<prefix>.ConnectsTo` and `<prefix>.ConnectsTo.<n>` tag in
 * numeric key order and returns the de-duplicated references, first seen first.
 */
export const parseConnectsTo = (tags: Readonly<Record<string, string>>, config: RulesConfig): ParsedConnectsTo => {
  const baseKey = `${config.system.tagPrefix}.${config.system.connectsToSuffix}`;
  const keys = Object.keys(tags)
    .filter((key) => isConnectsToTagKey(key, config))
    .sort((left, right) => keyOrder(left, baseKey) - keyOrder(right, baseKey));
  const seen = new Set<string>();
  const references: ConnectsToReference[] = [];
  const malformed: string[] = [];
  for (const key of keys) {
    const split = splitValue(tags[key] ?? "", config.system.connectsToDelimiter);
    malformed.push(...split.malformed);
    for (const reference of split.references) {
      if (!seen.has(reference.text)) {
        seen.add(reference.text);
        references.push(reference);
      }
    }
  }
  return { references, malformed };
};
