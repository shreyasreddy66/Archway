import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { scanSchema, type Scan, type ScanWarning } from "@aws-diagrammer/shared";
import { z } from "zod";

export const retainedScanCount = 5;

export type ScanCacheFileSystem = Readonly<{
  makeDirectory: (path: string) => Promise<void>;
  listDirectory: (path: string) => Promise<string[]>;
  readTextFile: (path: string) => Promise<string>;
  writeTextFile: (path: string, contents: string) => Promise<void>;
  renameFile: (source: string, destination: string) => Promise<void>;
  removeFile: (path: string) => Promise<void>;
}>;

const isMissingFileError = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

export const nodeScanCacheFileSystem: ScanCacheFileSystem = {
  makeDirectory: async (path) => {
    await mkdir(path, { recursive: true });
  },
  listDirectory: async (path) => {
    try {
      return await readdir(path);
    } catch (error: unknown) {
      if (isMissingFileError(error)) {
        return [];
      }
      throw error;
    }
  },
  readTextFile: async (path) => readFile(path, "utf8"),
  writeTextFile: async (path, contents) => writeFile(path, contents, "utf8"),
  renameFile: rename,
  removeFile: async (path) => rm(path, { force: true }),
};

export const getDefaultScanCacheRoot = (homeDirectory: string = homedir()): string =>
  join(homeDirectory, ".aws-diagrammer", "cache");

const accountIdSchema = z.string().regex(/^[0-9]{12}$/u);
const regionsSchema = z.array(z.string().regex(/^[a-z0-9-]+$/u)).min(1);

/** Sorted, deduplicated regions joined by `+`, which no region name contains. */
export const regionSetKey = (regions: readonly string[]): string =>
  [...new Set(regionsSchema.parse(regions))].sort().join("+");

const scanFilePattern = /^\d{8}T\d{9}Z--[0-9A-Fa-f-]{36}\.json$/u;

/** Fixed-width UTC timestamp so lexical file order equals chronological order. */
export const scanFileName = (scan: Pick<Scan, "scanId" | "scannedAt">): string => {
  const utc = new Date(scan.scannedAt).toISOString().replace(/[-:.]/gu, "");
  return `${utc}--${scan.scanId}.json`;
};

const credentialKeyPattern =
  /^(?:accesskeyid|secretaccesskey|sessiontoken|externalid|credentials|aws_access_key_id|aws_secret_access_key|aws_session_token)$/iu;
const accessKeyValuePattern = /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/u;

/** Recursively finds credential-shaped keys or access-key values. */
export const findCredentialPaths = (value: unknown, path = "$"): string[] => {
  if (typeof value === "string") {
    return accessKeyValuePattern.test(value) ? [path] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findCredentialPaths(item, `${path}[${index}]`));
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => [
      ...(credentialKeyPattern.test(key) ? [`${path}.${key}`] : []),
      ...findCredentialPaths(item, `${path}.${key}`),
    ]);
  }
  return [];
};

export type CachedScanSummary = Readonly<{ scanId: string; scannedAt: string }>;

export type LatestScanRead = Readonly<{ scan: Scan | undefined; warnings: ScanWarning[] }>;

export type ScanCache = Readonly<{
  writeScan: (scan: unknown) => Promise<string>;
  listScanFiles: (accountId: string, regions: readonly string[]) => Promise<string[]>;
  readLatestScan: (accountId: string, regions: readonly string[]) => Promise<Scan | undefined>;
  /** Newest valid scan; corrupt or credential-shaped files are quarantined, never deleted. */
  readLatestValidScan: (accountId: string, regions: readonly string[]) => Promise<LatestScanRead>;
  listScanSummaries: (accountId: string, regions: readonly string[]) => Promise<CachedScanSummary[]>;
}>;

export const quarantineSuffix = ".corrupt";

const parseScanFileName = (name: string): CachedScanSummary | undefined => {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z--(.+)\.json$/u.exec(name);
  if (match === null) {
    return undefined;
  }
  const [, year, month, day, hour, minute, second, millis, scanId] = match;
  return {
    scanId: scanId ?? "",
    scannedAt: `${year}-${month}-${day}T${hour}:${minute}:${second}.${millis}Z`,
  };
};

export type ScanCacheOptions = Readonly<{
  root?: string;
  fileSystem?: ScanCacheFileSystem;
  createId?: () => string;
}>;

/**
 * File-backed scan cache: one directory per account and region set, atomic
 * temp-file + rename writes, newest five scans retained, and writes serialized
 * per account-plus-region-set key within this process.
 */
export const createScanCache = ({
  root = getDefaultScanCacheRoot(),
  fileSystem = nodeScanCacheFileSystem,
  createId = randomUUID,
}: ScanCacheOptions = {}): ScanCache => {
  const locks = new Map<string, Promise<void>>();

  const withLock = async <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const previous = locks.get(key) ?? Promise.resolve();
    const run = previous.then(task);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    locks.set(key, settled);
    try {
      return await run;
    } finally {
      if (locks.get(key) === settled) {
        locks.delete(key);
      }
    }
  };

  const directoryFor = (accountId: string, regions: readonly string[]): string =>
    join(root, accountIdSchema.parse(accountId), regionSetKey(regions));

  const listScanFiles = async (accountId: string, regions: readonly string[]) =>
    (await fileSystem.listDirectory(directoryFor(accountId, regions)))
      .filter((name) => scanFilePattern.test(name))
      .sort();

  const writeScan = async (input: unknown): Promise<string> => {
    const scan = scanSchema.parse(input);
    const credentialPaths = findCredentialPaths(scan);
    if (credentialPaths.length > 0) {
      throw new Error(`refusing to cache credential-shaped fields: ${credentialPaths.join(", ")}`);
    }
    const directory = directoryFor(scan.identity.accountId, scan.regions);
    const key = `${scan.identity.accountId}/${regionSetKey(scan.regions)}`;
    const contents = `${JSON.stringify(scan, null, 2)}\n`;

    return withLock(key, async () => {
      await fileSystem.makeDirectory(directory);
      const finalPath = join(directory, scanFileName(scan));
      const temporaryPath = join(directory, `.${createId()}.tmp`);
      try {
        await fileSystem.writeTextFile(temporaryPath, contents);
        await fileSystem.renameFile(temporaryPath, finalPath);
      } catch (error: unknown) {
        await fileSystem.removeFile(temporaryPath);
        throw error;
      }
      const files = await listScanFiles(scan.identity.accountId, scan.regions);
      const expired = files.slice(0, Math.max(0, files.length - retainedScanCount));
      for (const name of expired) {
        await fileSystem.removeFile(join(directory, name));
      }
      return finalPath;
    });
  };

  const readLatestScan = async (
    accountId: string,
    regions: readonly string[],
  ): Promise<Scan | undefined> => {
    const latest = (await listScanFiles(accountId, regions)).at(-1);
    if (latest === undefined) {
      return undefined;
    }
    const text = await fileSystem.readTextFile(join(directoryFor(accountId, regions), latest));
    return scanSchema.parse(JSON.parse(text));
  };

  const parseCachedScan = (text: string): Scan | undefined => {
    try {
      const scan = scanSchema.parse(JSON.parse(text));
      return findCredentialPaths(scan).length === 0 ? scan : undefined;
    } catch {
      return undefined;
    }
  };

  const readLatestValidScan = async (
    accountId: string,
    regions: readonly string[],
  ): Promise<LatestScanRead> => {
    const directory = directoryFor(accountId, regions);
    const warnings: ScanWarning[] = [];
    const files = await listScanFiles(accountId, regions);
    for (const name of [...files].reverse()) {
      const path = join(directory, name);
      const scan = parseCachedScan(await fileSystem.readTextFile(path));
      if (scan !== undefined) {
        return { scan, warnings };
      }
      await fileSystem.renameFile(path, `${path}${quarantineSuffix}`);
      warnings.push({
        service: "cache",
        code: "cache-corrupt",
        message: "A cached scan failed validation and was quarantined",
      });
    }
    return { scan: undefined, warnings };
  };

  const listScanSummaries = async (accountId: string, regions: readonly string[]) =>
    (await listScanFiles(accountId, regions))
      .flatMap((name) => {
        const summary = parseScanFileName(name);
        return summary === undefined ? [] : [summary];
      })
      .reverse();

  return { writeScan, listScanFiles, readLatestScan, readLatestValidScan, listScanSummaries };
};
