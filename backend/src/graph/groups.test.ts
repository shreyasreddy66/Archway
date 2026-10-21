import { describe, expect, test } from "@jest/globals";
import type { Node } from "@aws-diagrammer/shared";

import { buildNetworkGraph } from "./buildNetworkGraph.js";
import { assignGroupMembers } from "./groups.js";

const region = "us-gov-west-1";
const node = (id: string, type: string, attrs: Node["attrs"] = {}, extra: Partial<Node> = {}): Node => ({
  id,
  type,
  name: id,
  region,
  attachments: [],
  tags: {},
  tagReadState: "unknown",
  attrs,
  ...extra,
});

const instance = (id: string): Node => node(`instance/${id}`, "ec2:instance", { resourceId: id });

describe("assignGroupMembers", () => {
  test("sets groupId on members only and counts the members present", () => {
    const { nodes, warnings } = assignGroupMembers([
      node("asg/web", "autoscaling:group", { instanceIds: ["i-1", "i-2"] }),
      instance("i-1"),
      instance("i-2"),
      instance("i-3"),
    ]);
    const byId = new Map(nodes.map((entry) => [entry.id, entry]));

    expect(byId.get("instance/i-1")?.groupId).toBe("asg/web");
    expect(byId.get("instance/i-2")?.groupId).toBe("asg/web");
    expect(byId.get("instance/i-3")?.groupId).toBeUndefined();
    expect(byId.get("asg/web")?.attrs.memberCount).toBe(2);
    expect(warnings).toEqual([]);
  });

  test("warns when a group lists instances that were not collected", () => {
    const { nodes, warnings } = assignGroupMembers([
      node("asg/web", "autoscaling:group", { instanceIds: ["i-1", "i-gone"] }, { name: "fixture-web-asg" }),
      instance("i-1"),
    ]);

    expect(nodes.find((entry) => entry.id === "asg/web")?.attrs.memberCount).toBe(1);
    expect(warnings).toEqual([
      {
        service: "autoscaling",
        region,
        code: "missing-member",
        message: "fixture-web-asg lists 1 instance(s) that were not collected",
      },
    ]);
  });

  test("an EKS node group wins over its backing Auto Scaling group", () => {
    const { nodes } = assignGroupMembers([
      node("asg/eks-backing", "autoscaling:group", { instanceIds: ["i-1"] }),
      node("eks/ng", "eks:nodegroup", { instanceIds: ["i-1"] }),
      instance("i-1"),
    ]);
    expect(nodes.find((entry) => entry.id === "instance/i-1")?.groupId).toBe("eks/ng");
  });

  test("ignores malformed instance lists", () => {
    const { nodes } = assignGroupMembers([
      node("asg/web", "autoscaling:group", { instanceIds: "i-1" }),
      instance("i-1"),
    ]);
    expect(nodes.find((entry) => entry.id === "instance/i-1")?.groupId).toBeUndefined();
  });

  test("runs inside graph building and reports its warnings", () => {
    const vpc = node("arn:vpc", "ec2:vpc");
    const subnet = node("arn:subnet", "ec2:subnet", {}, { parentId: "arn:vpc", az: "us-gov-west-1a" });
    const member = { ...instance("i-1"), id: "arn:i-1", parentId: "arn:subnet" };
    const { graph, warnings } = buildNetworkGraph({
      partition: "aws-us-gov",
      regions: [region],
      results: [
        {
          nodes: [vpc, subnet, member, node("arn:asg", "autoscaling:group", { instanceIds: ["i-1", "i-gone"] })],
          edges: [],
          warnings: [],
        },
      ],
    });

    expect(graph.nodes.find((entry) => entry.id === "arn:i-1")?.groupId).toBe("arn:asg");
    expect(warnings.map((warning) => warning.code)).toEqual(["missing-member"]);
  });
});
