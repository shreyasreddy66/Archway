import { afterEach, describe, expect, test } from "@jest/globals";
import {
  GetResourcesCommand,
  ResourceGroupsTaggingAPIClient,
} from "@aws-sdk/client-resource-groups-tagging-api";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { isolatedClientConfig, pageForToken, replayPages } from "./fixtureHarness.js";

let mock: AwsClientStub<ResourceGroupsTaggingAPIClient> | undefined;

afterEach(() => {
  mock?.restore();
  mock = undefined;
});

const tokens = { input: "PaginationToken", output: "PaginationToken" } as const;
const pages = [
  { ResourceTagMappingList: [{ ResourceARN: "arn:one" }], PaginationToken: "two" },
  { ResourceTagMappingList: [{ ResourceARN: "arn:two" }], PaginationToken: "" },
];

describe("generic fixture harness", () => {
  test("replays pages for a non-EC2 client by its own token field", async () => {
    mock = mockClient(ResourceGroupsTaggingAPIClient);
    replayPages(mock, GetResourcesCommand, { "us-gov-west-1": pages }, tokens);
    const client = new ResourceGroupsTaggingAPIClient(isolatedClientConfig("us-gov-west-1"));

    const first = await client.send(new GetResourcesCommand({}));
    const second = await client.send(new GetResourcesCommand({ PaginationToken: "two" }));

    expect(first.ResourceTagMappingList).toEqual(pages[0]?.ResourceTagMappingList);
    expect(second.ResourceTagMappingList).toEqual(pages[1]?.ResourceTagMappingList);
  });

  test("returns deep copies so callers cannot mutate fixtures", async () => {
    mock = mockClient(ResourceGroupsTaggingAPIClient);
    replayPages(mock, GetResourcesCommand, { "us-gov-west-1": pages }, tokens);
    const client = new ResourceGroupsTaggingAPIClient(isolatedClientConfig("us-gov-west-1"));
    const first = await client.send(new GetResourcesCommand({}));
    first.ResourceTagMappingList?.pop();

    expect(pages[0]?.ResourceTagMappingList).toHaveLength(1);
  });

  test("rejects unmocked commands and unknown regions", async () => {
    mock = mockClient(ResourceGroupsTaggingAPIClient);
    mock.onAnyCommand().rejects(new Error("unmocked command"));
    await expect(
      new ResourceGroupsTaggingAPIClient(isolatedClientConfig("us-gov-west-1")).send(new GetResourcesCommand({})),
    ).rejects.toThrow("unmocked command");

    replayPages(mock, GetResourcesCommand, { "us-gov-west-1": pages }, tokens);
    await expect(
      new ResourceGroupsTaggingAPIClient(isolatedClientConfig("us-gov-east-1")).send(new GetResourcesCommand({})),
    ).rejects.toThrow("no fixture for region us-gov-east-1");
  });

  test("an isolated client cannot reach the network or default credentials", async () => {
    const client = new ResourceGroupsTaggingAPIClient(isolatedClientConfig("us-gov-west-1"));

    await expect(client.config.credentials()).resolves.toMatchObject({ accessKeyId: "fixture-key-id" });
    await expect(client.send(new GetResourcesCommand({}))).rejects.toThrow(
      "network access is disabled in collector tests",
    );
  });

  test("follows token chains and rejects unknown tokens", () => {
    expect(pageForToken(pages, undefined, "PaginationToken")).toBe(pages[0]);
    expect(pageForToken(pages, "", "PaginationToken")).toBe(pages[0]);
    expect(pageForToken(pages, "two", "PaginationToken")).toBe(pages[1]);
    expect(() => pageForToken(pages, "nope", "PaginationToken")).toThrow("no page for PaginationToken nope");
  });
});
