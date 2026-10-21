import type { AwsPartition, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

/** The confirmed identity scope every regional collector runs in. */
export type RegionContext = Readonly<{
  partition: AwsPartition;
  accountId: string;
  region: string;
}>;

/** `arn:<partition>:<service>:<region>:<account>:<resource>`; partition comes from identity. */
export const resourceArn = (
  context: RegionContext,
  service: string,
  resource: string,
  ownerId: string = context.accountId,
  region: string = context.region,
): string => `arn:${context.partition}:${service}:${region}:${ownerId}:${resource}`;

/** The `[{ Key, Value }]` tag list shape most AWS APIs return. */
export const tagsSchema = z.array(z.object({ Key: z.string().optional(), Value: z.string().optional() }));

export type TagList = z.infer<typeof tagsSchema>;

/**
 * Inline tags from a service response. A present list is authoritative; an
 * absent field is recorded as unknown so the Tagging API or fallback decides.
 */
export const readTags = (tags: TagList | undefined): Pick<Node, "tags" | "tagReadState"> =>
  tags === undefined
    ? { tags: {}, tagReadState: "unknown" }
    : {
        tags: Object.fromEntries(tags.flatMap(({ Key, Value }) => (Key === undefined ? [] : [[Key, Value ?? ""]]))),
        tagReadState: "known",
      };

export const nameFrom = (tags: Readonly<Record<string, string>>, fallback: string): string => {
  const name = tags.Name?.trim();
  return name === undefined || name === "" ? fallback : name;
};

type AttrValue =
  | string
  | number
  | boolean
  | readonly string[]
  | readonly Readonly<Record<string, string | number | boolean>>[];

export const definedAttrs = (attrs: Readonly<Record<string, AttrValue | undefined>>): Node["attrs"] =>
  Object.fromEntries(Object.entries(attrs).filter((entry): entry is [string, AttrValue] => entry[1] !== undefined));

/** Code-unit comparison: independent of locale. */
export const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const errorName = (error: unknown): string =>
  typeof error === "object" && error !== null && "name" in error && typeof error.name === "string"
    ? error.name
    : "";

const accessDeniedNames = new Set(["AccessDenied", "AccessDeniedException", "UnauthorizedOperation"]);
const throttlingNames = new Set([
  "Throttling",
  "ThrottlingException",
  "RequestLimitExceeded",
  "TooManyRequestsException",
]);

/** Maps an SDK failure to a sanitized warning (decision B6); the raw message is never kept. */
export const warningFor = (service: string, operation: string, region: string, error: unknown): ScanWarning => {
  const name = errorName(error);
  if (accessDeniedNames.has(name)) {
    return { service, region, code: "access-denied", message: `${operation} was denied` };
  }
  if (throttlingNames.has(name)) {
    return { service, region, code: "throttled", message: `${operation} was throttled after retries` };
  }
  if (name === "ZodError") {
    return { service, region, code: "invalid-response", message: `${operation} returned an unexpected response` };
  }
  return { service, region, code: "region-failed", message: `${operation} failed in ${region}` };
};

export type Outcome<T> = Readonly<{ ok: true; items: T[] } | { ok: false; warning: ScanWarning }>;

/** Drains a paginator into items, or one warning if any page fails or is malformed. */
export const collectPages = async <T>(
  service: string,
  operation: string,
  region: string,
  pages: AsyncIterable<unknown>,
  itemsOf: (page: unknown) => T[],
): Promise<Outcome<T>> => {
  try {
    const items: T[] = [];
    for await (const page of pages) {
      items.push(...itemsOf(page));
    }
    return { ok: true, items };
  } catch (error: unknown) {
    return { ok: false, warning: warningFor(service, operation, region, error) };
  }
};

/** Runs one call (not a paginator) and returns its items or a single warning. */
export const collectCall = async <T>(
  service: string,
  operation: string,
  region: string,
  call: () => Promise<T>,
): Promise<Outcome<T>> => {
  try {
    return { ok: true, items: [await call()] };
  } catch (error: unknown) {
    return { ok: false, warning: warningFor(service, operation, region, error) };
  }
};

/** SDK timestamps arrive as `Date`; recorded fixtures carry ISO strings. */
export const timestampSchema = z.union([z.date(), z.string()]).optional();

/** An SDK timestamp as an ISO string for `createdAt` attributes (decision E6). */
export const isoTimestamp = (value: Date | string | undefined): string | undefined =>
  value === undefined ? undefined : value instanceof Date ? value.toISOString() : value;
