import { markingTextColor, type ExportStamp } from "@aws-diagrammer/shared";
import PptxGenJS from "pptxgenjs";

/** One exported view: its title and its diagram, already rendered as a stamped PNG. */
export type PptxSlide = Readonly<{
  title: string;
  /** `data:image/png;base64,…`: images are embedded, never loaded from a path or URL. */
  pngDataUrl: string;
  /** The PNG's pixel size, to keep its aspect ratio. */
  width: number;
  height: number;
}>;

export type PptxExportInput = Readonly<{
  slides: readonly PptxSlide[];
  stamp: ExportStamp;
  /** Speaker notes on every slide: scan time, account, and rules file. */
  notes: string;
}>;

/** 16:9 slide geometry in inches. */
const slide = { width: 13.333, height: 7.5, margin: 0.3, bar: 0.4, note: 0.35 } as const;

const hex = (color: string): string => color.replace(/^#/u, "").toUpperCase();

/** Fits the diagram into the area between the header and footer, keeping its aspect ratio. */
const fit = (
  input: PptxSlide,
  top: number,
  bottom: number,
): Readonly<{ x: number; y: number; w: number; h: number }> => {
  const areaWidth = slide.width - 2 * slide.margin;
  const areaHeight = bottom - top;
  const scale = Math.min(areaWidth / input.width, areaHeight / input.height);
  const w = input.width * scale;
  const h = input.height * scale;
  return { x: (slide.width - w) / 2, y: top + (areaHeight - h) / 2, w, h };
};

/**
 * A PowerPoint deck with one slide per exported view (spec, "Caching and
 * exports"; decision F6). Each slide has the marking as a header and footer
 * bar, the coverage note under the header when the scan was partial, and the
 * diagram as an embedded PNG. Editable shapes are phase 2.
 */
export const toPptx = async (input: PptxExportInput): Promise<Blob> => {
  const deck = new PptxGenJS();
  deck.layout = "LAYOUT_WIDE";
  deck.title = "AWS architecture";
  const marking = input.stamp.marking;
  for (const view of input.slides) {
    const page = deck.addSlide();
    let top = slide.margin;
    let bottom = slide.height - slide.margin;
    if (marking !== undefined) {
      const bar = {
        x: 0,
        w: slide.width,
        h: slide.bar,
        fill: { color: hex(marking.color) },
        color: hex(markingTextColor(marking.color)),
        bold: true,
        fontSize: 14,
        align: "center" as const,
        valign: "middle" as const,
      };
      page.addText(marking.text, { ...bar, y: 0 });
      page.addText(marking.text, { ...bar, y: slide.height - slide.bar });
      top = slide.bar + 0.1;
      bottom = slide.height - slide.bar - 0.1;
    }
    if (input.stamp.coverageNote !== undefined) {
      page.addText(input.stamp.coverageNote, {
        x: slide.margin,
        y: top,
        w: slide.width - 2 * slide.margin,
        h: slide.note,
        fontSize: 11,
        color: "8C3A00",
      });
      top += slide.note;
    }
    page.addText(view.title, { x: slide.margin, y: top, w: slide.width - 2 * slide.margin, h: 0.4, fontSize: 16, bold: true });
    top += 0.45;
    page.addImage({ data: view.pngDataUrl, ...fit(view, top, bottom) });
    page.addNotes(input.notes);
  }
  const output = await deck.write({ outputType: "blob" });
  if (!(output instanceof Blob)) {
    throw new Error("PowerPoint generation did not produce a file");
  }
  return output;
};
