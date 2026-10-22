// Test support only: unpacks generated decks. Not imported by application code.
import * as JSZipNamespace from "jszip";

/**
 * jszip is CommonJS with `export =` typings. The type checker forbids a
 * default import (allowSyntheticDefaultImports is off), while Jest's ESM
 * loader puts the module on `default`, so resolve it at runtime.
 */
export const JSZip: typeof JSZipNamespace =
  "default" in JSZipNamespace ? (JSZipNamespace as unknown as { default: typeof JSZipNamespace }).default : JSZipNamespace;

/** jsdom's Blob has no `arrayBuffer()`; FileReader reads it. */
export const blobBytes = (blob: Blob): Promise<ArrayBuffer> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (reader.result instanceof ArrayBuffer ? resolve(reader.result) : reject(new Error("unreadable blob")));
    reader.onerror = () => reject(new Error("unreadable blob"));
    reader.readAsArrayBuffer(blob);
  });

/** Unpacks a deck and returns its XML parts as text, by path. */
export const unpack = async (deck: Blob): Promise<Map<string, string>> => {
  const zip = await JSZip.loadAsync(await blobBytes(deck));
  const entries = await Promise.all(
    Object.values(zip.files)
      .filter((file) => !file.dir && /\.(xml|rels)$/u.test(file.name))
      .map(async (file) => [file.name, await file.async("string")] as const),
  );
  return new Map(entries);
};
