import { describe, expect, test } from "@jest/globals";

import { nodeSchema } from "./node.js";

const minimalNode = {
  id: "arn:aws:ec2:us-east-1:111122223333:vpc/vpc-example",
  type: "ec2:vpc",
  name: "vpc-example",
  region: "us-east-1",
  tags: {},
  tagReadState: "known",
  attrs: {},
} as const;

describe("nodeSchema", () => {
  test("parses a minimal node and supplies empty attachments", () => {
    expect(nodeSchema.parse(minimalNode)).toEqual({
      ...minimalNode,
      attachments: [],
    });
  });

  test("parses every optional field and JSON-safe attributes", () => {
    const node = nodeSchema.parse({
      ...minimalNode,
      id: "arn:aws:ec2:us-east-1:111122223333:instance/i-example",
      type: "ec2:instance",
      name: "app-01",
      az: "us-east-1a",
      parentId: "subnet-example",
      attachments: ["subnet-a", "subnet-b"],
      groupId: "asg-example",
      tags: { Name: "app-01", Environment: "test" },
      tagReadState: "unknown",
      attrs: {
        active: true,
        cidrs: ["192.0.2.0/24"],
        count: 2,
        metadata: { engine: null },
      },
    });

    expect(node.attachments).toEqual(["subnet-a", "subnet-b"]);
    expect(node.attrs.metadata).toEqual({ engine: null });
  });

  test.each([
    [{ ...minimalNode, id: "" }, "id"],
    [{ ...minimalNode, type: "vpc" }, "type"],
    [{ ...minimalNode, name: " " }, "name"],
    [{ ...minimalNode, region: "" }, "region"],
    [{ ...minimalNode, tagReadState: "empty" }, "tagReadState"],
  ])("rejects malformed node field %s", (candidate, field) => {
    const result = nodeSchema.safeParse(candidate);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toContain(field);
    }
  });

  test("rejects duplicate attachments", () => {
    expect(
      nodeSchema.safeParse({
        ...minimalNode,
        attachments: ["subnet-a", "subnet-a"],
      }).success,
    ).toBe(false);
  });

  test("rejects non-JSON attribute values and unknown fields", () => {
    expect(
      nodeSchema.safeParse({ ...minimalNode, attrs: { bad: undefined } }).success,
    ).toBe(false);
    expect(nodeSchema.safeParse({ ...minimalNode, extra: true }).success).toBe(
      false,
    );
  });
});
