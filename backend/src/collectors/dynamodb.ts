import { DescribeTableCommand, paginateListTables, type DynamoDBClient } from "@aws-sdk/client-dynamodb";
import type { CollectorResult, Node, ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

import {
  collectCall,
  collectPages,
  compareText,
  definedAttrs,
  isoTimestamp,
  readTags,
  type RegionContext,
  timestampSchema,
} from "./common/collect.js";

/** Collector declaration: table metadata only; items are never read. */
export const dynamodbCollector = {
  service: "dynamodb",
  regionScope: "regional",
  iamActions: ["dynamodb:DescribeTable", "dynamodb:ListTables"],
} as const;

const tableSchema = z.object({
  Table: z.object({
    CreationDateTime: timestampSchema,
    TableName: z.string().min(1),
    TableArn: z.string().min(1),
    TableStatus: z.string().optional(),
    BillingModeSummary: z.object({ BillingMode: z.string().optional() }).optional(),
    Replicas: z.array(z.object({ RegionName: z.string().optional() })).optional(),
  }),
});

type Table = z.infer<typeof tableSchema>["Table"];

/** Tables have no subnets, so placement puts them in the regional band (decision C5). */
export const normalizeTable = (table: Table, context: RegionContext): Node => ({
  id: table.TableArn,
  type: "dynamodb:table",
  name: table.TableName,
  region: context.region,
  attachments: [],
  ...readTags(undefined),
  attrs: definedAttrs({
    resourceId: table.TableName,
    createdAt: isoTimestamp(table.CreationDateTime),
    status: table.TableStatus,
    billingMode: table.BillingModeSummary?.BillingMode,
    replicaRegions:
      table.Replicas === undefined
        ? undefined
        : [
            ...new Set(table.Replicas.flatMap((replica) => (replica.RegionName === undefined ? [] : [replica.RegionName]))),
          ].sort(compareText),
  }),
});

export const collectDynamoDbRegion = async (client: DynamoDBClient, context: RegionContext): Promise<CollectorResult> => {
  const service = dynamodbCollector.service;
  const names = await collectPages(service, "ListTables", context.region, paginateListTables({ client }, {}), (page) =>
    z.object({ TableNames: z.array(z.string()).optional() }).parse(page).TableNames ?? [],
  );
  if (!names.ok) {
    return { nodes: [], edges: [], warnings: [names.warning] };
  }
  const warnings: ScanWarning[] = [];
  const nodes: Node[] = [];
  for (const name of [...names.items].sort(compareText)) {
    const table = await collectCall(service, "DescribeTable", context.region, async () =>
      tableSchema.parse(await client.send(new DescribeTableCommand({ TableName: name }))).Table,
    );
    if (!table.ok) {
      warnings.push(table.warning);
      continue;
    }
    const [described] = table.items;
    if (described !== undefined) {
      nodes.push(normalizeTable(described, context));
    }
  }
  return { nodes: nodes.sort((left, right) => compareText(left.id, right.id)), edges: [], warnings };
};
