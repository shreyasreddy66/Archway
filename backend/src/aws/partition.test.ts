import { describe, expect, test } from "@jest/globals";

import { derivePartitionFromCallerArn } from "./partition.js";

describe("derivePartitionFromCallerArn", () => {
  test.each([
    ["arn:aws:iam::111122223333:user/example", "aws"],
    [
      "arn:aws-us-gov:sts::111122223333:assumed-role/Example/session",
      "aws-us-gov",
    ],
    ["arn:aws-iso:sts::111122223333:federated-user/example", "aws-iso"],
    ["arn:aws-iso-b:iam::111122223333:root", "aws-iso-b"],
  ])("derives %s", (arn, expectedPartition) => {
    expect(derivePartitionFromCallerArn(arn)).toBe(expectedPartition);
  });

  test.each([
    "not-an-arn",
    "arn:aws-cn:iam::111122223333:user/example",
    "arn:aws:ec2:us-east-1:111122223333:instance/i-example",
    "arn:aws:iam::not-an-account:user/example",
    "arn:aws:iam::111122223333:",
  ])("rejects malformed or unsupported caller ARN %s", (arn) => {
    expect(() => derivePartitionFromCallerArn(arn)).toThrow(
      "invalid or unsupported caller ARN",
    );
  });
});
