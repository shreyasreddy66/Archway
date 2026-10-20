import { z } from "zod";

export type PreferenceStorage = Pick<Storage, "getItem" | "setItem">;

const keyPrefix = "aws-diagrammer.regions.";
const accountIdPattern = /^[0-9]{12}$/u;
const storedRegionsSchema = z.array(z.string().regex(/^[a-z0-9-]+$/u)).min(1).max(64);

/** Region choices are keyed by account ID only; nothing else is stored. */
export const regionPreferenceKey = (accountId: string): string | undefined =>
  accountIdPattern.test(accountId) ? `${keyPrefix}${accountId}` : undefined;

const browserStorage = (): PreferenceStorage | undefined => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
};

export const loadRegionPreference = (
  accountId: string,
  storage: PreferenceStorage | undefined = browserStorage(),
): string[] | undefined => {
  const key = regionPreferenceKey(accountId);
  if (key === undefined || storage === undefined) {
    return undefined;
  }
  try {
    const parsed = storedRegionsSchema.safeParse(JSON.parse(storage.getItem(key) ?? "null"));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

export const saveRegionPreference = (
  accountId: string,
  regions: readonly string[],
  storage: PreferenceStorage | undefined = browserStorage(),
): void => {
  const key = regionPreferenceKey(accountId);
  const parsed = storedRegionsSchema.safeParse([...new Set(regions)].sort());
  if (key === undefined || storage === undefined || !parsed.success) {
    return;
  }
  try {
    storage.setItem(key, JSON.stringify(parsed.data));
  } catch {
    // Storage may be unavailable (private mode, quota); the preference is optional.
  }
};
