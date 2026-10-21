import { describe, expect, test } from "@jest/globals";
import { reachabilitySchema, type Node, type SecurityGroup } from "@aws-diagrammer/shared";

import { buildNetworkGraph } from "./buildNetworkGraph.js";
import { computeReachability, portText } from "./reachability.js";

const region = "us-gov-west-1";
const rule = (overrides: Partial<SecurityGroup["ingress"][number]>): SecurityGroup["ingress"][number] => ({
  protocol: "tcp",
  fromPort: 443,
  toPort: 443,
  cidrs: [],
  ipv6Cidrs: [],
  prefixListIds: [],
  groupIds: [],
  ...overrides,
});

const groups: SecurityGroup[] = [
  {
    groupId: "sg-alb",
    name: "alb",
    region,
    ingress: [rule({ cidrs: ["0.0.0.0/0"], ipv6Cidrs: ["::/0"] })],
    egress: [{ protocol: "-1", cidrs: ["0.0.0.0/0"], ipv6Cidrs: [], prefixListIds: [], groupIds: [] }],
  },
  {
    groupId: "sg-web",
    name: "web",
    region,
    ingress: [
      rule({ groupIds: ["sg-alb"] }),
      rule({ fromPort: 22, toPort: 22, prefixListIds: ["pl-admin"] }),
      rule({ fromPort: 9000, toPort: 9100, groupIds: ["sg-web"] }),
      rule({ fromPort: 5000, toPort: 5000, groupIds: ["sg-unused"] }),
    ],
    egress: [],
  },
];

const node = (id: string, name: string, securityGroupIds?: string[]): Node => ({
  id,
  type: "ec2:instance",
  name,
  region,
  attachments: [],
  tags: {},
  tagReadState: "known",
  attrs: securityGroupIds === undefined ? {} : { securityGroupIds },
});

const reach = (nodes: Node[], id: string) => reachabilitySchema.parse(nodes.find((entry) => entry.id === id)?.attrs.reachability);

describe("computeReachability", () => {
  const nodes = computeReachability(
    [node("alb", "fixture-alb", ["sg-alb"]), node("web", "fixture-web", ["sg-web"]), node("bucket", "bucket")],
    groups,
  );

  test("lists CIDR, IPv6, and all-traffic rules with port text", () => {
    expect(reach(nodes, "alb")).toEqual({
      state: "known",
      inbound: [
        { protocol: "tcp", ports: "443", kind: "cidr", peer: "0.0.0.0/0", viaGroupId: "sg-alb" },
        { protocol: "tcp", ports: "443", kind: "ipv6-cidr", peer: "::/0", viaGroupId: "sg-alb" },
      ],
      outbound: [{ protocol: "all", ports: "all", kind: "cidr", peer: "0.0.0.0/0", viaGroupId: "sg-alb" }],
    });
  });

  test("expands referenced groups to the resources carrying them, plus prefix lists and self", () => {
    expect(reach(nodes, "web").inbound).toEqual([
      { protocol: "tcp", ports: "22", kind: "prefix-list", peer: "pl-admin", viaGroupId: "sg-web" },
      { protocol: "tcp", ports: "443", kind: "resource", peer: "alb", peerName: "fixture-alb", viaGroupId: "sg-web" },
      { protocol: "tcp", ports: "5000", kind: "security-group", peer: "sg-unused", viaGroupId: "sg-web" },
      { protocol: "tcp", ports: "9000-9100", kind: "self", peer: "sg-web", viaGroupId: "sg-web" },
    ]);
  });

  test("is unknown when a resource's security groups could not be read", () => {
    const [partial] = computeReachability([node("x", "x", ["sg-alb", "sg-missing"])], groups);
    const [none] = computeReachability([node("y", "y", ["sg-alb"])], []);

    expect(reachabilitySchema.parse(partial?.attrs.reachability).state).toBe("unknown");
    expect(reachabilitySchema.parse(none?.attrs.reachability)).toEqual({ state: "unknown", inbound: [], outbound: [] });
  });

  test("leaves resources without security groups unchanged", () => {
    expect(nodes.find((entry) => entry.id === "bucket")?.attrs.reachability).toBeUndefined();
  });

  test("formats port ranges and all-traffic", () => {
    expect(portText({ protocol: "-1" })).toBe("all");
    expect(portText({ protocol: "icmp", fromPort: -1, toPort: -1 })).toBe("all");
    expect(portText({ protocol: "tcp", fromPort: 80, toPort: 80 })).toBe("80");
    expect(portText({ protocol: "udp", fromPort: 1000, toPort: 2000 })).toBe("1000-2000");
  });

  test("adds no edges inside graph building", () => {
    const result = { nodes: [node("arn:alb", "alb", ["sg-alb"]), node("arn:web", "web", ["sg-web"])], edges: [], warnings: [] };
    const input = { partition: "aws-us-gov" as const, regions: [region] };
    const without = buildNetworkGraph({ ...input, results: [result] });
    const withGroups = buildNetworkGraph({ ...input, results: [{ ...result, securityGroups: groups }] });

    expect(withGroups.graph.edges).toEqual(without.graph.edges);
    expect(withGroups.graph.nodes.find((entry) => entry.id === "arn:web")?.attrs.reachability).toBeDefined();
  });
});
