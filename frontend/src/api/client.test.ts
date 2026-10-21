import { describe, expect, test } from "@jest/globals";

import { fixtureRulesResponse } from "../test/rulesFixture.js";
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

  test("loads regions for a partition and rejects unsupported partitions", async () => {
    const { calls, fetchImpl } = recordingFetch([jsonResponse(200, { regions: ["us-gov-west-1"] })]);
    const client = createApiClient(fetchImpl);

    await expect(client.getRegions("aws-us-gov")).resolves.toEqual(["us-gov-west-1"]);
    expect(calls[0]?.input).toBe("/api/regions?partition=aws-us-gov");
    await expect(client.getRegions("aws-cn" as "aws")).rejects.toThrow();
  });

  test("starts scans, reporting duplicates, with the external ID only in a header", async () => {
    const jobId = "00000000-0000-4000-8000-000000000042";
    const { calls, fetchImpl } = recordingFetch([jsonResponse(202, { jobId }), jsonResponse(409, { jobId })]);
    const client = createApiClient(fetchImpl);
    const request = {
      accountId: "111122223333",
      regions: ["us-gov-west-1"],
      profile: "gov",
      externalId: "fixture-external-id",
    };

    await expect(client.startScan(request)).resolves.toEqual({ jobId, duplicate: false });
    await expect(client.startScan(request)).resolves.toEqual({ jobId, duplicate: true });
    expect(calls[0]?.init?.body).toBe(
      JSON.stringify({ accountId: "111122223333", regions: ["us-gov-west-1"], profile: "gov" }),
    );
    expect(calls[0]?.init?.headers).toMatchObject({ [externalIdHeader]: "fixture-external-id" });
  });

  test("polls jobs and reads latest scans as hit or miss", async () => {
    const jobId = "00000000-0000-4000-8000-000000000042";
    const job = {
      jobId,
      status: "running",
      accountId: "111122223333",
      regions: ["us-gov-west-1"],
      regionProgress: [{ region: "us-gov-west-1", status: "running" }],
      warnings: [],
    };
    const { calls, fetchImpl } = recordingFetch([
      jsonResponse(200, job),
      jsonResponse(200, { status: "miss", warnings: [] }),
      jsonResponse(200, { status: "hit", scan: { bad: true }, warnings: [] }),
    ]);
    const client = createApiClient(fetchImpl);

    await expect(client.getScanJob(jobId)).resolves.toEqual(job);
    await expect(client.getLatestScan("111122223333", ["us-gov-east-1", "us-gov-west-1"])).resolves.toEqual({
      scan: undefined,
      warnings: [],
    });
    expect(calls[1]?.input).toBe(
      "/api/scans/latest?accountId=111122223333&regions=us-gov-east-1%2Cus-gov-west-1",
    );
    await expect(client.getLatestScan("111122223333", ["us-gov-west-1"])).rejects.toThrow("unexpected response");
  });

  test("loads the rules response and rejects malformed rules", async () => {
    const { calls, fetchImpl } = recordingFetch([
      jsonResponse(200, fixtureRulesResponse("example")),
      jsonResponse(200, { status: "ok", source: "user", fileName: "x.yaml", rules: { system: {} } }),
    ]);
    const client = createApiClient(fetchImpl);

    await expect(client.getRules()).resolves.toEqual(fixtureRulesResponse("example"));
    expect(calls[0]?.input).toBe("/api/rules");
    await expect(client.getRules()).rejects.toThrow("unexpected response");
  });

  test("reads an account's rules, lists rules files, and saves a choice in a JSON body", async () => {
    const { calls, fetchImpl } = recordingFetch([
      jsonResponse(200, fixtureRulesResponse()),
      jsonResponse(200, { files: [{ id: "a.yaml", fileName: "a.yaml", source: "user", status: "ok", tagPrefix: "A" }] }),
      jsonResponse(200, { accountId: "111122223333", id: "a.yaml" }),
      jsonResponse(400, { error: "Unknown rules file" }),
    ]);
    const client = createApiClient(fetchImpl);

    await client.getRules("111122223333");
    expect(calls[0]?.input).toBe("/api/rules?accountId=111122223333");
    expect(await client.getRulesFiles()).toEqual([{ id: "a.yaml", fileName: "a.yaml", source: "user", status: "ok", tagPrefix: "A" }]);
    await client.chooseRules("111122223333", "a.yaml");
    expect(calls[2]?.input).toBe("/api/accounts/111122223333/rules");
    expect(calls[2]?.init).toMatchObject({ method: "PUT", body: JSON.stringify({ id: "a.yaml" }) });
    await expect(client.chooseRules("111122223333", "missing.yaml")).rejects.toThrow("Unknown rules file");
  });
});
