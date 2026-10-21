import { describe, expect, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { ApiClient } from "./api/client.js";
import App from "./App.js";
import { fixtureRulesResponse } from "./test/rulesFixture.js";
import { calciteAssetPath, configureCalciteAssets } from "./calcite.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const frontendRoot = resolve(currentDirectory, "..");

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
});
