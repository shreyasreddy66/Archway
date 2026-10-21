import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { DescribeDomainsCommand, ListDomainNamesCommand, OpenSearchClient } from "@aws-sdk/client-opensearch";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { collectOpenSearchRegion, describeDomainsBatchSize, opensearchCollector } from "./opensearch.js";
import { isolatedClientConfig, loadFixturePages, type FixturePage } from "./test/fixtureHarness.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333" } as const;
const domainArn = (name: string): string => `arn:aws-us-gov:es:${west}:111122223333:domain/${name}`;

let mock: AwsClientStub<OpenSearchClient>;
let domains: Array<Record<string, unknown>>;

const install = (order: "forward" | "reverse"): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked OpenSearch command"));
  mock.on(ListDomainNamesCommand).callsFake(async (_input, getClient) => {
    const region = await getClient().config.region();
    const names = region === west ? domains.map((domain) => ({ DomainName: domain.DomainName })) : [];
    return { DomainNames: order === "forward" ? names : [...names].reverse() };
  });
  mock.on(DescribeDomainsCommand).callsFake((input: { DomainNames?: string[] }) => {
    if ((input.DomainNames ?? []).length > describeDomainsBatchSize) {
      throw Object.assign(new Error("too many domains"), { name: "ValidationException" });
    }
    return { DomainStatusList: structuredClone(domains.filter((domain) => input.DomainNames?.includes(String(domain.DomainName)))) };
  });
};

beforeEach(async () => {
  const pages: FixturePage[] = await loadFixturePages("opensearch/us-gov-west-1/domains.json");
  await loadFixturePages("opensearch/us-gov-east-1/empty.json");
  domains = (pages[0]?.DomainStatusList as Array<Record<string, unknown>> | undefined) ?? [];
  mock = mockClient(OpenSearchClient);
  install("forward");
});

afterEach(() => {
  mock.restore();
});

const run = (region: string) =>
  collectOpenSearchRegion(new OpenSearchClient(isolatedClientConfig(region)), { ...context, region });

describeStandardCollector({
  name: "OpenSearch",
  declaration: opensearchCollector,
  populatedRegion: west,
  emptyRegion: east,
  run,
  failFirstOperation: (error) => mock.on(ListDomainNamesCommand).rejects(error),
  malformFirstOperation: () => mock.on(ListDomainNamesCommand).callsFake(() => ({ DomainNames: [{ EngineType: "x" }] })),
  reorderPages: () => install("reverse"),
  invokedActions: () => actionsFromCalls("es", mock.calls()),
  expectedNodeIds: [domainArn("fixture-logs"), domainArn("fixture-public")],
});

describe("OpenSearch details", () => {
  test("VPC domains list subnets; public domains carry none; deleted domains are skipped", async () => {
    const result = await run(west);
    const byId = new Map(result.nodes.map((node) => [node.id, node]));

    expect(byId.get(domainArn("fixture-logs"))).toMatchObject({
      type: "opensearch:domain",
      attrs: {
        engineVersion: "OpenSearch_2.19",
        instanceCount: 2,
        zoneAwareness: true,
        vpcId: "vpc-fixture-a",
        subnetIds: ["subnet-fixture-a2", "subnet-fixture-a3"],
        securityGroupIds: ["sg-fixture-search"],
      },
    });
    expect(byId.get(domainArn("fixture-public"))?.attrs.subnetIds).toBeUndefined();
    expect(byId.has(domainArn("fixture-deleted"))).toBe(false);
  });

  test("batches DescribeDomains by five", async () => {
    domains = Array.from({ length: 7 }, (_, index) => ({
      DomainName: `fixture-d${index}`,
      ARN: domainArn(`fixture-d${index}`),
    }));
    install("forward");
    const result = await run(west);

    expect(result.nodes).toHaveLength(7);
    expect(mock.commandCalls(DescribeDomainsCommand).map((call) => call.args[0].input.DomainNames?.length)).toEqual([5, 2]);
  });

  test("never stores access policies", async () => {
    expect(JSON.stringify(await run(west))).not.toContain("policy-never-stored");
  });
});
