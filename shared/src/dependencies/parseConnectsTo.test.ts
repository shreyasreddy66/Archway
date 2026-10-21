import { describe, expect, test } from "@jest/globals";

import { rulesWith } from "../test/rulesFixture.js";
import { parseConnectsTo } from "./parseConnectsTo.js";

const rules = rulesWith();
const texts = (tags: Record<string, string>, config = rules): string[] =>
  parseConnectsTo(tags, config).references.map((reference) => reference.text);

describe("parseConnectsTo", () => {
  test("splits on the delimiter, trims, and drops empty parts", () => {
    expect(texts({ "Fixture.ConnectsTo": " web-01 : :portal-01:" })).toEqual(["web-01", "portal-01"]);
  });

  test("merges numbered keys in numeric order", () => {
    expect(
      texts({
        "Fixture.ConnectsTo.10": "ten",
        "Fixture.ConnectsTo.2": "two",
        "Fixture.ConnectsTo": "one",
        "Fixture.ConnectsTo.3": "three",
      }),
    ).toEqual(["one", "two", "three", "ten"]);
  });

  test("binds a type prefix to the following part when the delimiter is a colon (D3)", () => {
    const parsed = parseConnectsTo(
      { "Fixture.ConnectsTo": "egis-datastore-01:rds:egis-pg-rds:egis-server-objectstore" },
      rules,
    );
    expect(parsed.references).toEqual([
      { text: "egis-datastore-01", value: "egis-datastore-01" },
      { text: "rds:egis-pg-rds", value: "egis-pg-rds", type: "rds" },
      { text: "egis-server-objectstore", value: "egis-server-objectstore" },
    ]);
    expect(texts({ "Fixture.ConnectsTo": "rds:rds" })).toEqual(["rds:rds"]);
  });

  test("reads prefixed parts with another delimiter", () => {
    const parsed = parseConnectsTo({ "Fixture.ConnectsTo": "s3:content, web-01" }, rulesWith("Fixture", ","));
    expect(parsed.references).toEqual([
      { text: "s3:content", value: "content", type: "s3" },
      { text: "web-01", value: "web-01" },
    ]);
  });

  test("reports a lone trailing type prefix as malformed", () => {
    expect(parseConnectsTo({ "Fixture.ConnectsTo": "web-01:elb" }, rules)).toEqual({
      references: [{ text: "web-01", value: "web-01" }],
      malformed: ["elb"],
    });
  });

  test("keeps colon-split ARNs whole, including S3's empty fields (D3a)", () => {
    expect(
      texts({
        "Fixture.ConnectsTo":
          "arn:aws-us-gov:s3:::content:arn:aws-us-gov:rds:us-gov-west-1:111122223333:db:egis-pg-rds:arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-fixture-web-01",
      }),
    ).toEqual([
      "arn:aws-us-gov:s3:::content",
      "arn:aws-us-gov:rds:us-gov-west-1:111122223333:db:egis-pg-rds",
      "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-fixture-web-01",
    ]);
    expect(parseConnectsTo({ "Fixture.ConnectsTo": "arn:aws:ec2" }, rules).malformed).toEqual(["arn:aws:ec2"]);
  });

  test("de-duplicates while keeping first-seen order", () => {
    expect(texts({ "Fixture.ConnectsTo": "b:a:b", "Fixture.ConnectsTo.2": "a:c" })).toEqual(["b", "a", "c"]);
  });

  test("ignores other prefixes, non-numbered suffixes, and does not cap value length", () => {
    const long = "x".repeat(300);
    expect(
      texts({
        "Other.ConnectsTo": "elsewhere",
        "Fixture.ConnectsTo.extra": "nope",
        "Fixture.ConnectsTo.1": "nope",
        "Fixture.ConnectsTo": long,
      }),
    ).toEqual([long]);
  });

  test("returns nothing without ConnectsTo tags", () => {
    expect(parseConnectsTo({ Name: "web-01" }, rules)).toEqual({ references: [], malformed: [] });
  });
});
