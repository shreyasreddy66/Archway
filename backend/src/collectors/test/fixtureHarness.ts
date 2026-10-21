import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Provider } from "@smithy/types";
import type { AwsCommand, AwsStub } from "aws-sdk-client-mock";
import type { MetadataBearer } from "@smithy/types";
import { z } from "zod";

export type FixturePage = Readonly<Record<string, unknown>>;

export const fixtureRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../fixtures/aws");

const fixturePageSchema = z
  .record(z.string(), z.unknown())
  .refine((page) => !("$metadata" in page), "fixture pages must not contain $metadata");

export const fixtureFileSchema = z.object({ pages: z.array(fixturePageSchema).min(1) }).strict();

export const loadFixturePages = async (relativePath: string): Promise<FixturePage[]> =>
  fixtureFileSchema.parse(JSON.parse(await readFile(resolve(fixtureRoot, relativePath), "utf8")) as unknown)
    .pages;

export type TokenFields = Readonly<{ input: string; output: string }>;

export const nextTokenFields: TokenFields = { input: "NextToken", output: "NextToken" };

/** Returns the page requested by a pagination token, following the fixture's token chain. */
export const pageForToken = (
  pages: readonly FixturePage[],
  token: unknown,
  outputField = "NextToken",
): FixturePage => {
  const requested = typeof token === "string" && token !== "" ? token : undefined;
  const index =
    requested === undefined ? 0 : pages.findIndex((page) => page[outputField] === requested) + 1;
  const page = index === 0 && requested !== undefined ? undefined : pages[index];
  if (page === undefined) {
    throw new Error(`fixture has no page for ${outputField} ${String(requested)}`);
  }
  return page;
};

const networkDisabled = (): Promise<never> =>
  Promise.reject(new Error("network access is disabled in collector tests"));

/**
 * Client configuration that cannot reach the network or the default credential
 * chain, even when no SDK mock is installed.
 */
export const isolatedClientConfig = (region: string) => ({
  credentials: { accessKeyId: "fixture-key-id", secretAccessKey: "fixture-secret" },
  maxAttempts: 1,
  region,
  requestHandler: { handle: networkDisabled },
});

/**
 * Replays per-region fixture pages for one command on an `aws-sdk-client-mock`
 * stub. Unknown regions and tokens reject; responses are deep copies.
 */
export const replayPages = <
  TInput extends object,
  TOutput extends MetadataBearer,
  TConfig extends Readonly<{ region: Provider<string> }>,
  TCmdInput extends TInput,
  TCmdOutput extends TOutput,
>(
  stub: AwsStub<TInput, TOutput, TConfig>,
  command: new (input: TCmdInput) => AwsCommand<TCmdInput, TCmdOutput>,
  pagesByRegion: Readonly<Record<string, readonly FixturePage[]>>,
  tokens: TokenFields = nextTokenFields,
  label = "fixture",
): void => {
  stub.on(command).callsFake(async (input: Readonly<Record<string, unknown>>, getClient) => {
    const region = await getClient().config.region();
    const pages = pagesByRegion[region];
    if (pages === undefined) {
      throw new Error(`no ${label} for region ${region}`);
    }
    return structuredClone(pageForToken(pages, input[tokens.input], tokens.output));
  });
};
