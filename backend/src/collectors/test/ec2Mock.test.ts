import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  paginateDescribeInstances,
  paginateDescribeInternetGateways,
  paginateDescribeNatGateways,
  paginateDescribeRouteTables,
  paginateDescribeSecurityGroups,
  paginateDescribeSubnets,
  paginateDescribeTransitGatewayAttachments,
  paginateDescribeTransitGateways,
  paginateDescribeVpcPeeringConnections,
  paginateDescribeVpcEndpoints,
  paginateDescribeVpcs,
  type EC2Client,
} from "@aws-sdk/client-ec2";

import {
  createIsolatedEc2Client,
  ec2FixtureOperations,
  ec2FixtureRoot,
  findFixtureViolations,
  loadEc2RegionFixture,
  mockEc2Fixtures,
  pageForToken,
  type Ec2RegionFixture,
} from "./ec2Mock.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";

const collect = async <T>(pages: AsyncIterable<T>): Promise<T[]> => {
  const result: T[] = [];
  for await (const page of pages) {
    result.push(page);
  }
  return result;
};

const payload = (page: unknown): unknown =>
  Object.fromEntries(
    Object.entries(page as Record<string, unknown>).filter(([key]) => key !== "$metadata"),
  );

const listFixtureFiles = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? listFixtureFiles(path) : [path];
    }),
  );
  return nested.flat().sort();
};

describe("EC2 fixture harness", () => {
  let fixtures: Record<string, Ec2RegionFixture>;
  let mock: ReturnType<typeof mockEc2Fixtures>;

  beforeEach(async () => {
    fixtures = {
      [west]: await loadEc2RegionFixture(west),
      [east]: await loadEc2RegionFixture(east),
    };
    mock = mockEc2Fixtures(fixtures);
  });

  afterEach(() => {
    mock.restore();
  });

  test("replays paginated fixture responses by NextToken", async () => {
    const client = createIsolatedEc2Client(west);
    const pages = await collect(paginateDescribeVpcs({ client }, {}));

    expect(pages.map((page) => page.Vpcs?.map((vpc) => vpc.VpcId))).toEqual([
      ["vpc-fixture-a"],
      ["vpc-fixture-b"],
    ]);
    expect(pages.map((page) => page.NextToken)).toEqual(["vpcs-page-2", undefined]);
    // The SDK paginator reuses one input object, so only the final token is observable.
    expect(mock.calls()).toHaveLength(2);
    expect(mock.calls()[1]?.args[0].input).toEqual({ NextToken: "vpcs-page-2" });
  });

  test("replays every operation's pages in fixture order", async () => {
    const client = createIsolatedEc2Client(west);
    const paginators: Readonly<
      Record<(typeof ec2FixtureOperations)[number], (client: EC2Client) => Promise<unknown[]>>
    > = {
      DescribeVpcs: (c) => collect(paginateDescribeVpcs({ client: c }, {})),
      DescribeSubnets: (c) => collect(paginateDescribeSubnets({ client: c }, {})),
      DescribeRouteTables: (c) => collect(paginateDescribeRouteTables({ client: c }, {})),
      DescribeInternetGateways: (c) => collect(paginateDescribeInternetGateways({ client: c }, {})),
      DescribeNatGateways: (c) => collect(paginateDescribeNatGateways({ client: c }, {})),
      DescribeVpcEndpoints: (c) => collect(paginateDescribeVpcEndpoints({ client: c }, {})),
      DescribeInstances: (c) => collect(paginateDescribeInstances({ client: c }, {})),
      DescribeTransitGateways: (c) => collect(paginateDescribeTransitGateways({ client: c }, {})),
      DescribeTransitGatewayAttachments: (c) => collect(paginateDescribeTransitGatewayAttachments({ client: c }, {})),
      DescribeVpcPeeringConnections: (c) => collect(paginateDescribeVpcPeeringConnections({ client: c }, {})),
      DescribeSecurityGroups: (c) => collect(paginateDescribeSecurityGroups({ client: c }, {})),
    };

    for (const operation of ec2FixtureOperations) {
      const pages = await paginators[operation](client);
      expect(pages.map(payload)).toEqual(fixtures[west]?.[operation]);
    }
  });

  test("returns empty pages for an empty region", async () => {
    const client = createIsolatedEc2Client(east);
    const vpcs = await collect(paginateDescribeVpcs({ client }, {}));
    const subnets = await collect(paginateDescribeSubnets({ client }, {}));
    const routeTables = await collect(paginateDescribeRouteTables({ client }, {}));
    const internetGateways = await collect(paginateDescribeInternetGateways({ client }, {}));
    const natGateways = await collect(paginateDescribeNatGateways({ client }, {}));
    const endpoints = await collect(paginateDescribeVpcEndpoints({ client }, {}));

    expect(vpcs.map((page) => ({ Vpcs: page.Vpcs, NextToken: page.NextToken }))).toEqual([
      { Vpcs: [], NextToken: undefined },
    ]);
    expect(subnets.map((page) => page.Subnets)).toEqual([[]]);
    expect(routeTables.map((page) => page.RouteTables)).toEqual([[]]);
    expect(internetGateways.map((page) => page.InternetGateways)).toEqual([[]]);
    expect(natGateways.map((page) => page.NatGateways)).toEqual([[]]);
    expect(endpoints.map((page) => page.VpcEndpoints)).toEqual([[]]);
  });

  test("rejects a region with no fixture instead of falling through", async () => {
    const client = createIsolatedEc2Client("us-gov-central-9");
    await expect(collect(paginateDescribeVpcs({ client }, {}))).rejects.toThrow(
      "no EC2 fixture for region us-gov-central-9",
    );
  });

  test("cannot reach the network or default credentials without the mock", async () => {
    mock.restore();
    const client = createIsolatedEc2Client(west);

    await expect(client.config.credentials()).resolves.toMatchObject({
      accessKeyId: "fixture-key-id",
    });
    await expect(collect(paginateDescribeVpcs({ client }, {}))).rejects.toThrow(
      "network access is disabled in collector tests",
    );
  });
});

describe("pageForToken", () => {
  const pages = [{ NextToken: "two" }, { NextToken: "three" }, { Items: [] }];

  test("follows the token chain", () => {
    expect(pageForToken(pages, undefined)).toBe(pages[0]);
    expect(pageForToken(pages, "two")).toBe(pages[1]);
    expect(pageForToken(pages, "three")).toBe(pages[2]);
  });

  test("rejects an unknown token", () => {
    expect(() => pageForToken(pages, "missing")).toThrow("no page for NextToken missing");
  });
});

describe("fixture scrubbing audit", () => {
  test("every EC2 fixture uses only synthetic identifiers and no credentials", async () => {
    const files = await listFixtureFiles(ec2FixtureRoot);
    expect(files.length).toBeGreaterThanOrEqual(7);

    for (const file of files) {
      const content = JSON.parse(await readFile(file, "utf8")) as unknown;
      expect({ file, violations: findFixtureViolations(content) }).toEqual({
        file,
        violations: [],
      });
    }
  });

  test.each([
    ["real VPC ID", { VpcId: "vpc-0a1b2c3d4e5f67890" }],
    ["real short subnet ID", { SubnetId: "subnet-0a1b2c3d" }],
    ["real account ID", { OwnerId: "987654321098" }],
    ["account ID in ARN", { Arn: "arn:aws-us-gov:ec2:us-gov-west-1:987654321098:vpc/vpc-x" }],
    ["routable CIDR", { CidrBlock: "10.20.0.0/16" }],
    ["access key", { Value: "AKIAABCDEFGHIJKLMNOP" }],
    ["credential key", { SecretAccessKey: "x" }],
    ["nested credential key", { Credentials: { Expiration: "x" } }],
  ])("flags a %s", (_label, value) => {
    expect(findFixtureViolations(value)).not.toEqual([]);
  });

  test.each([
    "vpc-fixture-a",
    "subnet-fixture-a1",
    "rtbassoc-fixture-main-a",
    "vpcs-page-2",
    "us-gov-west-1a",
    "usgw1-az1",
    "fixture.service.s3",
    "192.0.2.0/24",
    "0.0.0.0/0",
    "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:subnet/subnet-fixture-a1",
  ])("accepts synthetic value %p", (value) => {
    expect(findFixtureViolations({ Value: value })).toEqual([]);
  });
});
