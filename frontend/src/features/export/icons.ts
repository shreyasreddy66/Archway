import type { Node } from "@aws-diagrammer/shared";

import { awsIconBase, iconFileFor } from "../../diagram/awsIcons.js";

export type FetchText = (url: string) => Promise<string>;

const sameOriginText: FetchText = async (url) => {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) {
    throw new Error(`icon ${url} is unavailable`);
  }
  return response.text();
};

/**
 * Loads the bundled AWS icons a view needs from the app's own `/assets/aws/`
 * folder, so exports can inline them (decision F2). Nothing outside the app
 * is ever requested; icons that are not SVG are skipped.
 */
export const loadIcons = async (
  nodes: readonly Pick<Node, "type" | "attrs">[],
  fetchText: FetchText = sameOriginText,
): Promise<Map<string, string>> => {
  const files = [...new Set(nodes.flatMap((node) => iconFileFor(node) ?? []))].sort();
  const entries = await Promise.all(
    files.map(async (file) => [file, await fetchText(`${awsIconBase}${file}`)] as const),
  );
  return new Map(entries.filter(([, text]) => /^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/u.test(text)));
};
