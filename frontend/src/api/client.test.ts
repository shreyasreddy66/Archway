import { describe, expect, test } from "@jest/globals";

import { ApiError, createApiClient, externalIdHeader } from "./client.js";

type Call = Readonly<{ input: string; init: RequestInit | undefined }>;

const jsonResponse = (status: number, body: unknown): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  }) as Response;

const recordingFetch = (responses: Response[]) => {
  const calls: Call[] = [];
  const fetchImpl = (input: string, init?: RequestInit): Promise<Response> => {
    calls.push({ input, init });
    const response = responses.shift();
    return response === undefined ? Promise.reject(new Error("no response")) : Promise.resolve(response);
  };
  return { calls, fetchImpl };
};

const identity = {
  accountId: "111122223333",
  principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
  partition: "aws-us-gov",
};

describe("API client", () => {
  test("confirms identity with query values and the external ID only in a header", async () => {
    const { calls, fetchImpl } = recordingFetch([jsonResponse(200, identity)]);
    const client = createApiClient(fetchImpl);

    await expect(
      client.confirmIdentity({
        region: "us-gov-west-1",
        profile: "gov",
        roleArn: "arn:aws-us-gov:iam::111122223333:role/ExampleRole",
        externalId: "fixture-external-id",
      }),
    ).resolves.toEqual(identity);
    const [call] = calls;
    expect(call?.input).toBe(
      "/api/identity?region=us-gov-west-1&profile=gov&roleArn=arn%3Aaws-us-gov%3Aiam%3A%3A111122223333%3Arole%2FExampleRole",
    );
    expect(call?.input).not.toContain("fixture-external-id");
    expect(call?.init).toMatchObject({
      credentials: "same-origin",
      headers: { [externalIdHeader]: "fixture-external-id" },
    });
  });

  test("omits empty optional values from the default-chain request", async () => {
    const { calls, fetchImpl } = recordingFetch([jsonResponse(200, identity)]);
    await createApiClient(fetchImpl).confirmIdentity({ region: "us-gov-west-1", externalId: "" });

    expect(calls[0]?.input).toBe("/api/identity?region=us-gov-west-1");
    expect(calls[0]?.init?.headers).toBeUndefined();
  });

  test("loads profiles and saves targets with only label, profile, and role ARN", async () => {
    const target = { label: "Gov", profile: "gov", roleArn: "arn:aws-us-gov:iam::111122223333:role/R" };
    const { calls, fetchImpl } = recordingFetch([
      jsonResponse(200, { usingEnvironmentCredentials: false, profileSelectionEnabled: true, profiles: [] }),
      jsonResponse(200, { targets: [target] }),
    ]);
    const client = createApiClient(fetchImpl);

    await expect(client.getProfiles()).resolves.toMatchObject({ profileSelectionEnabled: true });
    await expect(client.saveTargets([target])).resolves.toEqual([target]);
    expect(calls[1]?.init).toMatchObject({ method: "PUT", body: JSON.stringify({ targets: [target] }) });
  });

  test("surfaces the server's sanitized error text", async () => {
    const { fetchImpl } = recordingFetch([jsonResponse(502, { error: "Unable to confirm the AWS identity" })]);
    const failure = createApiClient(fetchImpl).confirmIdentity({ region: "us-gov-west-1", externalId: "secret-x" });

    await expect(failure).rejects.toEqual(new ApiError("Unable to confirm the AWS identity", 502));
    await expect(failure).rejects.not.toThrow("secret-x");
  });

  test("rejects malformed responses and unreachable servers", async () => {
    const malformed = recordingFetch([jsonResponse(200, { accountId: "1" })]);
    await expect(createApiClient(malformed.fetchImpl).confirmIdentity({ region: "us-gov-west-1" })).rejects.toThrow(
      "unexpected response",
    );
    const offline = recordingFetch([]);
    await expect(createApiClient(offline.fetchImpl).getTargets()).rejects.toThrow("unreachable");
  });
});
