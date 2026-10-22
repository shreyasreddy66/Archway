import { exportStamp, sampleGeometry, toSvg, type ExporterSample } from "@aws-diagrammer/shared";

import { toPng } from "./png.js";
import { toPptx } from "./pptx.js";

/** A 1x1 transparent PNG, standing in for a rendered diagram in the registry samples. */
export const samplePngDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export type FrontendExporter = Readonly<{
  /** The exported function's name, checked by the registry guard test. */
  name: string;
  format: "png" | "pptx";
  markingTopAndBottom: boolean;
  /**
   * Runs the exporter on a sample. Returns the text that carries its
   * decoration, or the produced file (a PowerPoint deck) for the test to unpack.
   */
  run: (sample: ExporterSample) => Promise<string | Blob>;
}>;

const sampleSvg = ({ graph, rules, warnings }: ExporterSample): string =>
  toSvg({
    geometry: sampleGeometry(graph),
    stamp: exportStamp(rules, warnings),
    icons: new Map(),
    iconFor: () => undefined,
    typeLabel: (type) => type,
  });

/**
 * Every exporter in the frontend (decision F10). Like `sharedExporters`, each
 * is run with sentinel markings and a coverage gap, and a guard fails if an
 * exporter here is missing from the list.
 */
export const frontendExporters: readonly FrontendExporter[] = [
  {
    name: "toPng",
    format: "png",
    markingTopAndBottom: true,
    run: async (sample) => {
      let drawn = "";
      await toPng(sampleSvg(sample), 2, (svg) => {
        drawn = svg;
        return Promise.resolve(new Blob([], { type: "image/png" }));
      });
      return drawn;
    },
  },
  {
    name: "toPptx",
    format: "pptx",
    markingTopAndBottom: true,
    run: ({ rules, warnings }) =>
      toPptx({
        slides: [{ title: "Sample", pngDataUrl: samplePngDataUrl, width: 1, height: 1 }],
        stamp: exportStamp(rules, warnings),
        notes: "",
      }),
  },
];
