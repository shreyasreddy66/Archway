import { beforeAll, describe, expect, test } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { ApiClient } from "./api/client.js";
import App from "./App.js";
import { installReactFlowEnvironment } from "./test/reactFlowEnvironment.js";
import { fixtureRules, fixtureRulesResponse } from "./test/rulesFixture.js";
import { calciteAssetPath, configureCalciteAssets } from "./calcite.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const frontendRoot = resolve(currentDirectory, "..");

beforeAll(() => {
  // The canvas renders once a cached scan loads; React Flow needs these browser APIs.
  installReactFlowEnvironment();
});

describe("offline Calcite application shell", () => {
  test("renders accessible application, header, navigation, and main landmarks", () => {
    render(<App />);

    expect(screen.getByRole("application").getAttribute("aria-label")).toBe(
      "AWS Architecture Diagrammer",
    );
    expect(screen.getByRole("banner").textContent).toContain(
      "AWS Architecture Diagrammer",
    );
    expect(screen.getByLabelText("Diagram actions")).not.toBeNull();
    expect(screen.getByRole("main")).not.toBeNull();
    expect(screen.getByRole("region", { name: "Diagram workspace" })).not.toBeNull();
  });

  test("renders loading and accessible error surfaces", () => {
    const { rerender } = render(<App loading />);
    expect(screen.getByRole("status", { name: "Loading architecture" })).not.toBeNull();

    rerender(<App error="Fixture failure" />);
    expect(screen.getByText("Fixture failure")).not.toBeNull();
    expect(
      screen.getByText("Fixture failure").parentElement?.getAttribute("aria-live"),
    ).toBe("assertive");
  });

  test("configures a local Calcite asset path", () => {
    const paths: string[] = [];
    configureCalciteAssets((path) => paths.push(path));

    expect(paths).toEqual([calciteAssetPath]);
    expect(calciteAssetPath).toMatch(/^\/assets\/calcite\//u);
    expect(calciteAssetPath).not.toMatch(/^https?:/iu);
  });

  test("copies Calcite assets where the configured asset path resolves them", async () => {
    const script = (await import(
      pathToFileURL(resolve(frontendRoot, "scripts/copy-calcite-assets.mjs")).href
    )) as { destination: string };

    // Calcite requests `${assetPath}assets/<component>/...` (e.g. t9n messages and icons).
    expect(script.destination).toBe(resolve(frontendRoot, "public", `.${calciteAssetPath}`, "assets"));
  });

  test("contains no remote references in runtime HTML or application styles", async () => {
    const contents = await Promise.all([
      readFile(resolve(frontendRoot, "index.html"), "utf8"),
      readFile(resolve(currentDirectory, "styles.css"), "utf8"),
    ]);

    expect(contents.join("\n")).not.toMatch(/https?:\/\//iu);
    expect(contents.join("\n")).not.toMatch(/@import\s+url/iu);
  });

  test("updates the scan-age header after the cached scan loads", async () => {
    const identity = {
      accountId: "111122223333",
      principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
      partition: "aws-us-gov" as const,
    };
    const client: ApiClient = {
      getProfiles: () =>
        Promise.resolve({ usingEnvironmentCredentials: false, profileSelectionEnabled: true, profiles: [] }),
      getTargets: () => Promise.resolve([]),
      saveTargets: (targets) => Promise.resolve([...targets]),
      confirmIdentity: () => Promise.resolve(identity),
      getRegions: () => Promise.resolve(["us-gov-west-1"]),
      startScan: () => Promise.reject(new Error("not used")),
      getScanJob: () => Promise.reject(new Error("not used")),
      getLatestScan: (_account, regions) =>
        Promise.resolve({
          scan:
            regions.length === 0
              ? undefined
              : {
                  schemaVersion: 1 as const,
                  scanId: "00000000-0000-4000-8000-000000000001",
                  scannedAt: "2026-10-20T15:55:00.000Z",
                  appVersion: "0.1.0",
                  identity,
                  regions: [...regions],
                  graph: { nodes: [], edges: [] },
                  warnings: [],
                },
          warnings: [],
        }),
      getRules: () => Promise.resolve(fixtureRulesResponse()),
      getRulesFiles: () => Promise.resolve([]),
      chooseRules: () => Promise.resolve(),
    };
    render(<App client={client} now={() => new Date("2026-10-20T16:00:00.000Z")} />);

    fireEvent.change(await screen.findByLabelText("Region for identity check", { selector: "input" }), {
      target: { value: "us-gov-west-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check identity" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm account" }));

    expect(await screen.findByText("No cached scan")).not.toBeNull();
    expect(await screen.findByText("Scanned 5 minutes ago")).not.toBeNull();
    expect(screen.getByRole("banner").textContent).toContain("Account 111122223333");
  });

  test("switching the account's rules file re-reads the rules without any scan request", async () => {
    const identity = {
      accountId: "111122223333",
      principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
      partition: "aws-us-gov" as const,
    };
    const calls = { latest: 0, start: 0, rules: [] as Array<string | undefined>, chosen: [] as string[] };
    const client: ApiClient = {
      getProfiles: () =>
        Promise.resolve({ usingEnvironmentCredentials: false, profileSelectionEnabled: true, profiles: [] }),
      getTargets: () => Promise.resolve([]),
      saveTargets: (targets) => Promise.resolve([...targets]),
      confirmIdentity: () => Promise.resolve(identity),
      getRegions: () => Promise.resolve(["us-gov-west-1"]),
      startScan: () => {
        calls.start += 1;
        return Promise.reject(new Error("not used"));
      },
      getScanJob: () => Promise.reject(new Error("not used")),
      getLatestScan: (_account, regions) => {
        calls.latest += 1;
        return Promise.resolve({
          scan:
            regions.length === 0
              ? undefined
              : {
                  schemaVersion: 1 as const,
                  scanId: "00000000-0000-4000-8000-000000000001",
                  scannedAt: "2026-10-20T15:55:00.000Z",
                  appVersion: "0.1.0",
                  identity,
                  regions: [...regions],
                  graph: { nodes: [], edges: [] },
                  warnings: [],
                },
          warnings: [],
        });
      },
      getRules: (accountId) => {
        calls.rules.push(accountId);
        if (calls.chosen.length === 0) {
          return Promise.resolve(fixtureRulesResponse("example"));
        }
        // The chosen file enables markings, so the banners must appear without a rescan.
        return Promise.resolve({ ...fixtureRulesResponse("user"), rules: { ...fixtureRules, markings: { ...fixtureRules.markings, enabled: true } } });
      },
      getRulesFiles: () =>
        Promise.resolve([
          { id: "tag-rules.example.yaml", fileName: "tag-rules.example.yaml", source: "example", status: "ok", tagPrefix: "Fixture" },
          { id: "tag-rules.yaml", fileName: "tag-rules.yaml", source: "user", status: "ok", tagPrefix: "Fixture" },
        ]),
      chooseRules: (_accountId, id) => {
        calls.chosen.push(id);
        return Promise.resolve();
      },
    };
    const { container } = render(<App client={client} now={() => new Date("2026-10-20T16:00:00.000Z")} />);
    fireEvent.change(await screen.findByLabelText("Region for identity check", { selector: "input" }), {
      target: { value: "us-gov-west-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check identity" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm account" }));
    await screen.findByText("Scanned 5 minutes ago");
    await waitFor(() => expect(container.querySelector(".react-flow")).not.toBeNull());
    const flow = container.querySelector(".react-flow");
    const select = await screen.findByRole("combobox", { name: "Rules file" });
    await screen.findByRole("option", { name: "tag-rules.yaml (Fixture)" });
    const latestBefore = calls.latest;
    expect(screen.queryByRole("region", { name: "Classification marking, top" })).toBeNull();

    fireEvent.change(select, { target: { value: "tag-rules.yaml" } });
    await screen.findByText("Scanned 5 minutes ago");
    await waitFor(() => expect({ chosen: calls.chosen, rules: calls.rules }).toEqual({ chosen: ["tag-rules.yaml"], rules: [undefined, identity.accountId, identity.accountId] }));
    fireEvent.click(screen.getByRole("button", { name: "Reload rules" }));
    await waitFor(() => expect(calls.rules.filter((accountId) => accountId === identity.accountId).length).toBe(3));

    expect(calls.chosen).toEqual(["tag-rules.yaml"]);
    expect((await screen.findByRole("region", { name: "Classification marking, top" })).textContent).toBe("UNCLASSIFIED");
    expect(screen.getByRole("region", { name: "Classification marking, bottom" }).textContent).toBe("UNCLASSIFIED");
    expect(calls.start).toBe(0);
    expect(calls.latest).toBe(latestBefore);
    expect(container.querySelector(".react-flow")).toBe(flow);
  });
});
