import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

import { rulesFileIdSchema, type RulesFileEntry, type RulesResponse } from "@aws-diagrammer/shared";

import { evaluateRulesText } from "./rulesFile.js";

type ReadTextFile = (path: string, encoding: "utf8") => Promise<string>;
type ReadDirectory = (path: string) => Promise<string[]>;

/** Where per-system rules files live (decision E1). */
export const getDefaultRulesDirectory = (homeDirectory: string = homedir()): string =>
  join(homeDirectory, ".aws-diagrammer", "rules");

export type RulesLocations = Readonly<{
  /** `~/.aws-diagrammer/rules/`, holding one `*.yaml` file per system. */
  rulesDirectory: string;
  /** The Milestone 3 single file, `~/.aws-diagrammer/tag-rules.yaml`. */
  legacyPath: string;
  /** The bundled example rules. */
  examplePath: string;
  readText?: ReadTextFile;
  readDirectory?: ReadDirectory;
}>;

type Candidate = Readonly<{ id: string; path: string; source: RulesFileEntry["source"] }>;

const isMissingFileError = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/**
 * Every usable rules file, by ID. Directory files win over the legacy file
 * and the example when names collide; names outside the allowed pattern are
 * skipped, so an ID can never address a path.
 */
const candidates = async (locations: RulesLocations): Promise<Candidate[]> => {
  const readDirectory = locations.readDirectory ?? ((path: string) => readdir(path));
  let names: string[] = [];
  try {
    names = await readDirectory(locations.rulesDirectory);
  } catch (error) {
    if (!isMissingFileError(error)) {
      throw error;
    }
  }
  const byId = new Map<string, Candidate>();
  for (const name of names.filter((entry) => rulesFileIdSchema.safeParse(entry).success).sort(compareText)) {
    byId.set(name, { id: name, path: join(locations.rulesDirectory, name), source: "user" });
  }
  for (const [path, source] of [
    [locations.legacyPath, "user"],
    [locations.examplePath, "example"],
  ] as const) {
    const id = basename(path);
    if (!byId.has(id)) {
      byId.set(id, { id, path, source });
    }
  }
  return [...byId.values()];
};

const readCandidate = async (candidate: Candidate, readText: ReadTextFile): Promise<RulesResponse | undefined> => {
  try {
    return evaluateRulesText(await readText(candidate.path, "utf8"), candidate.source, candidate.id);
  } catch (error) {
    if (isMissingFileError(error)) {
      return undefined;
    }
    return { status: "invalid", source: candidate.source, fileName: candidate.id, error: "The file could not be read" };
  }
};

/** Lists every rules file, valid or not, sorted by file name. Missing files are left out. */
export const listRulesFiles = async (locations: RulesLocations): Promise<RulesFileEntry[]> => {
  const readText = locations.readText ?? readFile;
  const entries: RulesFileEntry[] = [];
  for (const candidate of await candidates(locations)) {
    const response = await readCandidate(candidate, readText);
    if (response === undefined) {
      continue;
    }
    entries.push(
      response.status === "ok"
        ? {
            id: candidate.id,
            fileName: candidate.id,
            source: candidate.source,
            status: "ok",
            systemName: response.rules.system.name,
            tagPrefix: response.rules.system.tagPrefix,
          }
        : { id: candidate.id, fileName: candidate.id, source: candidate.source, status: "invalid", error: response.error },
    );
  }
  return entries.sort((left, right) => compareText(left.fileName, right.fileName));
};

/** Loads one listed rules file by ID; undefined when the ID is not listed. */
export const loadRulesFileById = async (locations: RulesLocations, id: string): Promise<RulesResponse | undefined> => {
  if (!rulesFileIdSchema.safeParse(id).success) {
    return undefined;
  }
  const candidate = (await candidates(locations)).find((entry) => entry.id === id);
  return candidate === undefined ? undefined : readCandidate(candidate, locations.readText ?? readFile);
};
