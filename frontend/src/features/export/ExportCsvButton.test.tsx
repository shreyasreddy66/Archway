import { afterEach, describe, expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";

import ExportCsvButton from "./ExportCsvButton.js";

// jsdom has no object URLs; each test installs stand-ins and restores the originals.
const originals = {
  create: Object.getOwnPropertyDescriptor(URL, "createObjectURL"),
  revoke: Object.getOwnPropertyDescriptor(URL, "revokeObjectURL"),
};

afterEach(() => {
  for (const [name, descriptor] of [
    ["createObjectURL", originals.create],
    ["revokeObjectURL", originals.revoke],
  ] as const) {
    if (descriptor === undefined) {
      Reflect.deleteProperty(URL, name);
    } else {
      Object.defineProperty(URL, name, descriptor);
    }
  }
  jest.restoreAllMocks();
});

/** jsdom's Blob has no `text()`; FileReader reads it. */
const blobText = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("unreadable blob"));
    reader.readAsText(blob);
  });

describe("ExportCsvButton", () => {
  test("downloads the CSV built at click time through a local blob URL", async () => {
    const blobs: Blob[] = [];
    const revoked: string[] = [];
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: (blob: Blob) => {
        blobs.push(blob);
        return "blob:local/1";
      },
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: (url: string) => revoked.push(url) });
    const downloads: Array<[string, string]> = [];
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push([this.download, this.href]);
    });
    let built = 0;
    render(
      <ExportCsvButton
        label="Export CSV"
        fileName="inventory.csv"
        getCsv={() => {
          built += 1;
          return "a\r\n1\r\n";
        }}
      />,
    );
    expect(built).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(built).toBe(1);
    expect(downloads).toEqual([["inventory.csv", "blob:local/1"]]);
    expect(revoked).toEqual(["blob:local/1"]);
    expect(blobs[0]?.type).toBe("text/csv;charset=utf-8");
    const blob = blobs[0];
    expect(blob === undefined ? "" : await blobText(blob)).toBe("a\r\n1\r\n");
  });
});
