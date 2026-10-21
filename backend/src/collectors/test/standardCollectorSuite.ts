import { describe, expect, test } from "@jest/globals";
import type { CollectorResult } from "@aws-diagrammer/shared";
import { collectorResultSchema } from "@aws-diagrammer/shared";

import { allowedAwsCommands } from "../../aws/allowedCommands.js";

export type StandardCollectorCase = Readonly<{
  /** Display name, e.g. "Auto Scaling". */
  name: string;
  declaration: Readonly<{ service: string; regionScope: string; iamActions: readonly string[] }>;
  /** Region holding the populated fixtures, and one holding empty fixtures. */
  populatedRegion: string;
  emptyRegion: string;
  /** Runs the collector against the fixture mock installed by the test file. */
  run: (region: string) => Promise<CollectorResult>;
  /** Makes the collector's first operation reject with the given error. */
  failFirstOperation: (error: Error) => void;
  /** Makes the collector's first operation return a structurally invalid page. */
  malformFirstOperation: () => void;
  /** Replays the populated region's pages in a different order with the same content. */
  reorderPages: () => void;
  /** IAM actions of the commands sent so far, e.g. `rds:DescribeDBInstances`. */
  invokedActions: () => string[];
  /** Node IDs the populated region must produce, in output order. */
  expectedNodeIds: readonly string[];
}>;

const sdkError = (name: string): Error =>
  Object.assign(new Error(`${name}: arn:aws-us-gov:iam::999999999999:role/secret request-id`), { name });

/**
 * The tests every collector ships (plan-m2 "Standard collector tests"). Each
 * test file installs its own fixture mock in `beforeEach` and provides hooks.
 */
export const describeStandardCollector = (testCase: StandardCollectorCase): void => {
  describe(`${testCase.name} collector (standard)`, () => {
    test("normalizes paginated fixture pages into the expected nodes", async () => {
      const result = collectorResultSchema.parse(await testCase.run(testCase.populatedRegion));
      expect(result.nodes.map((node) => node.id)).toEqual(testCase.expectedNodeIds);
      expect(result.nodes.every((node) => node.region === testCase.populatedRegion)).toBe(true);
    });

    test("returns an empty result for an empty region", async () => {
      const result = await testCase.run(testCase.emptyRegion);
      expect(result.nodes).toEqual([]);
      expect(result.edges).toEqual([]);
      expect(result.warnings).toEqual([]);
    });

    test.each([
      ["AccessDeniedException", "access-denied"],
      ["ThrottlingException", "throttled"],
      ["InternalFailure", "region-failed"],
    ])("turns a %s into one sanitized %s warning", async (name, code) => {
      testCase.failFirstOperation(sdkError(name));
      const result = await testCase.run(testCase.populatedRegion);

      expect(result.warnings).toContainEqual(
        expect.objectContaining({ service: testCase.declaration.service, region: testCase.populatedRegion, code }),
      );
      expect(JSON.stringify(result.warnings)).not.toMatch(/arn:|request-id|999999999999/u);
    });

    test("turns a malformed page into an invalid-response warning", async () => {
      testCase.malformFirstOperation();
      const result = await testCase.run(testCase.populatedRegion);
      expect(result.warnings).toContainEqual(expect.objectContaining({ code: "invalid-response" }));
    });

    test("produces identical output when pages arrive in a different order", async () => {
      const ordered = await testCase.run(testCase.populatedRegion);
      testCase.reorderPages();
      expect(await testCase.run(testCase.populatedRegion)).toEqual(ordered);
    });

    test("declares exactly the invoked actions, all allowlisted", async () => {
      await testCase.run(testCase.populatedRegion);
      const allowed: readonly string[] = allowedAwsCommands.map(({ action }) => action);

      expect([...new Set(testCase.invokedActions())].sort()).toEqual([...testCase.declaration.iamActions].sort());
      expect(testCase.declaration.iamActions.every((action) => allowed.includes(action))).toBe(true);
    });
  });
};

/**
 * IAM actions of recorded mock calls. Commands are mapped through the
 * allowlist (e.g. S3 `ListBuckets` is `s3:ListAllMyBuckets`); unknown
 * commands fall back to `<prefix>:<Operation>`.
 */
export const actionsFromCalls = (
  prefix: string,
  calls: ReadonlyArray<Readonly<{ args: readonly unknown[] }>>,
): string[] =>
  calls.map((call) => {
    const command = call.args[0];
    const commandName = typeof command === "object" && command !== null ? command.constructor.name : "";
    const listed = allowedAwsCommands.find(
      (entry) => entry.command === commandName && entry.action.startsWith(`${prefix}:`),
    );
    return listed?.action ?? `${prefix}:${commandName.replace(/Command$/u, "")}`;
  });
