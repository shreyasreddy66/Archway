import { describe, expect, test } from "@jest/globals";

import { applicationName } from "./index.js";

describe("backend workspace", () => {
  test("loads TypeScript as ESM", () => {
    expect(applicationName).toBe("AWS Architecture Diagrammer");
  });
});
