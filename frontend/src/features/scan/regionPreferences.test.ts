import { describe, expect, test } from "@jest/globals";

import {
  loadRegionPreference,
  regionPreferenceKey,
  saveRegionPreference,
  type PreferenceStorage,
} from "./regionPreferences.js";

const memoryStorage = (): PreferenceStorage & { entries: Map<string, string> } => {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
};

describe("region preferences", () => {
  test("persists and reloads regions keyed by account ID only", () => {
    const storage = memoryStorage();
    saveRegionPreference("111122223333", ["us-gov-west-1", "us-gov-east-1", "us-gov-west-1"], storage);

    expect([...storage.entries.keys()]).toEqual(["aws-diagrammer.regions.111122223333"]);
    expect(storage.entries.get("aws-diagrammer.regions.111122223333")).toBe('["us-gov-east-1","us-gov-west-1"]');
    expect(loadRegionPreference("111122223333", storage)).toEqual(["us-gov-east-1", "us-gov-west-1"]);
    expect(loadRegionPreference("123456789012", storage)).toBeUndefined();
  });

  test("never keys by anything but a 12-digit account ID", () => {
    const storage = memoryStorage();
    expect(regionPreferenceKey("arn:aws-us-gov:sts::111122223333:assumed-role/R/s")).toBeUndefined();
    saveRegionPreference("profile-name", ["us-gov-west-1"], storage);
    expect(storage.entries.size).toBe(0);
  });

  test("ignores corrupt stored values and unavailable storage", () => {
    const storage = memoryStorage();
    storage.entries.set("aws-diagrammer.regions.111122223333", "{not json");
    expect(loadRegionPreference("111122223333", storage)).toBeUndefined();
    storage.entries.set("aws-diagrammer.regions.111122223333", '["../x"]');
    expect(loadRegionPreference("111122223333", storage)).toBeUndefined();

    const broken: PreferenceStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadRegionPreference("111122223333", broken)).toBeUndefined();
    expect(() => saveRegionPreference("111122223333", ["us-gov-west-1"], broken)).not.toThrow();
  });
});
