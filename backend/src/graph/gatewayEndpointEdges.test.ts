import { describe, expect, test } from "@jest/globals";
import type { Node } from "@aws-diagrammer/shared";

import { buildNetworkGraph } from "./buildNetworkGraph.js";
import { gatewayEndpointEdges, gatewayEndpointService } from "./gatewayEndpointEdges.js";

const node = (id: string, type: string, region: string, attrs: Node["attrs"] = {}): Node => ({
  id,
  type,
  name: id,
  region,
  attachments: [],
  tags: {},
  tagReadState: "unknown",
  attrs,
});

const west = "us-gov-west-1";
const east = "us-gov-east-1";
const s3Endpoint = node("vpce-s3", "ec2:vpc-endpoint", west, { endpointType: "Gateway", serviceName: "fixture.service.s3" });
const ddbEndpoint = node("vpce-ddb", "ec2:vpc-endpoint", west, {
  endpointType: "Gateway",
  serviceName: "com.example-partition.us-gov-west-1.dynamodb",
});
const interfaceEndpoint = node("vpce-sts", "ec2:vpc-endpoint", west, { endpointType: "Interface", serviceName: "fixture.service.s3" });

describe("gatewayEndpointEdges", () => {
  test("connects buckets and tables to the gateway endpoint for their service in the same region", () => {
    const edges = gatewayEndpointEdges([
      s3Endpoint,
      ddbEndpoint,
      interfaceEndpoint,
      node("bucket-west", "s3:bucket", west),
      node("bucket-east", "s3:bucket", east),
      node("table-west", "dynamodb:table", west),
    ]);

    expect(edges).toEqual([
      { source: "vpce-s3", target: "bucket-west", kind: "endpoint", origin: "discovered" },
      { source: "vpce-ddb", target: "table-west", kind: "endpoint", origin: "discovered" },
    ]);
  });

  test("emits nothing without a matching gateway endpoint", () => {
    expect(gatewayEndpointEdges([interfaceEndpoint, node("bucket-west", "s3:bucket", west)])).toEqual([]);
    expect(gatewayEndpointEdges([node("table-west", "dynamodb:table", west)])).toEqual([]);
  });

  test("reads the service from the last service-name segment, not a partition domain", () => {
    expect(gatewayEndpointService(s3Endpoint)).toBe("s3");
    expect(gatewayEndpointService(ddbEndpoint)).toBe("dynamodb");
    expect(gatewayEndpointService(interfaceEndpoint)).toBeUndefined();
  });

  test("runs inside graph building", () => {
    const vpc = node("arn:vpc", "ec2:vpc", west);
    const endpoint = { ...s3Endpoint, id: "arn:vpce-s3", parentId: "arn:vpc" };
    const { graph } = buildNetworkGraph({
      partition: "aws-us-gov",
      regions: [west],
      results: [{ nodes: [vpc, endpoint, node("arn:bucket", "s3:bucket", west)], edges: [], warnings: [] }],
    });
    expect(graph.edges).toContainEqual({ source: "arn:vpce-s3", target: "arn:bucket", kind: "endpoint", origin: "discovered" });
  });
});
