import { describe, expect, test } from "@jest/globals";

import { createRasterizer, svgSize, toPng, type RasterizerDependencies } from "./png.js";

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="632.5" height="410" viewBox="0 0 632.5 410"></svg>';

const fakeDependencies = (options: Readonly<{ failLoad?: boolean }> = {}) => {
  const calls = { urls: [] as string[], revoked: [] as string[], drawn: [] as number[][], canvases: [] as number[][] };
  const dependencies: RasterizerDependencies = {
    createObjectURL: () => {
      calls.urls.push("blob:local/svg");
      return "blob:local/svg";
    },
    revokeObjectURL: (url) => calls.revoked.push(url),
    createImage: () => {
      const image = {
        onload: null as (() => void) | null,
        onerror: null as (() => void) | null,
        set src(value: string) {
          expect(value).toBe("blob:local/svg");
          queueMicrotask(() => (options.failLoad === true ? image.onerror?.() : image.onload?.()));
        },
      };
      return image;
    },
    createCanvas: () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: (_image: unknown, x: number, y: number, width: number, height: number) => calls.drawn.push([x, y, width, height]),
        }),
        toBlob: (callback: (blob: Blob | null) => void, type: string) => {
          calls.canvases.push([canvas.width, canvas.height]);
          callback(new Blob(["png"], { type }));
        },
      };
      return canvas;
    },
  };
  return { calls, dependencies };
};

describe("PNG export", () => {
  test("reads the SVG size", () => {
    expect(svgSize(svg)).toEqual({ width: 632.5, height: 410 });
    expect(() => svgSize("<svg></svg>")).toThrow("The SVG has no size");
  });

  test("renders at 1x and 2x pixel sizes through a revoked local blob URL", async () => {
    const { calls, dependencies } = fakeDependencies();
    const one = await toPng(svg, 1, createRasterizer(dependencies));
    const two = await toPng(svg, 2, createRasterizer(dependencies));
    expect([one.type, two.type]).toEqual(["image/png", "image/png"]);
    expect(calls.canvases).toEqual([
      [633, 410],
      [1265, 820],
    ]);
    expect(calls.drawn).toEqual([
      [0, 0, 633, 410],
      [0, 0, 1265, 820],
    ]);
    expect(calls.revoked).toEqual(["blob:local/svg", "blob:local/svg"]);
  });

  test("passes the stamped SVG through unchanged and revokes the URL on failure", async () => {
    const seen: string[] = [];
    await toPng(svg, 1, (input) => {
      seen.push(input);
      return Promise.resolve(new Blob([]));
    });
    expect(seen).toEqual([svg]);
    const { calls, dependencies } = fakeDependencies({ failLoad: true });
    await expect(toPng(svg, 1, createRasterizer(dependencies))).rejects.toThrow("The diagram could not be rendered");
    expect(calls.revoked).toEqual(["blob:local/svg"]);
  });
});
