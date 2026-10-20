import { describe, expect, test } from "@jest/globals";
import { render, screen } from "@testing-library/react";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import App from "./App.js";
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

  test("contains no remote references in runtime HTML or application styles", async () => {
    const contents = await Promise.all([
      readFile(resolve(frontendRoot, "index.html"), "utf8"),
      readFile(resolve(currentDirectory, "styles.css"), "utf8"),
    ]);

    expect(contents.join("\n")).not.toMatch(/https?:\/\//iu);
    expect(contents.join("\n")).not.toMatch(/@import\s+url/iu);
  });
});
