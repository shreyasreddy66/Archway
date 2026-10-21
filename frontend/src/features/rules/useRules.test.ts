import { describe, expect, test } from "@jest/globals";
import { renderHook, waitFor } from "@testing-library/react";

import { ApiError, type ApiClient } from "../../api/client.js";
import { fixtureRulesResponse } from "../../test/rulesFixture.js";
import { readyRules, useRules } from "./useRules.js";

const clientWith = (getRules: ApiClient["getRules"]): ApiClient => ({ getRules }) as unknown as ApiClient;

describe("useRules", () => {
  test("starts loading and derives tag keys from the rules file", async () => {
    const { result } = renderHook(() => useRules(clientWith(() => Promise.resolve(fixtureRulesResponse()))));
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(readyRules(result.current)).toMatchObject({
      tagKeys: { subsystem: "Fixture.Subsystem", connectsTo: "Fixture.ConnectsTo" },
      delimiter: ":",
      source: "user",
    });
  });

  test("reports the example source", async () => {
    const { result } = renderHook(() => useRules(clientWith(() => Promise.resolve(fixtureRulesResponse("example")))));
    await waitFor(() => expect(readyRules(result.current)?.source).toBe("example"));
  });

  test("passes an invalid file through and is not ready", async () => {
    const invalid = { status: "invalid", source: "user", fileName: "tag-rules.yaml", error: "system.tagPrefix: Required" } as const;
    const { result } = renderHook(() => useRules(clientWith(() => Promise.resolve(invalid))));
    await waitFor(() => expect(result.current).toEqual(invalid));
    expect(readyRules(result.current)).toBeUndefined();
  });

  test("turns fetch failures into fixed messages", async () => {
    const { result } = renderHook(() => useRules(clientWith(() => Promise.reject(new ApiError("Unable to read the rules file", 500)))));
    await waitFor(() => expect(result.current).toEqual({ status: "error", message: "Unable to read the rules file" }));
    const other = renderHook(() => useRules(clientWith(() => Promise.reject(new Error("C:\\secret")))));
    await waitFor(() => expect(other.result.current).toEqual({ status: "error", message: "Unable to load the rules file" }));
  });

  test("stays loading without a client", () => {
    const { result } = renderHook(() => useRules(undefined));
    expect(result.current.status).toBe("loading");
  });

  test("re-reads the rules for a new account or a new version, passing the account ID", async () => {
    const seen: Array<string | undefined> = [];
    const client = clientWith((accountId) => {
      seen.push(accountId);
      return Promise.resolve(fixtureRulesResponse());
    });
    const { result, rerender } = renderHook(({ accountId, version }) => useRules(client, accountId, version), {
      initialProps: { accountId: undefined as string | undefined, version: 0 },
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    rerender({ accountId: "111122223333", version: 0 });
    await waitFor(() => expect(seen).toEqual([undefined, "111122223333"]));
    rerender({ accountId: "111122223333", version: 1 });
    await waitFor(() => expect(seen).toEqual([undefined, "111122223333", "111122223333"]));
    expect(result.current.status).toBe("ready");
  });
});
