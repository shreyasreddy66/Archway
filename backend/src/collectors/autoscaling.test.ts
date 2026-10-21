import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { AutoScalingClient, DescribeAutoScalingGroupsCommand } from "@aws-sdk/client-auto-scaling";
import { mockClient, type AwsClientStub } from "aws-sdk-client-mock";

import { autoscalingCollector, collectAutoScalingRegion } from "./autoscaling.js";
import { actionsFromCalls, describeStandardCollector } from "./test/standardCollectorSuite.js";
import {
  isolatedClientConfig,
  loadFixturePages,
  replayPages,
  type FixturePage,
} from "./test/fixtureHarness.js";

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const context = { partition: "aws-us-gov", accountId: "111122223333" } as const;
const asgArn = (name: string): string =>
  `arn:aws-us-gov:autoscaling:${west}:111122223333:autoScalingGroup:fixture-uuid-${name}:autoScalingGroupName/${name}`;

let mock: AwsClientStub<AutoScalingClient>;
let pages: FixturePage[];

const install = (westPages: readonly FixturePage[]): void => {
  mock.reset();
  mock.onAnyCommand().rejects(new Error("unmocked Auto Scaling command"));
  replayPages(mock, DescribeAutoScalingGroupsCommand, { [west]: westPages, [east]: emptyPages });
};
let emptyPages: FixturePage[];

beforeEach(async () => {
  pages = await loadFixturePages("autoscaling/us-gov-west-1/describe-auto-scaling-groups.json");
  emptyPages = await loadFixturePages("autoscaling/us-gov-east-1/empty.json");
  mock = mockClient(AutoScalingClient);
  install(pages);
});

afterEach(() => {
  mock.restore();
});

const run = (region: string) =>
  collectAutoScalingRegion(new AutoScalingClient(isolatedClientConfig(region)), { ...context, region });

describeStandardCollector({
  name: "Auto Scaling",
  declaration: autoscalingCollector,
  populatedRegion: west,
  emptyRegion: east,
  run,
  failFirstOperation: (error) => mock.on(DescribeAutoScalingGroupsCommand).rejects(error),
  malformFirstOperation: () =>
    mock.on(DescribeAutoScalingGroupsCommand).callsFake(() => ({ AutoScalingGroups: [{ MinSize: 1 }] })),
  reorderPages: () =>
    install([
      { ...pages[1], NextToken: "reordered-2" },
      { ...pages[0], NextToken: undefined },
    ]),
  invokedActions: () => actionsFromCalls("autoscaling", mock.calls()),
  expectedNodeIds: [asgArn("fixture-empty-asg"), asgArn("fixture-web-asg")],
});

describe("Auto Scaling group details", () => {
  test("records capacity, launch template, sorted subnets, and member instance IDs", async () => {
    const result = await run(west);
    const web = result.nodes.find((node) => node.id === asgArn("fixture-web-asg"));

    expect(web).toMatchObject({
      type: "autoscaling:group",
      name: "fixture-web-asg",
      tagReadState: "known",
      tags: { Name: "fixture-web-asg" },
      attrs: {
        desiredCapacity: 2,
        minSize: 0,
        maxSize: 4,
        launchTemplateName: "fixture-web-template",
        subnetIds: ["subnet-fixture-a2", "subnet-fixture-a3"],
        instanceIds: ["i-fixture-gone", "i-fixture-web-01"],
        instanceCount: 2,
      },
    });
    expect(web?.parentId).toBeUndefined();
    expect(web?.attachments).toEqual([]);
  });

  test("an empty tag list is known-empty", async () => {
    const result = await run(west);
    expect(result.nodes.find((node) => node.id === asgArn("fixture-empty-asg"))).toMatchObject({
      tags: {},
      tagReadState: "known",
      attrs: { instanceCount: 0, instanceIds: [] },
    });
  });
});

describe("autoscaling created dates", () => {
  test("records createdAt as an ISO string from the response (decision E6)", async () => {
    const { nodes } = await run(west);
    for (const type of ["autoscaling:group"]) {
      const created = nodes.filter((node) => node.type === type).map((node) => node.attrs.createdAt);
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((value) => typeof value === "string" && /^2026-\d{2}-\d{2}T08:00:00\.000Z$/u.test(value))).toBe(true);
    }
  });
});
