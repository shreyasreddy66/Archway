import { describe, expect, jest, test } from "@jest/globals";
import type { AwsCredentialIdentityProvider } from "@smithy/types";

import {
  CredentialResolutionError,
  hasAwsCredentialEnvironment,
  resolveCredentialProvider,
} from "./credentials.js";

const fixtureCredentials = {
  accessKeyId: "fixture-access-key",
  secretAccessKey: "fixture-secret-key",
  sessionToken: "fixture-session-token",
} as const;

const provider = (): AwsCredentialIdentityProvider => () =>
  Promise.resolve(fixtureCredentials);

const dependencies = () => ({
  assumeRoleProvider: jest.fn((input: unknown) => {
    void input;
    return provider();
  }),
  defaultProvider: jest.fn(() => provider()),
  environmentProvider: jest.fn(() => provider()),
  profileProvider: jest.fn(() => provider()),
});

describe("credential resolution", () => {
  test("detects any static credential environment variable", () => {
    expect(hasAwsCredentialEnvironment({ AWS_ACCESS_KEY_ID: "fixture" })).toBe(
      true,
    );
    expect(hasAwsCredentialEnvironment({ AWS_SESSION_TOKEN: "fixture" })).toBe(
      true,
    );
    expect(hasAwsCredentialEnvironment({ AWS_PROFILE: "profile" })).toBe(false);
  });

  test("environment credentials win over a selected profile", async () => {
    const fakes = dependencies();
    const resolved = resolveCredentialProvider(
      {
        environment: { AWS_ACCESS_KEY_ID: "fixture" },
        profile: "ignored-profile",
      },
      fakes,
    );

    expect(resolved.source).toBe("environment");
    expect(fakes.environmentProvider).toHaveBeenCalledTimes(1);
    expect(fakes.profileProvider).not.toHaveBeenCalled();
    await expect(resolved.provider()).resolves.toEqual(fixtureCredentials);
  });

  test("uses a selected profile when environment credentials are absent", () => {
    const fakes = dependencies();
    const resolved = resolveCredentialProvider(
      { environment: {}, profile: " selected-profile " },
      fakes,
    );

    expect(resolved.source).toBe("profile");
    expect(fakes.profileProvider).toHaveBeenCalledWith("selected-profile");
    expect(fakes.defaultProvider).not.toHaveBeenCalled();
  });

  test("uses the default chain when no environment credentials or profile exist", () => {
    const fakes = dependencies();
    const resolved = resolveCredentialProvider({ environment: {} }, fakes);

    expect(resolved.source).toBe("default");
    expect(fakes.defaultProvider).toHaveBeenCalledTimes(1);
  });

  test("layers assume-role over the chosen base provider", () => {
    const fakes = dependencies();
    const resolved = resolveCredentialProvider(
      {
        environment: {},
        profile: "base-profile",
        roleArn: "arn:aws:iam::111122223333:role/TargetRole",
        externalId: "fixture-external-id",
      },
      fakes,
    );

    expect(resolved).toMatchObject({
      baseSource: "profile",
      source: "assume-role",
    });
    expect(fakes.assumeRoleProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        externalId: "fixture-external-id",
        roleArn: "arn:aws:iam::111122223333:role/TargetRole",
      }),
    );
  });

  test("omits an absent external ID from assume-role input", () => {
    const fakes = dependencies();
    resolveCredentialProvider(
      {
        environment: {},
        roleArn: "arn:aws:iam::111122223333:role/TargetRole",
      },
      fakes,
    );

    const call = fakes.assumeRoleProvider.mock.calls[0]?.[0];
    expect(call).toBeDefined();
    expect(call).not.toHaveProperty("externalId");
  });

  test("sanitizes provider failures", async () => {
    const fakes = dependencies();
    fakes.defaultProvider.mockReturnValue(() =>
      Promise.reject(
        new Error(
          "fixture-access-key fixture-secret-key fixture-session-token fixture-external-id",
        ),
      ),
    );
    const resolved = resolveCredentialProvider({ environment: {} }, fakes);

    await expect(resolved.provider()).rejects.toEqual(
      new CredentialResolutionError(),
    );
    await resolved.provider().catch((error: unknown) => {
      const message = String(error);
      expect(message).not.toContain("fixture-access-key");
      expect(message).not.toContain("fixture-secret-key");
      expect(message).not.toContain("fixture-session-token");
      expect(message).not.toContain("fixture-external-id");
    });
  });
});
