import type { Edge, Node } from "@aws-diagrammer/shared";

/** Gateway endpoint service (last service-name segment) → node type it reaches. */
const servedTypes: Readonly<Record<string, string>> = {
  s3: "s3:bucket",
  dynamodb: "dynamodb:table",
};

/**
 * The service a gateway endpoint serves, from the last segment of its service
 * name (e.g. `<prefix>.<region>.s3` → `s3`), so no partition domain is assumed.
 */
export const gatewayEndpointService = (endpoint: Node): string | undefined => {
  if (endpoint.type !== "ec2:vpc-endpoint" || endpoint.attrs.endpointType !== "Gateway") {
    return undefined;
  }
  const serviceName = endpoint.attrs.serviceName;
  return typeof serviceName === "string" ? serviceName.slice(serviceName.lastIndexOf(".") + 1) : undefined;
};

/**
 * Connects S3 buckets and DynamoDB tables to the gateway endpoint for their
 * service in the same region (spec, "Data stores"), as `endpoint` edges in
 * traffic direction: endpoint → data store.
 */
export const gatewayEndpointEdges = (nodes: readonly Node[]): Edge[] => {
  const edges: Edge[] = [];
  for (const endpoint of nodes) {
    const service = gatewayEndpointService(endpoint);
    const servedType = service === undefined ? undefined : servedTypes[service];
    if (servedType === undefined) {
      continue;
    }
    for (const store of nodes.filter((node) => node.type === servedType && node.region === endpoint.region)) {
      edges.push({ source: endpoint.id, target: store.id, kind: "endpoint", origin: "discovered" });
    }
  }
  return edges;
};
