import { describe, expect, test } from "@jest/globals";

import { edgeKindSchema, edgeSchema } from "./edge.js";

const edgeKinds = [
  "route",
  "peering",
  "tgw-attachment",
  "lb-target",
  "endpoint",
  "subnet-attachment",
  "connects-to",
] as const;

describe("edgeSchema", () => {
  test.each(edgeKinds)("parses the %s edge kind", (kind) => {
    expect(
      edgeSchema.parse({
        source: "source-node",
        target: "target-node",
        kind,
        origin: kind === "connects-to" ? "declared" : "discovered",
        label: "relationship",
      }).kind,
    ).toBe(kind);
  });

  test("keeps the schema enum synchronized with the expected kinds", () => {
    expect(edgeKindSchema.options).toEqual(edgeKinds);
  });

  test.each([
    { source: "", target: "target", kind: "route", origin: "discovered" },
    { source: "source", target: "", kind: "route", origin: "discovered" },
    { source: "source", target: "target", kind: "flow", origin: "discovered" },
    { source: "source", target: "target", kind: "route", origin: "guessed" },
  ])("rejects invalid endpoints, kinds, or origins", (candidate) => {
    expect(edgeSchema.safeParse(candidate).success).toBe(false);
  });

  test("rejects empty labels and unknown fields", () => {
    expect(
      edgeSchema.safeParse({
        source: "source",
        target: "target",
        kind: "route",
        origin: "discovered",
        label: " ",
      }).success,
    ).toBe(false);
    expect(
      edgeSchema.safeParse({
        source: "source",
        target: "target",
        kind: "route",
        origin: "discovered",
        extra: true,
      }).success,
    ).toBe(false);
  });
});
