import { afterEach, describe, expect, test } from "@jest/globals";
import type { AwsIdentity } from "@aws-diagrammer/shared";
import type { FastifyInstance } from "fastify";

import type { IdentityRequest } from "../../aws/identity.js";
import { createApp } from "../app.js";
import { authorityFromAddress } from "../requestPolicy.js";
import { createSessionManager } from "../session.js";
import { serverListenOptions } from "../start.js";
import { externalIdHeader, type ConfirmIdentity } from "./identity.js";

const identity: AwsIdentity = {
  accountId: "111122223333",
  alias: "fixture-account",
  principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
  partition: "aws-us-gov",
};

let apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps = [];
});

const start = async (confirm: ConfirmIdentity) => {
  const sessions = createSessionManager();
  const app = await createApp(sessions, { confirmIdentity: confirm });
  apps.push(app);
  await app.listen({ ...serverListenOptions });
  const host = authorityFromAddress(app.server.address()) ?? "";
  const bootstrap = await app.inject({
    method: "GET",
    url: `/bootstrap?token=${sessions.createBootstrapToken()}`,
    headers: { host },
  });
  const setCookie = bootstrap.headers["set-cookie"];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie)?.split(";", 1)[0] ?? "";
  return { app, headers: { host, origin: `http://${host}`, cookie } };
};

describe("GET /api/identity", () => {
  test("returns the confirmed identity for validated input", async () => {
    const calls: IdentityRequest[] = [];
    const { app, headers } = await start((request) => {
      calls.push(request);
      return Promise.resolve(identity);
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/identity?region=us-gov-west-1&profile=gov&roleArn=arn:aws-us-gov:iam::111122223333:role/ExampleRole",
      headers: { ...headers, [externalIdHeader]: "fixture-external-id" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(identity);
    expect(calls).toEqual([
      {
        region: "us-gov-west-1",
        profile: "gov",
        roleArn: "arn:aws-us-gov:iam::111122223333:role/ExampleRole",
        externalId: "fixture-external-id",
      },
    ]);
    expect(response.body).not.toContain("fixture-external-id");
  });

  test.each([
    "/api/identity",
    "/api/identity?region=nowhere",
    "/api/identity?region=us-gov-west-1&roleArn=not-an-arn",
    "/api/identity?region=us-gov-west-1&accessKeyId=x",
  ])("rejects invalid query input: %s", async (url) => {
    const { app, headers } = await start(() => Promise.resolve(identity));
    const response = await app.inject({ method: "GET", url, headers });
    expect(response.statusCode).toBe(400);
  });

  test("rejects a malformed external ID header", async () => {
    const { app, headers } = await start(() => Promise.resolve(identity));
    const response = await app.inject({
      method: "GET",
      url: "/api/identity?region=us-gov-west-1",
      headers: { ...headers, [externalIdHeader]: "bad id with spaces" },
    });
    expect(response.statusCode).toBe(400);
  });

  test("requires the session cookie and the Host/Origin policy", async () => {
    let called = false;
    const { app, headers } = await start(() => {
      called = true;
      return Promise.resolve(identity);
    });
    const url = "/api/identity?region=us-gov-west-1";

    const noCookie = await app.inject({ method: "GET", url, headers: { ...headers, cookie: "" } });
    const foreignOrigin = await app.inject({
      method: "GET",
      url,
      headers: { ...headers, origin: "http://attacker.test" },
    });
    const foreignHost = await app.inject({
      method: "GET",
      url,
      headers: { ...headers, host: "attacker.test:80" },
    });

    expect(noCookie.statusCode).toBe(401);
    expect(foreignOrigin.statusCode).toBe(403);
    expect(foreignHost.statusCode).toBe(403);
    expect(called).toBe(false);
  });

  test("converts an identity failure to a sanitized HTTP error", async () => {
    const { app, headers } = await start(() => Promise.reject(new Error("secret-detail AKIA...")));
    const response = await app.inject({
      method: "GET",
      url: "/api/identity?region=us-gov-west-1",
      headers,
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({ error: "Unable to confirm the AWS identity" });
    expect(response.body).not.toContain("secret-detail");
  });
});
