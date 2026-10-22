import { describe, expect, test } from "@jest/globals";

import { contrastRatio, markingTextColor, relativeLuminance } from "./markingColors.js";

describe("marking colors", () => {
  test("luminance and contrast follow WCAG", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 10);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 10);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 10);
  });

  test("picks the text color with more contrast", () => {
    expect(markingTextColor("#007a33")).toBe("#ffffff");
    expect(markingTextColor("#fce83a")).toBe("#000000");
    expect(markingTextColor("#502b85")).toBe("#ffffff");
  });

  test("always reaches at least 4.5:1 across the color space", () => {
    for (let value = 0; value < 0x1000000; value += 0x0f0f0f) {
      const background = `#${value.toString(16).padStart(6, "0")}`;
      expect(contrastRatio(background, markingTextColor(background))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
