import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { rulesFileIdSchema, type RulesResponse } from "@aws-diagrammer/shared";
import { z } from "zod";

import { loadRulesFileById, type RulesLocations } from "./rulesDirectory.js";
import { loadRules } from "./rulesFile.js";

export const accountIdSchema = z.string().regex(/^[0-9]{12}$/u);

/** `{ accountId → rules file ID }`, remembered per account (decision E1). */
export const accountRulesSchema = z.record(accountIdSchema, rulesFileIdSchema);
export type AccountRules = z.infer<typeof accountRulesSchema>;

type AccountRulesFileSystem = Readonly<{
  makeDirectory: (path: string) => Promise<void>;
  readTextFile: (path: string) => Promise<string>;
  renameFile: (source: string, destination: string) => Promise<void>;
  writeTextFile: (path: string, contents: string) => Promise<void>;
}>;

const defaultFileSystem: AccountRulesFileSystem = {
  makeDirectory: async (path) => {
    await mkdir(path, { recursive: true });
  },
  readTextFile: async (path) => readFile(path, "utf8"),
  renameFile: rename,
  writeTextFile: async (path, contents) => writeFile(path, contents, "utf8"),
};

const isMissingFileError = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

export const getDefaultAccountRulesPath = (homeDirectory: string = homedir()): string =>
  join(homeDirectory, ".aws-diagrammer", "account-rules.json");

/**
 * Reads the remembered choices. A malformed store is moved aside (as the scan
 * cache quarantines bad entries, decision B9) and treated as empty.
 */
export const readAccountRules = async (
  path: string,
  fileSystem: AccountRulesFileSystem = defaultFileSystem,
  createId: () => string = randomUUID,
): Promise<AccountRules> => {
  let text: string;
  try {
    text = await fileSystem.readTextFile(path);
  } catch (error) {
    if (isMissingFileError(error)) {
      return {};
    }
    throw error;
  }
  try {
    return accountRulesSchema.parse(JSON.parse(text) as unknown);
  } catch {
    await fileSystem.renameFile(path, `${path}.invalid-${createId()}`);
    return {};
  }
};

/** Remembers one account's choice; written to a temporary file, then renamed. */
export const writeAccountRule = async (
  path: string,
  accountId: string,
  id: string,
  fileSystem: AccountRulesFileSystem = defaultFileSystem,
  createId: () => string = randomUUID,
): Promise<AccountRules> => {
  const next = accountRulesSchema.parse({ ...(await readAccountRules(path, fileSystem, createId)), [accountId]: id });
  const sorted = Object.fromEntries(Object.entries(next).sort(([left], [right]) => (left < right ? -1 : 1)));
  const temporaryPath = `${path}.${createId()}.tmp`;
  await fileSystem.makeDirectory(dirname(path));
  await fileSystem.writeTextFile(temporaryPath, `${JSON.stringify(sorted, null, 2)}\n`);
  await fileSystem.renameFile(temporaryPath, path);
  return sorted;
};

export type RulesService = Readonly<{
  /** The account's chosen file when it is still listed; otherwise the D1 default. */
  loadRules: (accountId?: string) => Promise<RulesResponse>;
  /** Remembers a listed file for an account; false when the ID is not listed. */
  chooseRules: (accountId: string, id: string) => Promise<boolean>;
}>;

export const createRulesService = (
  locations: RulesLocations & Readonly<{ accountRulesPath: string }>,
  fileSystem: AccountRulesFileSystem = defaultFileSystem,
): RulesService => ({
  loadRules: async (accountId) => {
    const choice = accountId === undefined ? undefined : (await readAccountRules(locations.accountRulesPath, fileSystem))[accountId];
    const chosen = choice === undefined ? undefined : await loadRulesFileById(locations, choice);
    return chosen ?? loadRules({ userPath: locations.legacyPath, examplePath: locations.examplePath, ...(locations.readText === undefined ? {} : { readText: locations.readText }) });
  },
  chooseRules: async (accountId, id) => {
    if ((await loadRulesFileById(locations, id)) === undefined) {
      return false;
    }
    await writeAccountRule(locations.accountRulesPath, accountId, id, fileSystem);
    return true;
  },
});
