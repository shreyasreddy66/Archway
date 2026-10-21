import { describe, expect, test } from "@jest/globals";
import { z } from "zod";

import {
  collectCall,
  collectPages,
  definedAttrs,
  isoTimestamp,
  nameFrom,
  readTags,
  resourceArn,
  timestampSchema,
  warningFor,
} from "./collect.js";

const sdkError = (name: string): Error => Object.assign(new Error(`${name}: arn:secret request-id`), { name });

async function* pagesOf(...pages: unknown[]): AsyncGenerator<unknown> {
  for (const page of pages) {
    await Promise.resolve();
    if (page instanceof Error) {
      throw page;
    }
    yield page;
  }
}

describe("warningFor", () => {
  test.each([
    ["AccessDenied", "access-denied"],
    ["AccessDeniedException", "access-denied"],
    ["UnauthorizedOperation", "access-denied"],
    ["Throttling", "throttled"],
    ["ThrottlingException", "throttled"],
    ["RequestLimitExceeded", "throttled"],
    ["TooManyRequestsException", "throttled"],
    ["ZodError", "invalid-response"],
    ["InternalError", "region-failed"],
  ])("maps %s to %s for any service without the raw message", (name, code) => {
    const warning = warningFor("rds", "DescribeDBInstances", "us-gov-west-1", sdkError(name));

    expect(warning).toEqual({
      service: "rds",
      region: "us-gov-west-1",
      code,
      message: expect.stringContaining("DescribeDBInstances"),
    });
    expect(warning.message).not.toContain("arn:secret");
  });

  test("treats non-Error rejections as region failures", () => {
    expect(warningFor("s3", "ListBuckets", "us-gov-west-1", "boom").code).toBe("region-failed");
  });
});

describe("collectPages", () => {
  const itemsOf = (page: unknown): string[] => z.object({ Items: z.array(z.string()) }).parse(page).Items;

  test("returns every page's items in order", async () => {
    await expect(
      collectPages("x", "List", "r", pagesOf({ Items: ["a"] }, { Items: ["b", "c"] }), itemsOf),
    ).resolves.toEqual({ ok: true, items: ["a", "b", "c"] });
  });

  test("stops at the first failing page with a single warning", async () => {
    let read = 0;
    async function* counting(): AsyncGenerator<unknown> {
      read += 1;
      yield await Promise.resolve({ Items: ["a"] });
      read += 1;
      throw sdkError("AccessDenied");
    }
    const outcome = await collectPages("x", "List", "r", counting(), itemsOf);

    expect(outcome).toEqual({ ok: false, warning: expect.objectContaining({ code: "access-denied" }) });
    expect(read).toBe(2);
  });

  test("a malformed page becomes invalid-response", async () => {
    const outcome = await collectPages("x", "List", "r", pagesOf({ Items: [1] }), itemsOf);
    expect(outcome).toEqual({ ok: false, warning: expect.objectContaining({ code: "invalid-response" }) });
  });
});

describe("collectCall", () => {
  test("wraps one call's result or failure", async () => {
    await expect(collectCall("x", "Get", "r", () => Promise.resolve(7))).resolves.toEqual({ ok: true, items: [7] });
    await expect(collectCall("x", "Get", "r", () => Promise.reject(sdkError("ThrottlingException")))).resolves.toEqual({
      ok: false,
      warning: expect.objectContaining({ code: "throttled" }),
    });
  });
});

describe("shared normalization helpers", () => {
  const context = { partition: "aws-iso-b", accountId: "111122223333", region: "us-isob-east-1" } as const;

  test("builds ARNs from the confirmed partition, never a hard-coded one", () => {
    expect(resourceArn(context, "rds", "db:fixture-db")).toBe("arn:aws-iso-b:rds:us-isob-east-1:111122223333:db:fixture-db");
    expect(resourceArn(context, "s3", "fixture-bucket", "", "")).toBe("arn:aws-iso-b:s3:::fixture-bucket");
  });

  test("reads inline tags as known and a missing list as unknown", () => {
    expect(readTags([{ Key: "Name", Value: "x" }, { Value: "orphan" }])).toEqual({
      tags: { Name: "x" },
      tagReadState: "known",
    });
    expect(readTags(undefined)).toEqual({ tags: {}, tagReadState: "unknown" });
  });

  test("falls back to the resource ID for blank names and drops undefined attributes", () => {
    expect(nameFrom({ Name: "  " }, "id-1")).toBe("id-1");
    expect(definedAttrs({ a: "x", b: undefined, c: 3, d: false })).toEqual({ a: "x", c: 3, d: false });
  });
});

describe("isoTimestamp", () => {
  test("turns SDK Dates and fixture strings into ISO strings", () => {
    expect(isoTimestamp(new Date("2026-01-05T08:00:00Z"))).toBe("2026-01-05T08:00:00.000Z");
    expect(isoTimestamp("2026-01-05T08:00:00.000Z")).toBe("2026-01-05T08:00:00.000Z");
    expect(isoTimestamp(undefined)).toBeUndefined();
    expect(timestampSchema.parse(new Date(0))).toEqual(new Date(0));
  });
});
