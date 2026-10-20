import { z } from "zod";

export const supportedPartitionSchema = z.enum([
  "aws",
  "aws-us-gov",
  "aws-iso",
  "aws-iso-b",
]);

export type SupportedAwsPartition = z.infer<typeof supportedPartitionSchema>;

const callerArnSchema = z
  .string()
  .regex(
    /^arn:(aws|aws-us-gov|aws-iso|aws-iso-b):(iam|sts):[^:]*:[0-9]{12}:.+$/u,
    "invalid or unsupported caller ARN",
  );

export const derivePartitionFromCallerArn = (
  callerArn: string,
): SupportedAwsPartition => {
  const validatedArn = callerArnSchema.parse(callerArn);
  const partition = validatedArn.split(":")[1];
  return supportedPartitionSchema.parse(partition);
};
