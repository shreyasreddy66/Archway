/** Draws an SVG document into a PNG of the given pixel size. */
export type Rasterizer = (svg: string, width: number, height: number) => Promise<Blob>;

type ImageLike = Pick<HTMLImageElement, "onload" | "onerror" | "src">;
type CanvasLike = {
  width: number;
  height: number;
  getContext: (kind: "2d") => { drawImage: (image: ImageLike, x: number, y: number, width: number, height: number) => void } | null;
  toBlob: (callback: (blob: Blob | null) => void, type: string) => void;
};

export type RasterizerDependencies = Readonly<{
  createImage: () => ImageLike;
  createCanvas: () => CanvasLike;
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
}>;

const browserDependencies = (): RasterizerDependencies => ({
  createImage: () => new Image(),
  createCanvas: () => {
    const element = document.createElement("canvas");
    return {
      get width() {
        return element.width;
      },
      set width(value: number) {
        element.width = value;
      },
      get height() {
        return element.height;
      },
      set height(value: number) {
        element.height = value;
      },
      getContext: () => {
        const context = element.getContext("2d");
        return context === null
          ? null
          : {
              // Images come from `createImage`, which builds real HTMLImageElements in the browser.
              drawImage: (image, x, y, width, height) => context.drawImage(image as HTMLImageElement, x, y, width, height),
            };
      },
      toBlob: (callback, type) => element.toBlob(callback, type),
    };
  },
  createObjectURL: (blob) => URL.createObjectURL(blob),
  revokeObjectURL: (url) => URL.revokeObjectURL(url),
});

/**
 * Renders in the browser: the SVG is loaded from a local Blob URL into an
 * image and drawn on a canvas. No headless browser or native image library,
 * and nothing is fetched (the SVG's icons are inline data URIs).
 */
export const createRasterizer =
  (dependencies: RasterizerDependencies = browserDependencies()): Rasterizer =>
  async (svg, width, height) => {
    const url = dependencies.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const image = dependencies.createImage();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("The diagram could not be rendered"));
        image.src = url;
      });
      const canvas = dependencies.createCanvas();
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (context === null) {
        throw new Error("Canvas rendering is unavailable");
      }
      context.drawImage(image, 0, 0, width, height);
      return await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => (blob === null ? reject(new Error("PNG encoding failed")) : resolve(blob)), "image/png");
      });
    } finally {
      dependencies.revokeObjectURL(url);
    }
  };

/** The root `<svg>` element's width and height attributes. */
export const svgSize = (svg: string): Readonly<{ width: number; height: number }> => {
  const root = /<svg\b[^>]*>/u.exec(svg)?.[0] ?? "";
  const read = (name: string): number => Number(new RegExp(`\\s${name}="([0-9.]+)"`, "u").exec(root)?.[1] ?? Number.NaN);
  const size = { width: read("width"), height: read("height") };
  if (!Number.isFinite(size.width) || !Number.isFinite(size.height)) {
    throw new Error("The SVG has no size");
  }
  return size;
};

/**
 * A PNG of an already stamped SVG export at 1x or 2x (spec, "Caching and
 * exports"). Markings and the coverage note come from `toSvg`'s stamp, so the
 * PNG carries them too.
 */
export const toPng = (svg: string, scale: 1 | 2, rasterize: Rasterizer = createRasterizer()): Promise<Blob> => {
  const { width, height } = svgSize(svg);
  return rasterize(svg, Math.round(width * scale), Math.round(height * scale));
};
