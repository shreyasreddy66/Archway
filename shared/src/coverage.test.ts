import { describe, expect, test } from "@jest/globals";

import { coverageGaps, coverageLines, coverageNote } from "./coverage.js";
import type { ScanWarning } from "./schema/scan.js";

const warning = (service: string, code: string, region?: string): ScanWarning => ({
  service,
  code,
  message: `${service} ${code}`,
  ...(region === undefined ? {} : { region }),
});

describe("coverage", () => {
  const warnings: ScanWarning[] = [
    warning("rds", "access-denied", "us-gov-west-1"),
    warning("ec2", "region-failed", "us-gov-east-1"),
    warning("rds", "throttled", "us-gov-west-1"),
    warning("rds", "access-denied", "us-gov-west-1"),
    warning("ec2", "route-blackhole", "us-gov-west-1"),
    warning("s3", "outside-regions"),
    warning("tagging", "invalid-response", "us-gov-west-1"),
    warning("s3", "access-denied"),
  ];

  test("groups coverage gaps by service then region with fixed, deduplicated reasons", () => {
    expect(coverageGaps(warnings)).toEqual([
      { service: "ec2", regions: [{ region: "us-gov-east-1", reasons: ["failed"] }] },
      { service: "rds", regions: [{ region: "us-gov-west-1", reasons: ["access denied", "throttled"] }] },
      { service: "s3", regions: [{ region: "all regions", reasons: ["access denied"] }] },
      { service: "tagging", regions: [{ region: "us-gov-west-1", reasons: ["unexpected response"] }] },
    ]);
  });

  test("ignores findings such as blackhole routes and out-of-scope buckets", () => {
    expect(coverageLines([warning("ec2", "route-blackhole", "us-gov-west-1"), warning("s3", "outside-regions")])).toEqual([]);
    expect(coverageNote([warning("ec2", "missing-member")])).toBeUndefined();
  });

  test("builds the shared coverage note used by the banner and exports", () => {
    expect(coverageNote(warnings)).toBe(
      "Partial scan. Not scanned: ec2: us-gov-east-1 (failed) | rds: us-gov-west-1 (access denied, throttled) | " +
        "s3: all regions (access denied) | tagging: us-gov-west-1 (unexpected response)",
    );
    expect(coverageNote([])).toBeUndefined();
  });

  test("never includes raw warning messages", () => {
    expect(coverageNote([{ ...warning("rds", "access-denied", "us-gov-west-1"), message: "arn:secret" }])).not.toContain("arn:secret");
  });
});
