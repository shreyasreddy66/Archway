import { describe, expect, test } from "@jest/globals";
import type { Node } from "@aws-diagrammer/shared";

import { applyTags, type RegionTags } from "./tags.js";

const region = "us-gov-west-1";
const arn = (resource: string): string => `arn:aws-us-gov:ec2:${region}:111122223333:${resource}`;

const node = (id: string, overrides: Partial<Node> = {}): Node => ({
  id,
  type: "ec2:vpc",
  name: id,
  region,
  attachments: [],
  tags: {},
  tagReadState: "unknown",
  attrs: {},
  ...overrides,
});

const available = (entries: Array<[string, Record<string, string>]>): RegionTags => ({
  region,
  available: true,
  tagsByArn: new Map(entries),
});

describe("applyTags", () => {
  test("Tagging API tags win over inline tags and are key-sorted", () => {
    const [result] = applyTags(
      [node(arn("vpc/vpc-a"), { tags: { Name: "inline" }, tagReadState: "known" })],
      [available([[arn("vpc/vpc-a"), { Owner: "team", Name: "api" }]])],
    );
    expect(result?.tags).toEqual({ Name: "api", Owner: "team" });
    expect(Object.keys(result?.tags ?? {})).toEqual(["Name", "Owner"]);
    expect(result?.tagReadState).toBe("known");
  });

  test("keeps fallback tags when the API omits the resource", () => {
    const [result] = applyTags(
      [node(arn("vpc/vpc-a"), { tags: { Name: "inline" }, tagReadState: "known" })],
      [available([])],
    );
    expect(result).toMatchObject({ tags: { Name: "inline" }, tagReadState: "known" });
  });

  test("an omitted resource of a covered type is known to have no tags", () => {
    const [result] = applyTags([node(arn("vpc/vpc-a"))], [available([])]);
    expect(result).toMatchObject({ tags: {}, tagReadState: "known" });
  });

  test("an omitted resource of an uncovered type keeps its unknown state", () => {
    const [result] = applyTags([node(arn("autoScalingGroup/x"), { type: "autoscaling:group" })], [available([])]);
    expect(result?.tagReadState).toBe("unknown");
  });

  test("a denied or missing region leaves untagged resources unknown, not empty", () => {
    const denied: RegionTags = { region, available: false, tagsByArn: new Map() };
    const [deniedResult] = applyTags([node(arn("vpc/vpc-a"))], [denied]);
    const [missingResult] = applyTags([node(arn("vpc/vpc-a"))], []);

    expect(deniedResult?.tagReadState).toBe("unknown");
    expect(missingResult?.tagReadState).toBe("unknown");
  });

  test("matches by exact ARN and leaves containers and stubs unchanged", () => {
    const container = node("region:aws-us-gov:us-gov-west-1", { type: "container:region", tagReadState: "known" });
    const stub = node("external:aws-us-gov:us-gov-west-1:eni-x", { type: "external:network-interface" });
    const results = applyTags(
      [node(arn("vpc/vpc-ab")), container, stub],
      [available([[arn("vpc/vpc-a"), { Name: "prefix-match-must-not-apply" }]])],
    );

    expect(results[0]?.tags).toEqual({});
    expect(results[1]).toBe(container);
    expect(results[2]).toBe(stub);
  });

  test("is prefix-agnostic: any tag key passes through unchanged", () => {
    const [result] = applyTags(
      [node(arn("vpc/vpc-a"))],
      [available([[arn("vpc/vpc-a"), { "Other.Subsystem": "Maritime", "Other.ConnectsTo.2": "x" }]])],
    );
    expect(result?.tags).toEqual({ "Other.ConnectsTo.2": "x", "Other.Subsystem": "Maritime" });
  });
});
