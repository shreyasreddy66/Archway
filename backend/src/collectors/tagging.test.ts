import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  GetResourcesCommand,
  ResourceGroupsTaggingAPIClient,
} from "@aws-sdk/client-resource-groups-tagging-api";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { allowedAwsCommands } from "../aws/allowedCommands.js";
import { collectTaggingRegion, taggingCollector } from "./tagging.js";
import { isolatedClientConfig, loadFixturePages, replayPages } from "./test/fixtureHarness.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const arn = (resource: string): string => `arn:aws-us-gov:ec2:${west}:111122223333:${resource}`;
const tokens = { input: "PaginationToken", output: "PaginationToken" } as const;

let mock: AwsClientStub<ResourceGroupsTaggingAPIClient>;

const client = (region: string): ResourceGroupsTaggingAPIClient =>
  new ResourceGroupsTaggingAPIClient(isolatedClientConfig(region));

beforeEach(async () => {
  mock = mockClient(ResourceGroupsTaggingAPIClient);
  mock.onAnyCommand().rejects(new Error("unmocked tagging command"));
  replayPages(
    mock,
    GetResourcesCommand,
    {
      [west]: await loadFixturePages("tagging/us-gov-west-1/get-resources.json"),
      [east]: await loadFixturePages("tagging/us-gov-east-1/empty.json"),
    },
    tokens,
  );
});

afterEach(() => {
  mock.restore();
});

describe("tagging collector", () => {
  test("pages GetResources by PaginationToken into a tag map keyed by ARN", async () => {
    const { regionTags, warnings } = await collectTaggingRegion(client(west), west);

    expect(warnings).toEqual([]);
    expect(regionTags.available).toBe(true);
    expect(regionTags.tagsByArn.get(arn("vpc/vpc-fixture-a"))).toEqual({
      Name: "fixture-vpc-a",
      "Fixture.Subsystem": "portal",
      Owner: "fixture-team",
    });
    expect(regionTags.tagsByArn.get(arn("subnet/subnet-fixture-a3"))).toEqual({ Name: "fixture-private-b" });
    expect(regionTags.tagsByArn.size).toBe(4);
    expect(mock.commandCalls(GetResourcesCommand)).toHaveLength(2);
  });

  test("an empty region returns an empty, available tag map", async () => {
    const { regionTags, warnings } = await collectTaggingRegion(client(east), east);
    expect(regionTags).toEqual({ region: east, available: true, tagsByArn: new Map() });
    expect(warnings).toEqual([]);
  });

  test.each([
    ["AccessDeniedException", "access-denied"],
    ["ThrottlingException", "throttled"],
    ["InternalServiceException", "region-failed"],
  ])("a %s marks tags unavailable with a %s warning", async (name, code) => {
    mock.on(GetResourcesCommand).rejects(Object.assign(new Error(`${name}: arn:secret detail`), { name }));
    const { regionTags, warnings } = await collectTaggingRegion(client(west), west);

    expect(regionTags.available).toBe(false);
    expect(warnings).toEqual([
      { service: "tagging", region: west, code, message: expect.stringContaining("GetResources") },
    ]);
    expect(JSON.stringify(warnings)).not.toContain("arn:secret");
  });

  test("a malformed page marks tags unavailable", async () => {
    mock.on(GetResourcesCommand).resolves({ ResourceTagMappingList: [{ Tags: [] }] });
    const { regionTags, warnings } = await collectTaggingRegion(client(west), west);
    expect(regionTags.available).toBe(false);
    expect(warnings.map((warning) => warning.code)).toEqual(["invalid-response"]);
  });

  test("an unknown region fails without falling through to the network", async () => {
    const { regionTags, warnings } = await collectTaggingRegion(client("us-gov-central-9"), "us-gov-central-9");
    expect(regionTags.available).toBe(false);
    expect(warnings.map((warning) => warning.code)).toEqual(["region-failed"]);
  });

  test("produces the same map when fixture pages arrive in a different order", async () => {
    const pages = await loadFixturePages("tagging/us-gov-west-1/get-resources.json");
    const reordered = [
      { ...pages[1], PaginationToken: "first-page-token" },
      { ...pages[0], PaginationToken: "" },
    ];
    mock.reset();
    replayPages(mock, GetResourcesCommand, { [west]: reordered }, tokens);
    const ordered = await collectTaggingRegion(client(west), west);
    mock.reset();
    replayPages(mock, GetResourcesCommand, { [west]: pages }, tokens);
    const original = await collectTaggingRegion(client(west), west);

    const asSorted = (map: ReadonlyMap<string, unknown>) => [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
    expect(asSorted(ordered.regionTags.tagsByArn)).toEqual(asSorted(original.regionTags.tagsByArn));
  });

  test("declares exactly the invoked, allowlisted action", async () => {
    await collectTaggingRegion(client(west), west);
    const invoked = [
      ...new Set(mock.calls().map((call) => `tag:${call.args[0].constructor.name.replace(/Command$/u, "")}`)),
    ];
    const allowed = allowedAwsCommands.map(({ action }) => action);

    expect(invoked).toEqual([...taggingCollector.iamActions]);
    expect(taggingCollector.iamActions.every((action) => allowed.includes(action))).toBe(true);
    expect(taggingCollector.regionScope).toBe("regional");
  });
});
