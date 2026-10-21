import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { LambdaClient, ListFunctionsCommand } from "@aws-sdk/client-lambda";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { collectLambdaRegion, lambdaCollector } from "./lambda.js";
import { isolatedClientConfig, loadFixturePages, replayPages, type FixturePage } from "./test/fixtureHarness.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333" } as const;
const fnArn = (name: string): string => `arn:aws-us-gov:lambda:${west}:111122223333:function:${name}`;
const markers = { input: "Marker", output: "NextMarker" } as const;

let mock: AwsClientStub<LambdaClient>;
let pages: FixturePage[];
let empty: FixturePage[];

const install = (westPages: readonly FixturePage[]): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked Lambda command"));
  replayPages(mock, ListFunctionsCommand, { [west]: westPages, [east]: empty }, markers);
};

beforeEach(async () => {
  pages = await loadFixturePages("lambda/us-gov-west-1/list-functions.json");
  empty = await loadFixturePages("lambda/us-gov-east-1/empty.json");
  mock = mockClient(LambdaClient);
  install(pages);
});

afterEach(() => {
  mock.restore();
});

const run = (region: string) => collectLambdaRegion(new LambdaClient(isolatedClientConfig(region)), { ...context, region });

describeStandardCollector({
  name: "Lambda",
  declaration: lambdaCollector,
  populatedRegion: west,
  emptyRegion: east,
  run,
  failFirstOperation: (error) => mock.on(ListFunctionsCommand).rejects(error),
  malformFirstOperation: () => mock.on(ListFunctionsCommand).callsFake(() => ({ Functions: [{ Runtime: "x" }] })),
  reorderPages: () =>
    install([
      { ...pages[1], NextMarker: "reordered-2" },
      { ...pages[0], NextMarker: undefined },
    ]),
  invokedActions: () => actionsFromCalls("lambda", mock.calls()),
  expectedNodeIds: [fnArn("fixture-fn"), fnArn("fixture-public-fn")],
});

describe("Lambda details", () => {
  test("VPC functions list subnets; non-VPC functions carry none", async () => {
    const result = await run(west);
    const byId = new Map(result.nodes.map((node) => [node.id, node]));

    expect(byId.get(fnArn("fixture-fn"))).toMatchObject({
      type: "lambda:function",
      tagReadState: "unknown",
      attrs: {
        runtime: "python3.13",
        architectures: ["arm64"],
        vpcId: "vpc-fixture-a",
        subnetIds: ["subnet-fixture-a2", "subnet-fixture-a3"],
        securityGroupIds: ["sg-fixture-fn"],
      },
    });
    const publicFn = byId.get(fnArn("fixture-public-fn"));
    expect(publicFn?.attrs.vpcId).toBeUndefined();
    expect(publicFn?.attrs.subnetIds).toBeUndefined();
  });

  test("drops environment variables and never stores their values", async () => {
    const result = await run(west);
    expect(JSON.stringify(result)).not.toContain("fixture-must-never-be-stored");
    expect(JSON.stringify(result)).not.toContain("DB_PASSWORD");
  });

  test("never requests code, layers, policies, or configuration with secrets", () => {
    expect(lambdaCollector.iamActions).toEqual(["lambda:ListFunctions"]);
  });
});
