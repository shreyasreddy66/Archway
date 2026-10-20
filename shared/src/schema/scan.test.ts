import { describe, expect, test } from "@jest/globals";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  collectorResultSchema,
  scanSchema,
  scanWarningSchema,
} from "./scan.js";

const fixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures/scans/minimal-network-scan.json",
);

const loadFixture = async (): Promise<unknown> =>
  JSON.parse(await readFile(fixturePath, "utf8")) as unknown;

describe("scanSchema", () => {
  test("parses the scrubbed minimal network scan", async () => {
    const scan = scanSchema.parse(await loadFixture());

    expect(scan.identity.partition).toBe("aws-us-gov");
    expect(scan.graph.nodes).toHaveLength(4);
  });

  test("rejects unsupported partitions", async () => {
    const fixture = scanSchema.parse(await loadFixture());

    expect(
      scanSchema.safeParse({
        ...fixture,
        identity: { ...fixture.identity, partition: "aws-cn" },
      }).success,
    ).toBe(false);
  });

  test("rejects invalid timestamps", async () => {
    const fixture = scanSchema.parse(await loadFixture());

    expect(
      scanSchema.safeParse({ ...fixture, scannedAt: "October 20" }).success,
    ).toBe(false);
  });

  test("rejects duplicate graph node IDs", async () => {
    const fixture = scanSchema.parse(await loadFixture());
    const duplicate = fixture.graph.nodes[0];
    expect(duplicate).toBeDefined();

    expect(
      scanSchema.safeParse({
        ...fixture,
        graph: {
          ...fixture.graph,
          nodes: [...fixture.graph.nodes, duplicate],
        },
      }).success,
    ).toBe(false);
  });

  test("rejects duplicate regions", async () => {
    const fixture = scanSchema.parse(await loadFixture());

    expect(
      scanSchema.safeParse({
        ...fixture,
        regions: [fixture.regions[0], fixture.regions[0]],
      }).success,
    ).toBe(false);
  });
});

describe("warning and collector schemas", () => {
  test("rejects malformed warnings", () => {
    expect(
      scanWarningSchema.safeParse({
        service: "ec2",
        region: "not-a-region",
        code: "Access Denied",
        message: "",
      }).success,
    ).toBe(false);
  });

  test("accepts the collector result contract", async () => {
    const fixture = scanSchema.parse(await loadFixture());

    expect(
      collectorResultSchema.parse({
        nodes: fixture.graph.nodes,
        edges: fixture.graph.edges,
        warnings: fixture.warnings,
      }),
    ).toEqual({
      nodes: fixture.graph.nodes,
      edges: fixture.graph.edges,
      warnings: fixture.warnings,
    });
  });
});
