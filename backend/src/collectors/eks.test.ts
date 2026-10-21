import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import {
  DescribeClusterCommand,
  DescribeNodegroupCommand,
  EKSClient,
  ListClustersCommand,
  ListNodegroupsCommand,
} from "@aws-sdk/client-eks";
import type { Node } from "@aws-diagrammer/shared";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { assignGroupMembers } from "../graph/groups.js";
import { collectEksRegion, eksCollector } from "./eks.js";
import {
  isolatedClientConfig,
  loadFixturePages,
  pageForToken,
  replayPages,
  type FixturePage,
} from "./test/fixtureHarness.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333" } as const;
const clusterArn = (name: string): string => `arn:aws-us-gov:eks:${west}:111122223333:cluster/${name}`;
const nodegroupArn = (name: string): string =>
  `arn:aws-us-gov:eks:${west}:111122223333:nodegroup/fixture-eks/${name}/fixture-uuid`;
const tokens = { input: "nextToken", output: "nextToken" } as const;

let mock: AwsClientStub<EKSClient>;
let fixtures: Record<string, FixturePage[]>;

const pageWith = (pages: readonly FixturePage[] | undefined, key: string, field: string, value: unknown) =>
  (pages ?? []).find((page) => {
    const entry = page[key];
    return typeof entry === "object" && entry !== null && (entry as Record<string, unknown>)[field] === value;
  });

const install = (clusterPages: readonly FixturePage[]): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked EKS command"));
  replayPages(mock, ListClustersCommand, { [west]: clusterPages, [east]: fixtures.empty ?? [] }, tokens);
  mock.on(DescribeClusterCommand).callsFake((input: { name?: string }) => {
    const page = pageWith(fixtures.clusters, "cluster", "name", input.name);
    if (page === undefined) {
      throw Object.assign(new Error("not found"), { name: "ResourceNotFoundException" });
    }
    return structuredClone(page);
  });
  mock.on(ListNodegroupsCommand).callsFake((input: { clusterName?: string; nextToken?: string }) =>
    input.clusterName === "fixture-eks"
      ? structuredClone(pageForToken(fixtures.listNodegroups ?? [], input.nextToken, "nextToken"))
      : { nodegroups: [] },
  );
  mock.on(DescribeNodegroupCommand).callsFake((input: { nodegroupName?: string }) =>
    structuredClone(pageWith(fixtures.nodegroups, "nodegroup", "nodegroupName", input.nodegroupName)),
  );
};

beforeEach(async () => {
  fixtures = {
    listClusters: await loadFixturePages("eks/us-gov-west-1/list-clusters.json"),
    clusters: await loadFixturePages("eks/us-gov-west-1/clusters.json"),
    listNodegroups: await loadFixturePages("eks/us-gov-west-1/list-nodegroups.json"),
    nodegroups: await loadFixturePages("eks/us-gov-west-1/nodegroups.json"),
    empty: await loadFixturePages("eks/us-gov-east-1/empty.json"),
  };
  mock = mockClient(EKSClient);
  install(fixtures.listClusters ?? []);
});

afterEach(() => {
  mock.restore();
});

const run = (region: string) => collectEksRegion(new EKSClient(isolatedClientConfig(region)), { ...context, region });

describeStandardCollector({
  name: "EKS",
  declaration: eksCollector,
  populatedRegion: west,
  emptyRegion: east,
  run,
  failFirstOperation: (error) => mock.on(ListClustersCommand).rejects(error),
  malformFirstOperation: () => mock.on(ListClustersCommand).callsFake(() => ({ clusters: [7] })),
  reorderPages: () => {
    const pages = fixtures.listClusters ?? [];
    install([
      { ...pages[1], nextToken: "reordered-2" },
      { ...pages[0], nextToken: undefined },
    ]);
  },
  invokedActions: () => actionsFromCalls("eks", mock.calls()),
  expectedNodeIds: [
    clusterArn("fixture-eks"),
    clusterArn("fixture-eks-dev"),
    nodegroupArn("fixture-ng-general"),
    nodegroupArn("fixture-ng-gpu"),
  ],
});

describe("EKS details", () => {
  test("clusters list control-plane subnets and security groups; tag maps are read", async () => {
    const result = await run(west);
    const byId = new Map(result.nodes.map((node) => [node.id, node]));

    expect(byId.get(clusterArn("fixture-eks"))).toMatchObject({
      type: "eks:cluster",
      tags: { Name: "fixture-eks", "Fixture.Subsystem": "analytics" },
      tagReadState: "known",
      attrs: {
        version: "1.33",
        vpcId: "vpc-fixture-a",
        subnetIds: ["subnet-fixture-a2", "subnet-fixture-a3"],
        securityGroupIds: ["sg-fixture-eks", "sg-fixture-eks-cluster"],
      },
    });
    expect(byId.get(clusterArn("fixture-eks-dev"))?.tagReadState).toBe("unknown");
    expect(byId.get(nodegroupArn("fixture-ng-general"))).toMatchObject({
      type: "eks:nodegroup",
      tags: {},
      tagReadState: "known",
      attrs: {
        clusterName: "fixture-eks",
        desiredCapacity: 2,
        instanceTypes: ["m5.large"],
        autoScalingGroupNames: ["eks-fixture-ng-general-asg"],
      },
    });
  });

  test("one denied DescribeNodegroup keeps the cluster and other node groups", async () => {
    mock.on(DescribeNodegroupCommand).callsFake((input: { nodegroupName?: string }) => {
      if (input.nodegroupName === "fixture-ng-gpu") {
        throw Object.assign(new Error("denied"), { name: "AccessDeniedException" });
      }
      return structuredClone(pageWith(fixtures.nodegroups, "nodegroup", "nodegroupName", input.nodegroupName));
    });
    const result = await run(west);

    expect(result.nodes.map((node) => node.id)).toEqual([
      clusterArn("fixture-eks"),
      clusterArn("fixture-eks-dev"),
      nodegroupArn("fixture-ng-general"),
    ]);
    expect(result.warnings).toEqual([expect.objectContaining({ code: "access-denied", service: "eks" })]);
  });

  test("never calls the Kubernetes API or lists Fargate profiles", () => {
    expect(eksCollector.iamActions.filter((action) => /Fargate|Addon|Kubernetes/u.test(action))).toEqual([]);
  });

  test("node-group membership wins and the backing Auto Scaling group is folded in", async () => {
    const result = await run(west);
    const general = result.nodes.find((node) => node.id === nodegroupArn("fixture-ng-general"));
    const backing: Node = {
      id: "arn:aws-us-gov:autoscaling:us-gov-west-1:111122223333:autoScalingGroup:x:autoScalingGroupName/eks-fixture-ng-general-asg",
      type: "autoscaling:group",
      name: "eks-fixture-ng-general-asg",
      region: west,
      attachments: [],
      tags: {},
      tagReadState: "known",
      attrs: { resourceId: "eks-fixture-ng-general-asg", instanceIds: ["i-fixture-node-1"] },
    };
    const member: Node = {
      id: "arn:i-fixture-node-1",
      type: "ec2:instance",
      name: "node",
      region: west,
      attachments: [],
      tags: {},
      tagReadState: "known",
      attrs: { resourceId: "i-fixture-node-1" },
    };
    const { nodes } = assignGroupMembers([...(general === undefined ? [] : [general]), backing, member]);

    expect(nodes.some((node) => node.id === backing.id)).toBe(false);
    expect(nodes.find((node) => node.id === member.id)?.groupId).toBe(nodegroupArn("fixture-ng-general"));
    expect(nodes.find((node) => node.id === nodegroupArn("fixture-ng-general"))?.attrs).toMatchObject({
      instanceIds: ["i-fixture-node-1"],
      memberCount: 1,
      autoScalingGroupArns: [backing.id],
    });
  });
});

describe("eks created dates", () => {
  test("records createdAt as an ISO string from the response (decision E6)", async () => {
    const { nodes } = await run(west);
    for (const type of ["eks:cluster", "eks:nodegroup"]) {
      const created = nodes.filter((node) => node.type === type).map((node) => node.attrs.createdAt);
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((value) => typeof value === "string" && /^2026-\d{2}-\d{2}T08:00:00\.000Z$/u.test(value))).toBe(true);
    }
  });
});
