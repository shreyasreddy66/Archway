import { describe, expect, jest, test } from "@jest/globals";
import { NodeHttpHandler } from "@smithy/node-http-handler";

import { buildAwsClientConfig, parseFipsEnvironmentValue } from "./clientConfig.js";
import type { EndpointOverrides } from "./endpoints.js";

const noOverrides: EndpointOverrides = {};

const baseInput = {
  environment: {},
  overrides: noOverrides,
  partition: "aws-us-gov",
  region: "us-gov-west-1",
  service: "ec2",
} as const;

describe("AWS client configuration", () => {
  test("always selects adaptive retry mode", async () => {
    await expect(buildAwsClientConfig(baseInput)).resolves.toMatchObject({
      region: "us-gov-west-1",
      retryMode: "adaptive",
    });
  });

  test("applies an endpoint override and makes it win over FIPS", async () => {
    const config = await buildAwsClientConfig({
      ...baseInput,
      environment: { AWS_USE_FIPS_ENDPOINT: "true" },
      overrides: {
        "aws-us-gov": {
          ec2: {
            "us-gov-west-1": "https://ec2.override.example.invalid",
          },
        },
      },
    });

    expect(config.endpoint).toBe("https://ec2.override.example.invalid");
    expect(config.useFipsEndpoint).toBe(false);
  });

  test("finds a region's override before the partition is known", async () => {
    const overrides: EndpointOverrides = {
      aws: { sts: { "us-east-1": "https://sts.commercial.example.invalid" } },
      "aws-iso-b": { sts: { "us-isob-east-1": "https://sts.isob.example.invalid" } },
    };
    const withoutPartition = { environment: {} } as const;

    await expect(
      buildAwsClientConfig({ ...withoutPartition, overrides, region: "us-isob-east-1", service: "sts" }),
    ).resolves.toMatchObject({ endpoint: "https://sts.isob.example.invalid" });
    await expect(
      buildAwsClientConfig({ ...withoutPartition, overrides, region: "us-gov-west-1", service: "sts" }),
    ).resolves.not.toHaveProperty("endpoint");
  });

  test("leaves endpoint resolution to the SDK when no override exists", async () => {
    await expect(buildAwsClientConfig(baseInput)).resolves.toEqual({
      region: "us-gov-west-1",
      retryMode: "adaptive",
    });
  });

  test.each([
    ["true", true],
    ["TRUE", true],
    ["1", true],
    ["false", false],
    ["False", false],
    ["0", false],
    [undefined, undefined],
  ])("interprets FIPS value %s", (value, expected) => {
    expect(parseFipsEnvironmentValue(value)).toBe(expected);
  });

  test("rejects an invalid FIPS value", () => {
    expect(() => parseFipsEnvironmentValue("sometimes")).toThrow(
      "AWS_USE_FIPS_ENDPOINT",
    );
  });

  test("loads an injected CA bundle into the request-handler factory", async () => {
    const reads: Array<readonly [string, string]> = [];
    const certificates: string[] = [];
    const handler = new NodeHttpHandler();
    const createRequestHandler = jest.fn((certificateAuthority: string) => {
      certificates.push(certificateAuthority);
      return handler;
    });

    const config = await buildAwsClientConfig(
      {
        ...baseInput,
        environment: { AWS_CA_BUNDLE: "fixture-ca.pem" },
      },
      {
        createRequestHandler,
        readTextFile: (path, encoding) => {
          reads.push([path, encoding]);
          return Promise.resolve("fixture certificate contents");
        },
      },
    );

    expect(reads).toEqual([["fixture-ca.pem", "utf8"]]);
    expect(certificates).toEqual(["fixture certificate contents"]);
    expect(config.requestHandler).toBe(handler);
  });

  test("sanitizes an unreadable CA bundle error", async () => {
    const failure = buildAwsClientConfig(
      {
        ...baseInput,
        environment: { AWS_CA_BUNDLE: "secret-path.pem" },
      },
      {
        readTextFile: () =>
          Promise.reject(new Error("secret-path.pem contains sensitive text")),
      },
    );

    await expect(failure).rejects.toThrow(
      "Unable to read the configured AWS CA bundle",
    );
    await failure.catch((error: unknown) => {
      expect(String(error)).not.toContain("secret-path.pem");
      expect(String(error)).not.toContain("sensitive text");
    });
  });
});
