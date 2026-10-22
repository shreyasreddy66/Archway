import { describe, expect, test } from "@jest/globals";

import { loadIcons } from "./icons.js";

describe("loadIcons", () => {
  test("fetches each needed icon once from the app's own asset folder", async () => {
    const requested: string[] = [];
    const icons = await loadIcons(
      [
        { type: "ec2:instance", attrs: {} },
        { type: "ec2:instance", attrs: {} },
        { type: "container:availability-zone", attrs: {} },
        { type: "s3:bucket", attrs: {} },
      ],
      (url) => {
        requested.push(url);
        return Promise.resolve('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>');
      },
    );
    expect(requested).toEqual(["/assets/aws/ec2-instance.svg", "/assets/aws/s3.svg"]);
    expect([...icons.keys()]).toEqual(["ec2-instance.svg", "s3.svg"]);
  });

  test("skips responses that are not SVG", async () => {
    const icons = await loadIcons([{ type: "ec2:instance", attrs: {} }], () => Promise.resolve("<html>not found</html>"));
    expect(icons.size).toBe(0);
  });
});
