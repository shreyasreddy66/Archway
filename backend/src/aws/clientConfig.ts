import { readFile } from "node:fs/promises";
import { Agent } from "node:https";
import { NodeHttpHandler } from "@smithy/node-http-handler";

import {
  findEndpointOverrideForRegion,
  getEndpointOverride,
  type EndpointOverrides,
  type SupportedPartition,
} from "./endpoints.js";

type Environment = Readonly<Record<string, string | undefined>>;
type ReadTextFile = (path: string, encoding: "utf8") => Promise<string>;
type RequestHandlerFactory = (certificateAuthority: string) => NodeHttpHandler;

export type AwsClientRuntimeConfig = Readonly<{
  endpoint?: string;
  region: string;
  requestHandler?: NodeHttpHandler;
  retryMode: "adaptive";
  useFipsEndpoint?: boolean;
}>;

export const parseFipsEnvironmentValue = (
  value: string | undefined,
): boolean | undefined => {
  if (value === undefined || value.trim() === "") {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (["true", "1"].includes(normalized)) {
    return true;
  }
  if (["false", "0"].includes(normalized)) {
    return false;
  }
  throw new Error("AWS_USE_FIPS_ENDPOINT must be true, false, 1, or 0");
};

const defaultReadTextFile: ReadTextFile = async (path, encoding) =>
  readFile(path, encoding);

const defaultRequestHandlerFactory: RequestHandlerFactory = (
  certificateAuthority,
) =>
  new NodeHttpHandler({
    httpsAgent: new Agent({ ca: certificateAuthority }),
  });

export const buildAwsClientConfig = async (
  input: Readonly<{
    environment: Environment;
    overrides: EndpointOverrides;
    /** Omitted before the caller's partition is known (identity confirmation). */
    partition?: SupportedPartition;
    region: string;
    service: string;
  }>,
  dependencies: Readonly<{
    createRequestHandler?: RequestHandlerFactory;
    readTextFile?: ReadTextFile;
  }> = {},
): Promise<AwsClientRuntimeConfig> => {
  const endpoint =
    input.partition === undefined
      ? findEndpointOverrideForRegion(input.overrides, input.service, input.region)
      : getEndpointOverride(input.overrides, input.partition, input.service, input.region);
  const fipsSetting = parseFipsEnvironmentValue(
    input.environment.AWS_USE_FIPS_ENDPOINT,
  );
  const config: {
    endpoint?: string;
    region: string;
    requestHandler?: NodeHttpHandler;
    retryMode: "adaptive";
    useFipsEndpoint?: boolean;
  } = {
    region: input.region,
    retryMode: "adaptive",
  };

  if (endpoint !== undefined) {
    config.endpoint = endpoint;
    config.useFipsEndpoint = false;
  } else if (fipsSetting !== undefined) {
    config.useFipsEndpoint = fipsSetting;
  }

  const caBundlePath = input.environment.AWS_CA_BUNDLE?.trim();
  if (caBundlePath !== undefined && caBundlePath !== "") {
    const readTextFile = dependencies.readTextFile ?? defaultReadTextFile;
    let certificateAuthority: string;
    try {
      certificateAuthority = await readTextFile(caBundlePath, "utf8");
    } catch {
      throw new Error("Unable to read the configured AWS CA bundle");
    }
    const createRequestHandler =
      dependencies.createRequestHandler ?? defaultRequestHandlerFactory;
    config.requestHandler = createRequestHandler(certificateAuthority);
  }

  return config;
};
