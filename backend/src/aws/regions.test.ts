import { describe, expect, test } from "@jest/globals";

import {
  buildRegionCatalog,
  loadImplicitGlobalRegion,
  loadSdkPartitionMetadata,
  type SdkPartitionMetadata,
} from "./regions.js";
import type { SupportedAwsPartition } from "./partition.js";

const sdkMetadata: SdkPartitionMetadata = {
  aws: ["aws-global", "us-east-1", "us-west-2"],
  "aws-us-gov": ["aws-us-gov-global", "us-gov-east-1", "us-gov-west-1"],
  "aws-iso": ["aws-iso-global", "us-iso-east-1", "us-iso-west-1"],
  "aws-iso-b": ["aws-iso-b-global", "us-isob-east-1", "us-isob-west-1"],
};

describe("buildRegionCatalog", () => {
  const partitionCases: Array<[SupportedAwsPartition, string]> = [
    ["aws", "us-east-1"],
    ["aws-us-gov", "us-gov-west-1"],
    ["aws-iso", "us-iso-east-1"],
    ["aws-iso-b", "us-isob-east-1"],
  ];

  test.each(partitionCases)("lists SDK metadata for %s", (partition, expectedRegion) => {
    expect(buildRegionCatalog(partition, sdkMetadata, {})).toContain(
      expectedRegion,
    );
  });

  test("merges, deduplicates, and sorts endpoint-only regions", () => {
    expect(
      buildRegionCatalog("aws-us-gov", sdkMetadata, {
        "aws-us-gov": {
          ec2: {
            "us-gov-west-1": "https://existing.example.invalid",
            "us-gov-north-1": "https://custom.example.invalid",
          },
          sts: {
            "us-gov-north-1": "https://custom-sts.example.invalid",
          },
        },
      }),
    ).toEqual(["us-gov-east-1", "us-gov-north-1", "us-gov-west-1"]);
  });

  test("omits SDK global pseudo-regions and requires no AWS client", () => {
    const regions = buildRegionCatalog("aws", sdkMetadata, {});

    expect(regions).not.toContain("aws-global");
    expect(regions).toEqual(["us-east-1", "us-west-2"]);
  });
});

describe("loadSdkPartitionMetadata", () => {
  test("reads every supported partition's regions from the installed SDK", async () => {
    const metadata = await loadSdkPartitionMetadata();

    expect(metadata.aws).toContain("us-east-1");
    expect(metadata["aws-us-gov"]).toEqual(expect.arrayContaining(["us-gov-east-1", "us-gov-west-1"]));
    expect(metadata["aws-iso"]).toContain("us-iso-east-1");
    expect(metadata["aws-iso-b"]).toContain("us-isob-east-1");
    expect(metadata.aws).not.toContain("us-gov-west-1");
  });

  test("rejects an unexpected SDK metadata format", async () => {
    await expect(loadSdkPartitionMetadata(() => Promise.resolve("module.exports = {};"))).rejects.toThrow(
      "unexpected format",
    );
    await expect(
      loadSdkPartitionMetadata(() => Promise.resolve('export const partitionsInfo = {"partitions": 1};')),
    ).rejects.toThrow();
  });
});

describe("loadImplicitGlobalRegion", () => {
  test("reads each partition's implicit global region from SDK metadata", async () => {
    await expect(loadImplicitGlobalRegion("aws")).resolves.toBe("us-east-1");
    await expect(loadImplicitGlobalRegion("aws-us-gov")).resolves.toBe("us-gov-west-1");
    await expect(loadImplicitGlobalRegion("aws-iso")).resolves.toBe("us-iso-east-1");
    await expect(loadImplicitGlobalRegion("aws-iso-b")).resolves.toBe("us-isob-east-1");
  });

  test("fails when the metadata lacks the value", async () => {
    await expect(
      loadImplicitGlobalRegion("aws", () =>
        Promise.resolve('export const partitionsInfo = {"partitions": [{"id": "aws", "regions": {}}]};'),
      ),
    ).rejects.toThrow("no implicit global region");
  });
});
