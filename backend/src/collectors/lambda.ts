import { paginateListFunctions, type LambdaClient } from "@aws-sdk/client-lambda";
import type { CollectorResult, Node } from "@aws-diagrammer/shared";
import { z } from "zod";

import { collectPages, compareText, definedAttrs, readTags, type RegionContext } from "./common/collect.js";

/** Collector declaration: Lambda function metadata only. */
export const lambdaCollector = {
  service: "lambda",
  regionScope: "regional",
  iamActions: ["lambda:ListFunctions"],
} as const;

/**
 * Only the fields the diagram needs are parsed; everything else in the
 * response, including `Environment`, is discarded and never stored.
 */
const functionSchema = z.object({
  FunctionName: z.string().min(1),
  FunctionArn: z.string().min(1),
  Runtime: z.string().optional(),
  PackageType: z.string().optional(),
  Architectures: z.array(z.string()).optional(),
  VpcConfig: z
    .object({
      VpcId: z.string().optional(),
      SubnetIds: z.array(z.string()).optional(),
      SecurityGroupIds: z.array(z.string()).optional(),
    })
    .optional(),
});

type LambdaFunction = z.infer<typeof functionSchema>;

const sorted = (values: readonly string[] | undefined): string[] => [...new Set(values ?? [])].sort(compareText);

/** VPC-attached functions list subnets for placement; others go to the regional band. */
export const normalizeFunction = (fn: LambdaFunction, context: RegionContext): Node => {
  const vpcId = fn.VpcConfig?.VpcId === "" ? undefined : fn.VpcConfig?.VpcId;
  return {
    id: fn.FunctionArn,
    type: "lambda:function",
    name: fn.FunctionName,
    region: context.region,
    attachments: [],
    ...readTags(undefined),
    attrs: definedAttrs({
      resourceId: fn.FunctionName,
      runtime: fn.Runtime,
      packageType: fn.PackageType,
      architectures: fn.Architectures === undefined ? undefined : sorted(fn.Architectures),
      vpcId,
      subnetIds: vpcId === undefined ? undefined : sorted(fn.VpcConfig?.SubnetIds),
      securityGroupIds: vpcId === undefined ? undefined : sorted(fn.VpcConfig?.SecurityGroupIds),
    }),
  };
};

export const collectLambdaRegion = async (client: LambdaClient, context: RegionContext): Promise<CollectorResult> => {
  const functions = await collectPages(
    lambdaCollector.service,
    "ListFunctions",
    context.region,
    paginateListFunctions({ client }, {}),
    (page) => z.object({ Functions: z.array(functionSchema).optional() }).parse(page).Functions ?? [],
  );
  if (!functions.ok) {
    return { nodes: [], edges: [], warnings: [functions.warning] };
  }
  return {
    nodes: functions.items.map((fn) => normalizeFunction(fn, context)).sort((left, right) => compareText(left.id, right.id)),
    edges: [],
    warnings: [],
  };
};
