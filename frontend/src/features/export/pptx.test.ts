import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { exportStamp } from "@aws-diagrammer/shared";

import { fixtureRules } from "../../test/rulesFixture.js";
import { samplePngDataUrl as samplePng } from "./exporters.js";
import { toPptx, type PptxSlide } from "./pptx.js";
import { blobBytes, JSZip, unpack } from "./pptxTestSupport.js";

const slides: PptxSlide[] = [
  { title: "All resources", pngDataUrl: samplePng, width: 1200, height: 600 },
  { title: "Maritime", pngDataUrl: samplePng, width: 600, height: 900 },
];
const marked = { ...fixtureRules, markings: { enabled: true, text: "UNCLASSIFIED", color: "#007a33" } };
const denied = [{ service: "lambda", region: "us-gov-west-1", code: "access-denied" as const, message: "denied" }];

const originalRequest = globalThis.XMLHttpRequest;
const originalFetch = globalThis.fetch;
beforeEach(() => {
  // Generation must never touch the network: images are embedded data URIs.
  globalThis.XMLHttpRequest = class {
    constructor() {
      throw new Error("network access during PowerPoint export");
    }
  } as unknown as typeof XMLHttpRequest;
  globalThis.fetch = () => Promise.reject(new Error("network access during PowerPoint export"));
});
afterEach(() => {
  globalThis.XMLHttpRequest = originalRequest;
  globalThis.fetch = originalFetch;
});

describe("toPptx", () => {
  test("makes one slide per exported view, each with marking header and footer, coverage note, title, and image", async () => {
    const parts = await unpack(await toPptx({ slides, stamp: exportStamp(marked, denied), notes: "Scanned 2026-10-21" }));
    const slideXml = [...parts.keys()].filter((name) => /^ppt\/slides\/slide\d+\.xml$/u.test(name)).sort();
    expect(slideXml).toEqual(["ppt/slides/slide1.xml", "ppt/slides/slide2.xml"]);
    for (const [index, name] of slideXml.entries()) {
      const xml = parts.get(name) ?? "";
      expect(xml.split("UNCLASSIFIED")).toHaveLength(3);
      expect(xml).toContain("Partial scan. Not scanned: lambda: us-gov-west-1 (access denied)");
      expect(xml).toContain(index === 0 ? "All resources" : "Maritime");
      expect(xml).toContain("<p:pic>");
      expect(xml).toContain('<a:srgbClr val="007A33"/>');
    }
  });

  test("embeds the image, keeps notes, and references nothing external", async () => {
    const deck = await toPptx({ slides, stamp: exportStamp(marked, []), notes: "Scanned 2026-10-21; account 111122223333" });
    const zip = await JSZip.loadAsync(await blobBytes(deck));
    expect(Object.keys(zip.files).some((name) => /^ppt\/media\/.+\.png$/u.test(name))).toBe(true);
    const parts = await unpack(deck);
    for (const [name, xml] of parts) {
      if (name.endsWith(".rels")) {
        expect({ name, external: xml.includes('TargetMode="External"') }).toEqual({ name, external: false });
      }
    }
    const notes = [...parts.entries()].filter(([name]) => name.startsWith("ppt/notesSlides/") && name.endsWith(".xml"));
    expect(notes.some(([, xml]) => xml.includes("account 111122223333"))).toBe(true);
  });

  test("an empty stamp adds no marking or note", async () => {
    const parts = await unpack(await toPptx({ slides: slides.slice(0, 1), stamp: exportStamp(fixtureRules, []), notes: "" }));
    const xml = parts.get("ppt/slides/slide1.xml") ?? "";
    expect(xml).not.toContain("UNCLASSIFIED");
    expect(xml).not.toContain("Partial scan");
  });
});
