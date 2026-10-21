# Milestone 2 Progress

NEXT: 2.1 EC2 instances

## Run summary

- Run started 2026-10-21 on branch `m2-inventory` (from `m1-skeleton`).

## Task log

### Task 1.1 — Tagging API collector and shared tag helper

- Summary: Added the regional tagging collector (`taggingCollector`,
  `collectTaggingRegion`) that pages `GetResources` by `PaginationToken` into
  an ARN → tags map; any failure marks the region's tags unavailable with a
  sanitized `tagging` warning. Added the shared `applyTags` helper: Tagging
  API tags win, per-service tags are the fallback, untagged resources of
  covered types become known-empty (decision C2a), and everything else stays
  unknown. Added a generic fixture harness (`replayPages`,
  `isolatedClientConfig`, `loadFixturePages`, token-aware `pageForToken`) and
  moved the scrubbing audit to `fixtureAudit.ts`, extended with the real ID
  shapes Milestone 2 needs (pcx, tgw-attach, fs, fsmt, lt, and others). The
  EC2 mock now delegates to the harness.
- Files: `backend/src/collectors/tagging.ts` (+ test),
  `backend/src/collectors/common/tags.ts` (+ test),
  `backend/src/collectors/test/fixtureHarness.ts` (+ test),
  `backend/src/collectors/test/fixtureAudit.ts` (+ test),
  `backend/src/collectors/test/ec2Mock.ts`, `fixtures/aws/tagging/**`,
  `backend/src/aws/allowedCommands.ts` (+ test expectation),
  `backend/policies/least-privilege.json`, `docs/DECISIONS.md`,
  `backend/package.json`, lockfile.
- Tests: tag precedence, fallback, known-empty for covered types, unknown for
  uncovered types and denied/missing regions, exact-ARN matching, unchanged
  containers/stubs, prefix-agnostic keys; collector paging, empty region,
  denied/throttled/failed/malformed responses, unknown region, reordered
  pages, declared action; harness replay, deep copies, unmocked command,
  unknown region, no network/default credentials; audit over every AWS
  fixture plus real-shape and synthetic cases. Milestone 1 EC2 tests pass
  unchanged. 449 tests pass.
- Commands added to the allowlist: `tag:GetResources` (`GetResourcesCommand`).
- New dependencies: `@aws-sdk/client-resource-groups-tagging-api@3.1153.0`
  supplies the Tagging API the spec names as the primary tag source.
- Golden files: none.

### Task 1.2 — Shared collector helpers

- Summary: Added `backend/src/collectors/common/collect.ts` with the shared
  `RegionContext`, `resourceArn` (partition from identity), `tagsSchema` and
  `readTags`, `nameFrom`, `definedAttrs`, `compareText`, `warningFor(service,
  …)`, `collectPages`, and a single-call `collectCall`. The EC2 collector
  (`ec2.ts`, `ec2Common.ts`) and the tagging collector now delegate to these;
  behavior is unchanged.
- Files: `backend/src/collectors/common/collect.ts` (+ test), `ec2.ts`,
  `ec2Common.ts`, `tagging.ts`.
- Tests: warning mapping for every error family and service with no raw
  message; non-Error rejections; paging order, stop at the first failing page,
  malformed page; single-call wrapper; ARN building for an isolated partition
  and S3's empty-region form; inline tag reading; name fallback and attribute
  filtering. All Milestone 1 collector tests and goldens pass unchanged.
  466 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.
