import { describe, expect, test } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { fixtureRules } from "../../test/rulesFixture.js";
import ExportMenu from "./ExportMenu.js";
import { samplePngDataUrl } from "./exporters.js";
import { exportFileName, exportFormats, type ExportContext, type ExportDependencies } from "./exportView.js";
import { unpack } from "./pptxTestSupport.js";

const web = "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-web";
const context: ExportContext = {
  graph: {
    nodes: [
      {
        id: web,
        type: "ec2:instance",
        name: "web",
        region: "us-gov-west-1",
        attachments: [],
        tags: { "Fixture.Subsystem": "Maritime", Owner: "gis" },
        tagReadState: "known",
        attrs: {},
      },
    ],
    edges: [],
  },
  rules: { ...fixtureRules, markings: { enabled: true, text: "UNCLASSIFIED", color: "#007a33" } },
  warnings: [{ service: "lambda", region: "us-gov-west-1", code: "access-denied", message: "denied" }],
  accountId: "111122223333",
  scannedAt: "2026-10-21T14:05:00.000Z",
  viewName: "Maritime / Ops",
  viewTitle: "Maritime / Ops",
  rulesFileName: "tag-rules.yaml",
};

const dependencies = (rendered: string[]): ExportDependencies => ({
  layout: (graph) =>
    Promise.resolve({
      nodes: graph.nodes.map((node, index) => ({ id: node.id, x: 0, y: index * 90, width: 168, height: 72 })),
      routes: [],
    }),
  loadIcons: () => Promise.resolve(new Map()),
  rasterize: (svg, width, height) => {
    rendered.push(`${width}x${height}:${svg.includes("UNCLASSIFIED") ? "stamped" : "unstamped"}`);
    return Promise.resolve(new Blob(["png"], { type: "image/png" }));
  },
  toDataUrl: () => Promise.resolve(samplePngDataUrl),
});

/** jsdom has neither `Blob.text()` nor `TextDecoder`; FileReader reads text. */
const blobText = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("unreadable blob"));
    reader.readAsText(blob);
  });

const exportAs = async (format: string, rendered: string[] = []) => {
  const saved: Array<{ fileName: string; blob: Blob }> = [];
  render(<ExportMenu context={context} dependencies={dependencies(rendered)} save={(fileName, blob) => saved.push({ fileName, blob })} />);
  fireEvent.change(screen.getByRole("combobox", { name: "Export format" }), { target: { value: format } });
  fireEvent.click(screen.getByRole("button", { name: "Export view" }));
  await waitFor(() => expect(saved).toHaveLength(1));
  const [file] = saved;
  if (file === undefined) {
    throw new Error("nothing saved");
  }
  return file;
};

describe("ExportMenu", () => {
  test("offers every format for the current view", () => {
    render(<ExportMenu context={context} dependencies={dependencies([])} save={() => undefined} />);
    expect([...screen.getByRole("combobox", { name: "Export format" }).querySelectorAll("option")].map((option) => option.textContent)).toEqual([
      "CSV inventory",
      "SVG",
      "PNG (1x)",
      "PNG (2x)",
      "draw.io",
      "PowerPoint",
    ]);
    expect(exportFormats).toHaveLength(6);
  });

  test("names files by account, view, and scan time (F7)", () => {
    expect(exportFileName(context, "drawio")).toBe("111122223333-Maritime-Ops-20261021-1405.drawio");
    expect(exportFileName({ ...context, viewName: "all" }, "png-2x")).toBe("111122223333-all-20261021-1405.png");
  });

  test.each([
    ["csv", "text/csv;charset=utf-8", "csv"],
    ["svg", "image/svg+xml", "svg"],
    ["drawio", "application/xml", "drawio"],
  ])("%s saves a stamped file with the right MIME type", async (format, type, extension) => {
    const { fileName, blob } = await exportAs(format);
    expect(fileName.endsWith(`.${extension}`)).toBe(true);
    expect(blob.type).toBe(type);
    const text = await blobText(blob);
    expect(text).toContain("UNCLASSIFIED");
    expect(text).toContain("lambda: us-gov-west-1 (access denied)");
  });

  test.each([
    ["png-1x", "168x"],
    ["png-2x", "336x"],
  ])("%s rasterizes the stamped SVG at its scale", async (format, size) => {
    const rendered: string[] = [];
    const { fileName, blob } = await exportAs(format, rendered);
    expect(fileName.endsWith(".png")).toBe(true);
    expect(blob.type).toBe("image/png");
    expect(rendered).toHaveLength(1);
    expect(rendered[0]?.startsWith(String(Number.parseInt(size, 10) + (size === "168x" ? 32 : 64)))).toBe(true);
    expect(rendered[0]?.endsWith(":stamped")).toBe(true);
  });

  test("pptx saves a deck whose slide carries the marking, the coverage note, and the view title", async () => {
    const { fileName, blob } = await exportAs("pptx");
    expect(fileName).toBe("111122223333-Maritime-Ops-20261021-1405.pptx");
    expect(blob.type).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    const slide = (await unpack(blob)).get("ppt/slides/slide1.xml") ?? "";
    expect(slide.split("UNCLASSIFIED")).toHaveLength(3);
    expect(slide).toContain("lambda: us-gov-west-1 (access denied)");
    expect(slide).toContain("Maritime / Ops");
  });

  test("reports a failure without saving", async () => {
    const saved: string[] = [];
    render(
      <ExportMenu
        context={context}
        dependencies={{ ...dependencies([]), layout: () => Promise.reject(new Error("elk")) }}
        save={(fileName) => saved.push(fileName)}
      />,
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Export format" }), { target: { value: "svg" } });
    fireEvent.click(screen.getByRole("button", { name: "Export view" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The export could not be created");
    expect(saved).toEqual([]);
  });
});
