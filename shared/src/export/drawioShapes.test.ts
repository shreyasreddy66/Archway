import { describe, expect, test } from "@jest/globals";

import { drawioContainerTypes, drawioStyleFor, drawioStyledTypes, fallbackStyle } from "./drawioShapes.js";

const style = (type: string, attrs: Record<string, string | boolean> = {}): string => drawioStyleFor({ type, attrs });

describe("draw.io AWS 4 styles", () => {
  test("containers use AWS 4 group styles that hold children", () => {
    for (const type of drawioContainerTypes) {
      expect(style(type)).toContain("container=1;");
    }
    expect(style("container:region")).toContain("grIcon=mxgraph.aws4.group_region;");
    expect(style("ec2:vpc")).toContain("grIcon=mxgraph.aws4.group_vpc2;");
  });

  test("subnets split into public and private; network load balancers get their own shape", () => {
    expect(style("ec2:subnet", { mapPublicIpOnLaunch: true })).toContain("strokeColor=#7AA116;");
    expect(style("ec2:subnet")).toContain("strokeColor=#00A4A6;");
    expect(style("elb:load-balancer")).toContain("shape=mxgraph.aws4.application_load_balancer;");
    expect(style("elb:load-balancer", { loadBalancerType: "network" })).toContain("shape=mxgraph.aws4.network_load_balancer;");
  });

  test("resources use built-in AWS 4 shapes; unknown types fall back", () => {
    expect(style("ec2:instance")).toContain("shape=mxgraph.aws4.instance2;");
    expect(style("rds:db-cluster")).toContain("resIcon=mxgraph.aws4.aurora;");
    expect(style("external:declared")).toBe(fallbackStyle);
  });

  test("no style references a URL or an embedded image", () => {
    for (const type of [...drawioStyledTypes, "external:declared"]) {
      expect(style(type)).not.toMatch(/https?:|image=|data:/u);
      expect(style(type)).toMatch(/^([A-Za-z]+=[^;]*;)+$/u);
    }
  });
});
