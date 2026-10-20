import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";

const nonEmptyStringSchema = z.string().trim().min(1);

export const savedTargetSchema = z
  .object({
    label: nonEmptyStringSchema,
    profile: nonEmptyStringSchema,
    roleArn: z
      .string()
      .regex(/^arn:(aws|aws-us-gov|aws-iso|aws-iso-b):iam::[0-9]{12}:role\/.+$/u)
      .optional(),
  })
  .strict();

export const savedTargetsSchema = z
  .array(savedTargetSchema)
  .refine(
    (targets) => new Set(targets.map(({ label }) => label)).size === targets.length,
    { message: "target labels must be unique" },
  );

export type SavedTarget = z.infer<typeof savedTargetSchema>;

type TargetFileSystem = Readonly<{
  makeDirectory: (path: string) => Promise<void>;
  readTextFile: (path: string) => Promise<string>;
  renameFile: (source: string, destination: string) => Promise<void>;
  writeTextFile: (path: string, contents: string) => Promise<void>;
}>;

const defaultFileSystem: TargetFileSystem = {
  makeDirectory: async (path) => {
    await mkdir(path, { recursive: true });
  },
  readTextFile: async (path) => readFile(path, "utf8"),
  renameFile: rename,
  writeTextFile: async (path, contents) => writeFile(path, contents, "utf8"),
};

const isMissingFileError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "ENOENT";

export const getDefaultTargetsPath = (homeDirectory: string = homedir()): string =>
  join(homeDirectory, ".aws-diagrammer", "targets.json");

export const readSavedTargets = async (
  path: string = getDefaultTargetsPath(),
  fileSystem: TargetFileSystem = defaultFileSystem,
): Promise<SavedTarget[]> => {
  try {
    return savedTargetsSchema.parse(JSON.parse(await fileSystem.readTextFile(path)));
  } catch (error: unknown) {
    if (isMissingFileError(error)) {
      return [];
    }
    throw error;
  }
};

export const writeSavedTargets = async (
  targets: unknown,
  path: string = getDefaultTargetsPath(),
  fileSystem: TargetFileSystem = defaultFileSystem,
  createId: () => string = randomUUID,
): Promise<void> => {
  const validatedTargets = savedTargetsSchema.parse(targets);
  const temporaryPath = `${path}.${createId()}.tmp`;
  await fileSystem.makeDirectory(dirname(path));
  await fileSystem.writeTextFile(
    temporaryPath,
    `${JSON.stringify(validatedTargets, null, 2)}\n`,
  );
  await fileSystem.renameFile(temporaryPath, path);
};
