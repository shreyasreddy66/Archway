import { describe, expect, test } from "@jest/globals";

import {
  authorityFromAddress,
  evaluateRequestPolicy,
  isAllowedHost,
  isAllowedOrigin,
  parseAuthority,
  type PolicyRequest,
} from "./requestPolicy.js";

const authority = "127.0.0.1:49152";

const request = (overrides: Partial<PolicyRequest>): PolicyRequest => ({
  method: "GET",
  url: "/",
  host: authority,
  origin: undefined,
  secFetchSite: undefined,
  ...overrides,
});

describe("parseAuthority", () => {
  test("canonicalizes valid authorities with explicit ports", () => {
    expect(parseAuthority("127.0.0.1:49152")).toBe("127.0.0.1:49152");
    expect(parseAuthority("LOCALHOST:8080")).toBe("localhost:8080");
    expect(parseAuthority("[::1]:3000")).toBe("[::1]:3000");
  });

  test.each([
    "",
    "127.0.0.1",
    "127.0.0.1:",
    "127.0.0.1:0",
    "127.0.0.1:65536",
    "127.0.0.1:080",
    "127.0.0.256:80",
    "user@127.0.0.1:80",
    "127.0.0.1:80/path",
    "127.0.0.1 :80",
    ":80",
    "::1:80",
    "-bad.example:80",
  ])("rejects malformed authority %p", (value) => {
    expect(parseAuthority(value)).toBeUndefined();
  });
});

describe("authorityFromAddress", () => {
  test("uses the actual bound address and port", () => {
    expect(authorityFromAddress({ address: "127.0.0.1", family: "IPv4", port: 49152 })).toBe(
      authority,
    );
    expect(authorityFromAddress({ address: "::1", family: "IPv6", port: 3000 })).toBe(
      "[::1]:3000",
    );
  });

  test("fails closed before the server is bound", () => {
    expect(authorityFromAddress(null)).toBeUndefined();
    expect(authorityFromAddress("/tmp/socket")).toBeUndefined();
  });
});

describe("Host checks", () => {
  test.each([
    ["foreign host", "example.test:49152"],
    ["deceptive suffix", "127.0.0.1.attacker.test:49152"],
    ["localhost alias", "localhost:49152"],
    ["wrong port", "127.0.0.1:49153"],
    ["missing port", "127.0.0.1"],
    ["malformed host", "127.0.0.1:49152:1"],
    ["missing host", undefined],
  ])("rejects %s", (_label, host) => {
    expect(isAllowedHost(host, authority)).toBe(false);
    expect(evaluateRequestPolicy(request({ host }), authority).allowed).toBe(false);
  });

  test("rejects every request when the server has no bound authority", () => {
    expect(evaluateRequestPolicy(request({}), undefined).allowed).toBe(false);
  });
});

describe("Origin checks", () => {
  test("accepts only the exact session origin", () => {
    expect(isAllowedOrigin(`http://${authority}`, authority)).toBe(true);
  });

  test.each([
    ["foreign origin", "http://example.test:49152"],
    ["wrong scheme", `https://${authority}`],
    ["wrong port", "http://127.0.0.1:49153"],
    ["default port", "http://127.0.0.1"],
    ["opaque origin", "null"],
    ["origin with path", `http://${authority}/x`],
  ])("rejects %s on API requests", (_label, origin) => {
    expect(isAllowedOrigin(origin, authority)).toBe(false);
    expect(
      evaluateRequestPolicy(request({ url: "/api/session-check", origin }), authority).allowed,
    ).toBe(false);
  });
});

describe("evaluateRequestPolicy", () => {
  test("accepts static and SPA GET requests with a valid Host and no Origin", () => {
    expect(evaluateRequestPolicy(request({ url: "/" }), authority)).toEqual({ allowed: true });
    expect(evaluateRequestPolicy(request({ url: "/scans/latest" }), authority)).toEqual({
      allowed: true,
    });
  });

  test("accepts an API request with the exact Origin", () => {
    expect(
      evaluateRequestPolicy(
        request({ url: "/api/session-check", origin: `http://${authority}` }),
        authority,
      ),
    ).toEqual({ allowed: true });
  });

  test("accepts an API request with Sec-Fetch-Site same-origin and no Origin", () => {
    expect(
      evaluateRequestPolicy(
        request({ url: "/api/session-check", secFetchSite: "same-origin" }),
        authority,
      ),
    ).toEqual({ allowed: true });
  });

  test("rejects an API request with neither Origin nor same-origin Fetch Metadata", () => {
    expect(evaluateRequestPolicy(request({ url: "/api/session-check" }), authority).allowed).toBe(
      false,
    );
    expect(
      evaluateRequestPolicy(request({ url: "/api/session-check", secFetchSite: "none" }), authority)
        .allowed,
    ).toBe(false);
  });

  test("rejects cross-site Fetch Metadata even with a matching Origin", () => {
    expect(
      evaluateRequestPolicy(
        request({
          url: "/api/session-check",
          origin: `http://${authority}`,
          secFetchSite: "cross-site",
        }),
        authority,
      ).allowed,
    ).toBe(false);
  });

  test("requires a same-origin signal for non-GET requests outside the API", () => {
    expect(evaluateRequestPolicy(request({ method: "POST", url: "/" }), authority).allowed).toBe(
      false,
    );
    expect(
      evaluateRequestPolicy(
        request({ method: "POST", url: "/", origin: `http://${authority}` }),
        authority,
      ).allowed,
    ).toBe(true);
  });

  test("treats query-only API paths as API requests", () => {
    expect(evaluateRequestPolicy(request({ url: "/api?x=1" }), authority).allowed).toBe(false);
  });
});
