import { describe, expect, test } from "@jest/globals";

import { graphSchemaVersion } from "./index.js";

describe("shared workspace", () => {
  test("loads TypeScript as ESM", () => {
    expect(graphSchemaVersion).toBe(1);
  });
});
