import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { rulesConfigSchema, type RulesResponse, type RulesSource } from "@aws-diagrammer/shared";
import { parse, YAMLParseError } from "yaml";

type ReadTextFile = (path: string, encoding: "utf8") => Promise<string>;

/** The user's rules file (decision D1). */
export const getDefaultRulesPath = (homeDirectory: string = homedir()): string =>
  join(homeDirectory, ".aws-diagrammer", "tag-rules.yaml");

/** `config/tag-rules.example.yaml`, resolved from either `backend/src/rules` or `backend/dist/rules`. */
export const bundledExampleRulesPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../config/tag-rules.example.yaml",
);

export type RulesFileLocations = Readonly<{
  userPath: string;
  examplePath: string;
  readText?: ReadTextFile;
}>;

const isMissingFileError = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

/** A reason that names the failing location but never echoes file contents. */
const describeFailure = (error: unknown): string => {
  if (error instanceof YAMLParseError) {
    const line = error.linePos?.[0].line;
    return line === undefined ? "The file is not valid YAML" : `The file is not valid YAML (line ${line})`;
  }
  return "The file could not be parsed";
};

/** Validates rules text; schema failures report the first failing path and Zod's message only. */
export const evaluateRulesText = (text: string, source: RulesSource, fileName: string): RulesResponse => {
  let document: unknown;
  try {
    document = parse(text);
  } catch (error) {
    return { status: "invalid", source, fileName, error: describeFailure(error) };
  }
  const parsed = rulesConfigSchema.safeParse(document);
  if (parsed.success) {
    return { status: "ok", source, fileName, rules: parsed.data };
  }
  const issue = parsed.error.issues[0];
  const path = issue === undefined || issue.path.length === 0 ? "(root)" : issue.path.join(".");
  return { status: "invalid", source, fileName, error: `${path}: ${issue?.message ?? "invalid value"}` };
};

/**
 * Loads the user's rules file, falling back to the bundled example when the
 * user file does not exist. Other read errors propagate to the caller.
 */
export const loadRules = async (locations: RulesFileLocations): Promise<RulesResponse> => {
  const readText = locations.readText ?? readFile;
  try {
    const text = await readText(locations.userPath, "utf8");
    return evaluateRulesText(text, "user", basename(locations.userPath));
  } catch (error) {
    if (!isMissingFileError(error)) {
      throw error;
    }
  }
  const example = await readText(locations.examplePath, "utf8");
  return evaluateRulesText(example, "example", basename(locations.examplePath));
};
