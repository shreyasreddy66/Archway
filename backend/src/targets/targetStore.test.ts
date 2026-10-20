import { afterEach, describe, expect, test } from "@jest/globals";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  getDefaultTargetsPath,
  readSavedTargets,
  savedTargetsSchema,
  writeSavedTargets,
} from "./targetStore.js";

const temporaryDirectories: string[] = [];
const fixtureRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures/config",
);

const createTemporaryDirectory = async (): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), "aws-diagrammer-targets-"));
  temporaryDirectories.push(directory);
  return directory;
};

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true }),
    ),
  );
});

describe("saved target store", () => {
  test("validates the checked-in valid and invalid fixtures", async () => {
    const valid = JSON.parse(
      await readFile(join(fixtureRoot, "targets.valid.json"), "utf8"),
    ) as unknown;
    const invalid = JSON.parse(
      await readFile(join(fixtureRoot, "targets.invalid.json"), "utf8"),
    ) as unknown;

    expect(savedTargetsSchema.safeParse(valid).success).toBe(true);
    expect(savedTargetsSchema.safeParse(invalid).success).toBe(false);
  });

  test("round-trips valid targets through an injected path", async () => {
    const directory = await createTemporaryDirectory();
    const path = join(directory, "nested", "targets.json");
    const targets = [
      {
        label: "Gov fixture",
        profile: "gov-profile",
        roleArn: "arn:aws-us-gov:iam::111122223333:role/FixtureRole",
      },
    ];

    await writeSavedTargets(targets, path);

    await expect(readSavedTargets(path)).resolves.toEqual(targets);
  });

  test("returns an empty list when the injected file is absent", async () => {
    const directory = await createTemporaryDirectory();

    await expect(readSavedTargets(join(directory, "missing.json"))).resolves.toEqual(
      [],
    );
  });

  test("rejects secret-shaped or duplicate target data", () => {
    const invalidTargets: unknown[] = [
      [{ label: "target", profile: "profile", externalId: "never-store" }],
      [{ label: "target", profile: "profile", accessKeyId: "never-store" }],
      [{ label: "same", profile: "one" }, { label: "same", profile: "two" }],
    ];

    for (const targets of invalidTargets) {
      expect(savedTargetsSchema.safeParse(targets).success).toBe(false);
    }
  });

  test("preserves the prior file when an atomic rename fails", async () => {
    const directory = await createTemporaryDirectory();
    const path = join(directory, "targets.json");
    await writeFile(path, "previous contents", "utf8");

    await expect(
      writeSavedTargets(
        [{ label: "new", profile: "profile" }],
        path,
        {
          makeDirectory: () => Promise.resolve(),
          readTextFile: () => Promise.resolve(""),
          renameFile: () => Promise.reject(new Error("rename interrupted")),
          writeTextFile: () => Promise.resolve(),
        },
        () => "fixture-id",
      ),
    ).rejects.toThrow("rename interrupted");
    await expect(readFile(path, "utf8")).resolves.toBe("previous contents");
  });

  test("builds the default path from an injected home", () => {
    expect(getDefaultTargetsPath("/fixture-home").replaceAll("\\", "/")).toBe(
      "/fixture-home/.aws-diagrammer/targets.json",
    );
  });
});
