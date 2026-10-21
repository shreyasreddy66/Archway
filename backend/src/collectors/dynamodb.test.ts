import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { DescribeTableCommand, DynamoDBClient, ListTablesCommand } from "@aws-sdk/client-dynamodb";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { allowedAwsCommands } from "../aws/allowedCommands.js";
import { collectDynamoDbRegion, dynamodbCollector } from "./dynamodb.js";
import { isolatedClientConfig, loadFixturePages, replayPages, type FixturePage } from "./test/fixtureHarness.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333" } as const;
const tableArn = (name: string): string => `arn:aws-us-gov:dynamodb:${west}:111122223333:table/${name}`;
const tokens = { input: "ExclusiveStartTableName", output: "LastEvaluatedTableName" } as const;

let mock: AwsClientStub<DynamoDBClient>;
let fixtures: Record<string, FixturePage[]>;

const install = (listPages: readonly FixturePage[]): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked DynamoDB command"));
  replayPages(mock, ListTablesCommand, { [west]: listPages, [east]: fixtures.empty ?? [] }, tokens);
  mock.on(DescribeTableCommand).callsFake((input: { TableName?: string }) =>
    structuredClone(
      (fixtures.tables ?? []).find((page) => (page.Table as { TableName?: string } | undefined)?.TableName === input.TableName),
    ),
  );
};

beforeEach(async () => {
  fixtures = {
    list: await loadFixturePages("dynamodb/us-gov-west-1/list-tables.json"),
    tables: await loadFixturePages("dynamodb/us-gov-west-1/tables.json"),
    empty: await loadFixturePages("dynamodb/us-gov-east-1/empty.json"),
  };
  mock = mockClient(DynamoDBClient);
  install(fixtures.list ?? []);
});

afterEach(() => {
  mock.restore();
});

const run = (region: string) =>
  collectDynamoDbRegion(new DynamoDBClient(isolatedClientConfig(region)), { ...context, region });

describeStandardCollector({
  name: "DynamoDB",
  declaration: dynamodbCollector,
  populatedRegion: west,
  emptyRegion: east,
  run,
  failFirstOperation: (error) => mock.on(ListTablesCommand).rejects(error),
  malformFirstOperation: () => mock.on(ListTablesCommand).callsFake(() => ({ TableNames: [3] })),
  reorderPages: () => {
    const pages = fixtures.list ?? [];
    install([
      { ...pages[1], LastEvaluatedTableName: "reordered-2" },
      { ...pages[0], LastEvaluatedTableName: undefined },
    ]);
  },
  invokedActions: () => actionsFromCalls("dynamodb", mock.calls()),
  expectedNodeIds: [tableArn("fixture-sessions"), tableArn("fixture-state")],
});

describe("DynamoDB details", () => {
  test("records status, billing mode, and replica regions without item data", async () => {
    const result = await run(west);
    const sessions = result.nodes.find((node) => node.id === tableArn("fixture-sessions"));

    expect(sessions).toMatchObject({
      type: "dynamodb:table",
      attrs: { status: "ACTIVE", billingMode: "PAY_PER_REQUEST", replicaRegions: ["us-gov-east-1", "us-gov-west-1"] },
    });
    expect(sessions?.attrs.itemCount).toBeUndefined();
    expect(result.nodes.every((node) => node.attrs.subnetIds === undefined)).toBe(true);
  });

  test("one failed DescribeTable keeps the other tables", async () => {
    mock
      .on(DescribeTableCommand, { TableName: "fixture-state" })
      .rejects(Object.assign(new Error("x"), { name: "AccessDeniedException" }));
    const result = await run(west);

    expect(result.nodes.map((node) => node.id)).toEqual([tableArn("fixture-sessions")]);
    expect(result.warnings).toEqual([expect.objectContaining({ code: "access-denied" })]);
  });

  test("no item-reading action is allowlisted", () => {
    const actions: readonly string[] = allowedAwsCommands.map(({ action }) => action);
    expect(actions.filter((action) => /^dynamodb:(Scan|Query|GetItem|BatchGetItem|ExecuteStatement)/u.test(action))).toEqual([]);
  });
});

describe("dynamodb created dates", () => {
  test("records createdAt as an ISO string from the response (decision E6)", async () => {
    const { nodes } = await run(west);
    for (const type of ["dynamodb:table"]) {
      const created = nodes.filter((node) => node.type === type).map((node) => node.attrs.createdAt);
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((value) => typeof value === "string" && /^2026-\d{2}-\d{2}T08:00:00\.000Z$/u.test(value))).toBe(true);
    }
  });
});
