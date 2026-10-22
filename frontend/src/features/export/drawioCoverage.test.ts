import { describe, expect, test } from "@jest/globals";
import { drawioStyleFor, drawioStyledTypes, fallbackStyle } from "@aws-diagrammer/shared";

import { supportedNodeTypes } from "../../diagram/awsIcons.js";

describe("draw.io coverage of canvas node types", () => {
  test("every node type the canvas can draw has a draw.io AWS 4 style; only declared stubs fall back", () => {
    const unstyled = supportedNodeTypes.filter((type) => !drawioStyledTypes.includes(type));
    expect(unstyled).toEqual(["external:declared"]);
    expect(drawioStyleFor({ type: "external:declared", attrs: {} })).toBe(fallbackStyle);
  });
});
