import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { scanSchema, type Scan } from "@aws-diagrammer/shared";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  createScanCache,
  findCredentialPaths,
  getDefaultScanCacheRoot,
  nodeScanCacheFileSystem,
  quarantineSuffix,
  regionSetKey,
  retainedScanCount,
  scanFileName,
  type ScanCacheFileSystem,
} from "./scanCache.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

type Deferred<T = void> = Readonly<{
  promise: Promise<T>;
  resolve: (value: T) => void;
}>;

const deferred = <T = void>(): Deferred<T> => {
  let resolvePromise: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolveFn) => {
    resolvePromise = resolveFn;
  });
  return { promise, resolve: resolvePromise };
};

let baseScan: Scan;
let root: string;

const scanAt = (
  minute: number,
  overrides: Readonly<{ accountId?: string; regions?: string[] }> = {},
): Scan => ({
  ...baseScan,
  scanId: `00000000-0000-4000-8000-${String(minute).padStart(12, "0")}`,
  scannedAt: `2026-10-20T12:${String(minute).padStart(2, "0")}:00Z`,
  identity: {
    ...baseScan.identity,
    accountId: overrides.accountId ?? baseScan.identity.accountId,
    principalArn: baseScan.identity.principalArn.replace(
      baseScan.identity.accountId,
      overrides.accountId ?? baseScan.identity.accountId,
    ),
  },
  regions: overrides.regions ?? baseScan.regions,
});

beforeEach(async () => {
  baseScan = scanSchema.parse(
    JSON.parse(await readFile(join(repositoryRoot, "fixtures/scans/minimal-network-scan.json"), "utf8")),
  );
  root = await mkdtemp(join(tmpdir(), "aws-diagrammer-cache-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const accountId = "111122223333";

describe("scan cache helpers", () => {
  test("builds an unambiguous, order-independent region-set key", () => {
    expect(regionSetKey(["us-gov-west-1", "us-gov-east-1", "us-gov-west-1"])).toBe(
      "us-gov-east-1+us-gov-west-1",
    );
    expect(regionSetKey(["us-gov-east-1"])).not.toBe(regionSetKey(["us-gov-east-1", "us-gov-west-1"]));
    expect(() => regionSetKey(["../escape"])).toThrow();
    expect(() => regionSetKey([])).toThrow();
  });

  test("names files by fixed-width UTC time so lexical order is chronological", () => {
    expect(
      scanFileName({ scanId: "00000000-0000-4000-8000-000000000001", scannedAt: "2026-10-20T12:00:00-04:00" }),
    ).toBe("20261020T160000000Z--00000000-0000-4000-8000-000000000001.json");
  });

  test("defaults to the user cache directory only when no root is injected", () => {
    expect(getDefaultScanCacheRoot("/home/fixture")).toBe(join("/home/fixture", ".aws-diagrammer", "cache"));
  });
});

describe("scan cache writes", () => {
  test("round-trips a validated scan in a temporary directory", async () => {
    const cache = createScanCache({ root });
    const path = await cache.writeScan(baseScan);

    expect(path.startsWith(root)).toBe(true);
    expect(path).toContain(join(accountId, "us-gov-west-1"));
    await expect(cache.readLatestScan(accountId, ["us-gov-west-1"])).resolves.toEqual(baseScan);
  });

  test("keeps exactly the newest five scans in timestamp order", async () => {
    const cache = createScanCache({ root });
    for (const minute of [3, 1, 7, 5, 2, 6, 4]) {
      await cache.writeScan(scanAt(minute));
    }
    const files = await cache.listScanFiles(accountId, ["us-gov-west-1"]);

    expect(files).toHaveLength(retainedScanCount);
    expect(files.map((name) => name.slice(9, 13))).toEqual(["1203", "1204", "1205", "1206", "1207"]);
    expect((await cache.readLatestScan(accountId, ["us-gov-west-1"]))?.scannedAt).toBe(
      "2026-10-20T12:07:00Z",
    );
    const leftovers = await readdir(join(root, accountId, "us-gov-west-1"));
    expect(leftovers.filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  test("separates accounts and distinct region sets", async () => {
    const cache = createScanCache({ root });
    await cache.writeScan(scanAt(1));
    await cache.writeScan(scanAt(2, { accountId: "123456789012" }));
    await cache.writeScan(scanAt(3, { regions: ["us-gov-west-1", "us-gov-east-1"] }));

    expect(await cache.listScanFiles(accountId, ["us-gov-west-1"])).toHaveLength(1);
    expect(await cache.listScanFiles("123456789012", ["us-gov-west-1"])).toHaveLength(1);
    expect(await cache.listScanFiles(accountId, ["us-gov-east-1", "us-gov-west-1"])).toHaveLength(1);
    expect((await readdir(root)).sort()).toEqual(["111122223333", "123456789012"]);
  });

  test("serializes overlapping writes per key and lets other keys proceed", async () => {
    const entered = new Map<string, Deferred>();
    const release = new Map<string, Deferred>();
    const events: string[] = [];
    const gate = (scanId: string) => {
      if (!entered.has(scanId)) {
        entered.set(scanId, deferred());
        release.set(scanId, deferred());
      }
      return { entered: entered.get(scanId), release: release.get(scanId) };
    };
    const base = nodeScanCacheFileSystem;
    const fileSystem: ScanCacheFileSystem = {
      ...base,
      writeTextFile: async (path, contents) => {
        const { scanId } = scanSchema.parse(JSON.parse(contents));
        const { entered: enteredGate, release: releaseGate } = gate(scanId);
        events.push(`enter:${scanId.slice(-1)}`);
        enteredGate?.resolve();
        await releaseGate?.promise;
        await base.writeTextFile(path, contents);
        events.push(`exit:${scanId.slice(-1)}`);
      },
    };
    const cache = createScanCache({ root, fileSystem });
    const first = scanAt(1);
    const second = scanAt(2);
    const otherKey = scanAt(3, { regions: ["us-gov-east-1"] });
    const gates = [first, second, otherKey].map((scan) => gate(scan.scanId));

    const writes = [cache.writeScan(first), cache.writeScan(second), cache.writeScan(otherKey)];
    await gates[0]?.entered?.promise;
    await gates[2]?.entered?.promise;

    // The first write holds its key's lock; the other key entered concurrently.
    expect([...events].sort()).toEqual(["enter:1", "enter:3"]);

    gates[2]?.release?.resolve();
    gates[0]?.release?.resolve();
    await gates[1]?.entered?.promise;
    expect(events.indexOf("exit:1")).toBeLessThan(events.indexOf("enter:2"));

    gates[1]?.release?.resolve();
    await Promise.all(writes);
    expect(events.indexOf("enter:2")).toBe(events.lastIndexOf("enter:2"));
    expect(events.filter((event) => event.startsWith("enter")).at(-1)).toBe("enter:2");
    expect(await cache.listScanFiles(accountId, ["us-gov-west-1"])).toHaveLength(2);
  });

  test("continues serializing after a failed write on the same key", async () => {
    let failNext = true;
    const base = nodeScanCacheFileSystem;
    const cache = createScanCache({
      root,
      fileSystem: {
        ...base,
        writeTextFile: async (path, contents) => {
          if (failNext) {
            failNext = false;
            throw new Error("disk full");
          }
          await base.writeTextFile(path, contents);
        },
      },
    });

    await expect(cache.writeScan(scanAt(1))).rejects.toThrow("disk full");
    await expect(cache.writeScan(scanAt(2))).resolves.toContain("20261020T120200000Z");
  });

  test("leaves the previous cache intact after an interrupted write", async () => {
    const good = createScanCache({ root });
    await good.writeScan(scanAt(1));
    const base = nodeScanCacheFileSystem;
    const interrupted = createScanCache({
      root,
      fileSystem: {
        ...base,
        renameFile: () => Promise.reject(new Error("interrupted")),
      },
    });

    await expect(interrupted.writeScan(scanAt(2))).rejects.toThrow("interrupted");
    const names = await readdir(join(root, accountId, "us-gov-west-1"));
    expect(names).toEqual([scanFileName(scanAt(1))]);
    expect((await good.readLatestScan(accountId, ["us-gov-west-1"]))?.scanId).toBe(scanAt(1).scanId);
  });

  test("rejects an invalid scan before touching the file system", async () => {
    const cache = createScanCache({ root });
    await cache.writeScan(scanAt(1));

    await expect(cache.writeScan({ ...scanAt(2), scannedAt: "not-a-time" })).rejects.toThrow();
    expect(await cache.listScanFiles(accountId, ["us-gov-west-1"])).toHaveLength(1);
  });

  test("refuses credential-shaped content anywhere in the scan", async () => {
    const cache = createScanCache({ root });
    const [first, ...rest] = baseScan.graph.nodes;
    const leaky = (attrs: Record<string, string | Record<string, string>>): Scan => ({
      ...baseScan,
      graph: { ...baseScan.graph, nodes: first === undefined ? rest : [{ ...first, attrs }, ...rest] },
    });

    for (const attrs of [
      { SecretAccessKey: "x" },
      { sessionToken: "x" },
      { externalId: "x" },
      { nested: { aws_access_key_id: "x" } },
      { note: "AKIAABCDEFGHIJKLMNOP" },
    ]) {
      await expect(cache.writeScan(leaky(attrs))).rejects.toThrow("credential-shaped");
    }
    expect(await readdir(root)).toEqual([]);
  });

  test("written cache JSON contains no credential-shaped keys or values", async () => {
    const cache = createScanCache({ root });
    const path = await cache.writeScan(baseScan);
    const written = JSON.parse(await readFile(path, "utf8")) as unknown;

    expect(findCredentialPaths(written)).toEqual([]);
    expect(findCredentialPaths({ a: [{ Credentials: {} }] })).toEqual(["$.a[0].Credentials"]);
  });

  test("reads the newest valid scan, quarantining invalid files without deleting them", async () => {
    const cache = createScanCache({ root });
    await cache.writeScan(scanAt(1));
    const directory = join(root, accountId, "us-gov-west-1");
    const corruptName = scanFileName(scanAt(2));
    await writeFile(join(directory, corruptName), "{");

    const read = await cache.readLatestValidScan(accountId, ["us-gov-west-1"]);

    expect(read.scan?.scanId).toBe(scanAt(1).scanId);
    expect(read.warnings).toEqual([
      { service: "cache", code: "cache-corrupt", message: "A cached scan failed validation and was quarantined" },
    ]);
    expect((await readdir(directory)).sort()).toEqual(
      [scanFileName(scanAt(1)), `${corruptName}${quarantineSuffix}`].sort(),
    );
    expect(await cache.readLatestValidScan("123456789012", ["us-gov-west-1"])).toEqual({
      scan: undefined,
      warnings: [],
    });
    expect(await cache.listScanSummaries(accountId, ["us-gov-west-1"])).toEqual([
      { scanId: scanAt(1).scanId, scannedAt: "2026-10-20T12:01:00.000Z" },
    ]);
  });
});
