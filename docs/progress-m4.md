# Milestone 4 Progress

IN PROGRESS: 0.2 Subnet route-table associations
NEXT: 0.2 Subnet route-table associations

## Run summary

(Written at the end of the run.)

## Task log

### Setup — plan alignment

- `docs/plan-m4.md` already existed (written and reviewed before this run).
  It was aligned with the run brief rather than rewritten:
  - Task 2.1 now flags unresolved ConnectsTo references as `review` notes,
    not violations.
  - New Task 5.0 adds a dedicated fixture scan with orphaned, untagged,
    exempt, tags-unknown, context, compliant, and non-compliant resources,
    with exact-set goldens.
  - Task 5.1 re-evaluates both scans under the second (Acme) rules file.
- "Hot reload without rescan" is met by E2 (as confirmed): a Reload action
  plus re-reading on page load, with no file watcher.

### Task 0.1 — Fixture account generator in the repo

- Summary: Ported the ArcGIS Enterprise fixture generator (the Milestone 3
  Python script outside the repo) to
  `fixtures/aws/accounts/arcgis-enterprise/generate.mjs`, using Node
  built-ins only. It writes to its own folder, or to a directory given as
  the first argument. Its output is byte-identical to the committed
  fixtures, README included. Added `npm run fixtures:arcgis` and listed it
  in the AGENTS.md Commands section.
- Files: `fixtures/aws/accounts/arcgis-enterprise/generate.mjs`,
  `backend/src/scan/arcgisFixtureGenerator.test.ts`, `package.json`,
  `AGENTS.md`.
- Tests: generating into a temporary directory gives exactly the committed
  file set, byte for byte, and every generated JSON file passes the scrubbing
  audit. 780 tests pass.
- New dependencies: none.
- Golden files: none.
