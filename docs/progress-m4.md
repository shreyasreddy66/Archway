# Milestone 4 Progress

NEXT: Review E1a, E3a, E5a, and F1–F10, then Milestone 5 Task 1.1 (docs/plan-m5.md)

## Run summary

Milestone 4 is complete: all tasks (0.1–5.1, including the new 5.0) and the
completion gate are done, and `docs/plan-m5.md` is written. Branch
`m4-tags`, from `master` (Milestones 1–3), not pushed.

- **Completed:** 0.1, 0.2, 1.1, 1.2, 1.3, 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4,
  4.1, 4.2, 4.3, 5.0, 5.1.
- **Blocked:** none, so there are no `blocked/*` branches.
- **Completion gate (2026-10-21):**
  - typecheck, lint, and test pass (595 backend, 148 frontend, 127 shared =
    870), and `npm run build` succeeds.
  - Built app (stub server, dedicated Unassigned fixture scan, a rules
    directory with the Acme file plus the bundled example). **Under the
    example rules:**
    - picker: "Unassigned (5)", Maritime (1), Ops (1);
    - chip: "5 non-compliant, 2 unknown", and clicking it outlined 5 nodes;
    - the Unassigned view drew exactly the 5 resources, with the list and
      its CSV;
    - inventory CSV: `UNCLASSIFIED`, the coverage note, then the header.
  - **After switching the account to `tag-rules.acme.yaml`:**
    - picker: "Unassigned (4)" (app, ACL, db, target group, matching the
      golden), Legacy (1), Platform (2);
    - the CSV is stamped `CONTROLLED`;
    - **0 scan requests**, no non-local requests, no console errors, and the
      same `.react-flow` element throughout.
- **Provisional decisions to review** (DECISIONS.md, "PROVISIONAL –
  review"):
  - **E1a:** rules-file IDs and collision precedence.
  - **E3a:** compliance scope. Exempt and context types are skipped,
    allowed-value rules apply only when the key is present, and unresolved
    ConnectsTo references are review notes, not violations.
  - **E5a:** "depends on" for Untagged is outbound and transitive through
    resources without a home; a caller-only resource is Orphaned.
  - **F1–F10:** Milestone 5 planning questions.
- **Golden files changed (all intended, diffs reviewed line by line):**
  - `arcgis-enterprise-graph.json`:
    - Task 0.2: `routeTableId` on 6 subnets;
    - Task 3.3: 10 `createdAt` lines;
    - Task 5.1: 5 `Acme.*` tag lines.
  - `arcgis-enterprise-inventory.csv`: new in 4.2; the tags column of 4 rows
    changed in 5.1.
  - **New:**
    - `unassigned.egis.json`, `compliance.egis.json`,
      `unassigned.acme.json`, `compliance.acme.json` (dedicated scan);
    - `arcgis-enterprise-{unassigned,compliance}.{egis,acme}.json`;
    - `arcgis-enterprise-inventory.acme.csv`.
  - **Unchanged:** `arcgis-enterprise-maritime-view.json`,
    `minimal-network-graph.json`, `minimal-network-layout.json`.
- **Remaining:** none in Milestone 4. Milestone 5 is planned in
  `docs/plan-m5.md` (F1–F10 to review first).
- **Review first:**
  1. E5a and the exact Orphaned and Untagged sets in
     `fixtures/golden/unassigned.egis.json` and the Acme counterpart. This
     is the core product behavior of the milestone.
  2. E3a: whether unresolved ConnectsTo references should ever count as
     non-compliance (they are review notes now, as the brief and spec
     suggest).
  3. Task 0.2's data-model change (`routeTableId` on subnets) and the
     fallback to the VPC's main table for older cached scans.
  4. `.gitattributes` now has `fixtures/golden/*.csv -text`. CSV goldens
     are CRLF by design (E7); without this line, checkout would rewrite them
     and break the byte comparison.
  5. Process incidents, both fixed and logged:
     - 0.1's first commit had a lint error hidden by a pipe; there was a
       follow-up fix commit, and commits are now gated on the check output;
     - shell escaping turned `\r\n` and `\n` escapes into raw line breaks in two
       tests, including a Milestone 3 line. They were repaired, and a scan
       of all sources found no others.
  6. The `App.test.tsx` fix: the React Flow test environment was never
     installed there, so earlier tests passed only because they asserted
     before the canvas crashed.
  7. The new committed generators (`fixtures/aws/accounts/arcgis-enterprise/generate.mjs`,
     `fixtures/scans/generate-unassigned-scan.mjs`, run with
     `npm run fixtures:arcgis` / `node …`). Fixtures should change only
     through them.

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
- Correction: the first 0.1 commit went in with one lint error (the check script's exit code was masked by a pipe). Fixed in the follow-up commit "m4: task 0.1 fix lint in generator test"; commits are now gated on the check output.

### Task 0.2 — Subnet route-table associations

- Summary: The EC2 collector records each subnet's governing route table as
  the attribute `routeTableId`, via the new `withRouteTableIds` and the
  existing `routeTableForSubnet`. It uses the explicit association, else the
  VPC's main table, ignoring disassociated entries; it is left unset when
  there is neither. No new AWS commands. `subsystemView` context now adds
  only the route table of each visible subnet (D11 as amended), instead of
  every table of each visible VPC. Scans cached before this attribute existed
  fall back to the VPC's main table (`attrs.main`).
- Files: `backend/src/collectors/ec2Routes.ts` (+ test),
  `backend/src/collectors/ec2.ts`, `shared/src/subsystems/subsystemView.ts`
  (+ test).
- Tests:
  - an explicit association;
  - the main-table fallback;
  - a VPC without a main table leaves the subnet unchanged;
  - a disassociated entry is ignored;
  - input order does not matter;
  - the view includes the associated table and the main table (for a subnet
    without the attribute) and hides an unused table.

  The Milestone 3 routing-context test fixture gained `vpcId`,
  `routeTableId`, `resourceId`, and `main` attributes plus two more tables.
  This is the behavior change the task intends, and the assertions got
  stricter, not looser. 786 tests pass.
- Golden files:
  - **Changed** `fixtures/golden/arcgis-enterprise-graph.json` (intended):
    `routeTableId` added to the 6 subnets (4 private, 2 public); nothing
    else changed.
  - `arcgis-enterprise-maritime-view.json` is unchanged, because both
    tables serve visible subnets.
  - `minimal-network-graph.json` and `minimal-network-scan.json` are
    unchanged, contrary to the plan's estimate: that golden is built from
    the scan fixture's nodes, not through the collector.
- New dependencies: none.

### Task 1.1 — Rules directory and listing

- Summary: `listRulesFiles` reads every `*.yaml`/`*.yml` in
  `~/.aws-diagrammer/rules/`, plus the legacy `tag-rules.yaml` and the
  bundled example. Each is validated with `evaluateRulesText`, and the list
  is sorted by file name. `GET /api/rules/files` serves it: ID, file name,
  source, status, system name and prefix, or a sanitized error.
  `loadRulesFileById` loads only a listed ID, ready for Task 1.2. Shared
  gained `rulesFileIdSchema`, `rulesFileEntrySchema`, and
  `rulesFilesResponseSchema`. New provisional decision **E1a** covers the ID
  pattern and collision precedence.
- Files: `backend/src/rules/rulesDirectory.ts` (+ test),
  `backend/src/server/routes/rulesFiles.ts` (+ test),
  `backend/src/server/app.ts`, `backend/src/server/start.ts`,
  `shared/src/schema/rulesConfig.ts`, `shared/src/index.ts`,
  `docs/DECISIONS.md`.
- Tests:
  - a missing directory lists only the example;
  - valid, invalid, `.yml`, non-YAML, and hidden files, plus the legacy file,
    sorted;
  - no values or paths leak;
  - directory files beat the legacy file;
  - load by ID refuses `../`, absolute paths, and unlisted names;
  - unreadable files show a fixed reason;
  - directory errors propagate;
  - the route needs the session and Origin;
  - a sanitized 500.

  795 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 1.2 — Per-account rules selection

- Summary: `~/.aws-diagrammer/account-rules.json` stores
  `{ accountId → rules file ID }`, validated with Zod (12-digit account IDs,
  file-name IDs). Writes go through a temporary file and a rename, with keys
  sorted. A malformed store is renamed to `account-rules.json.invalid-<id>`
  and treated as empty. `createRulesService` exposes:
  - `loadRules(accountId?)`: the chosen file while it is still listed,
    otherwise the D1 default (legacy file, then the example);
  - `chooseRules`: accepts only listed IDs.

  `GET /api/rules?accountId=` validates the query (400 on anything else).
  `PUT /api/accounts/:accountId/rules` takes a strict body `{ id }` and
  returns 400 for unknown files, bad IDs, or extra fields. Wired in `start.ts`.
- Files: `backend/src/rules/accountRules.ts` (+ test),
  `backend/src/server/routes/rules.ts` (+ test),
  `backend/src/server/start.ts`.
- Tests:
  - the store round-trips, sorted, with no leftover `.tmp` files;
  - quarantine;
  - invalid account and file IDs are rejected;
  - the service defaults, then honors a choice per account;
  - an unlisted ID is refused;
  - a deleted chosen file falls back to the default;
  - the route passes valid account IDs and rejects malformed queries;
  - PUT success, unknown file, traversal, bad account, and extra field.

  802 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 1.3 — Rules picker and reload in the frontend

- Summary: The API client gained `getRules(accountId?)`, `getRulesFiles()`, and
  `chooseRules(accountId, id)`. `useRules(client, accountId, version)` re-reads
  the rules when the account or the version changes, keeping the previous
  state until the new rules arrive. `RulesPicker` (a `calcite-select` plus a
  "Reload rules" button) appears once an account is confirmed:
  - it lists files as `name (prefix)`, with invalid files disabled and
    showing their reason;
  - it saves a choice per account, and Reload re-lists the files;
  - either action bumps the app's rules version.

  Switching or reloading re-evaluates the cached scan with no scan request.
  A sub-system selection that no longer exists under the new rules falls
  back to "All resources".
- Fix found by the new test: `App.test.tsx` never installed the React Flow
  test environment. The canvas threw `ResizeObserver is not defined` once a
  scan loaded, and React unmounted the tree. Earlier tests asserted before
  the crash. It is now installed in `beforeAll`.
- Files: `frontend/src/api/client.ts` (+ test),
  `frontend/src/features/rules/useRules.ts` (+ test),
  `frontend/src/features/rules/RulesPicker.tsx` (+ test),
  `frontend/src/App.tsx` (+ test).
- Tests:
  - client URLs and the PUT body, and its error;
  - the hook re-reads on account and version changes;
  - picker options, disabled invalid files, and the active value;
  - choose then `onChanged`;
  - Reload re-lists and calls `onChanged`;
  - a save error is shown without reloading;
  - in the app, choosing a file and pressing Reload re-read the rules for
    the account with zero `startScan` and no extra `getLatestScan` calls,
    keeping the same `.react-flow` element.

  808 tests pass.
- Built-app check: deferred to the completion gate, which switches rules
  files in the built app.
- New dependencies: none.
- Golden files: none.

### Task 2.1 — Evaluate compliance

- Summary: Added shared `evaluateCompliance(graph, rules)`, which returns
  `{ nodeId, state, violations, review }` per claimable resource, sorted by
  ID.
  - States are compliant, non-compliant, or unknown (unreadable tags,
    decision E3).
  - Violations are missing required keys (defaults plus matching
    `rules[].types` globs, with `{prefix}` expanded), then values outside an
    allowed list (case-sensitive), sorted by key.
  - `review` lists unresolved ConnectsTo references and never changes the
    state.

  Also added `matchesTypeGlob`, `isClaimable`, `requiredKeysFor`, and
  `violationText`. New provisional decision **E3a** covers the scope details.
  The plan's separate `typeGlob.test.ts` is folded into
  `evaluateCompliance.test.ts`.
- Files: `shared/src/compliance/typeGlob.ts`,
  `shared/src/compliance/evaluateCompliance.ts` (+ test),
  `shared/src/index.ts`, `docs/DECISIONS.md` (E3a).
- Tests:
  - type globs (exact, `ec2:*`, `*`, no regex leakage);
  - required keys per type, and under a second prefix;
  - missing and not-allowed violations with text;
  - unknown tags;
  - exempt globs, context, containers, and stubs skipped;
  - unresolved references as review on a compliant resource;
  - the Acme prefix re-evaluates differently;
  - deterministic under shuffling.

  816 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 2.2 — Violations in the side panel and a summary chip

- Summary: The app evaluates compliance on the view-time graph
  (`evaluateCompliance(withDeclaredDependencies(...).graph, rules)`),
  memoized on the scan and the rules, and passes it to the canvas and the
  side panel.
  - The side panel's "Tag compliance" section lists each violation, or
    "Compliant", or "Unknown: tags could not be read", plus "Declared
    references to review" when ConnectsTo names match nothing.
  - The canvas toolbar shows a `calcite-chip`: "N non-compliant" (plus
    ", M unknown"), counting only the drawn view (E4). It is a status for
    now; Task 2.3 makes it a button that turns on the overlay.
  - `calcite-chip` is registered, mocked, and covered by the existing
    registration test.
- Files: `frontend/src/features/compliance/ComplianceChip.tsx` (+ test),
  `frontend/src/features/details/SidePanel.tsx` (+ test),
  `frontend/src/diagram/ArchitectureCanvas.tsx` (+ test),
  `frontend/src/App.tsx`, `frontend/src/calciteComponents.ts`,
  `frontend/src/test/calciteMock.tsx`, `frontend/src/styles.css`.
- Tests:
  - chip text with and without unknowns;
  - the status role versus a labelled, focusable button that fires
    `onActivate`;
  - side panel violations, review, Compliant, Unknown, and no section
    without a result;
  - on the canvas, the chip counts the whole account, then only the
    Maritime view after switching.

  822 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 2.3 — Tag overlay

- Summary: The canvas toolbar has a "Tag overlay" Calcite checkbox, and the
  compliance chip is now a button that turns the overlay on (E4). With the
  overlay on:
  - non-compliant resources get `diagram-node--non-compliant`, outlined in
    `--calcite-color-status-warning`, on "All resources" and on sub-system
    views;
  - their accessible names gain ", non-compliant";
  - role, overlay, and highlight classes are combined, never replaced;
  - node positions do not change, and the canvas element is kept.
- Files: `frontend/src/diagram/ArchitectureCanvas.tsx` (+ test),
  `frontend/src/styles.css`. `flowModel.ts`, listed in the plan, did not
  need changes: the overlay is applied where the highlight already was.
- Tests: the chip click turns the overlay on; outline class and accessible
  name; a compliant node is unaffected; positions are unchanged; on the
  Maritime view the classes combine (member, non-compliant, highlight); the
  checkbox turns it off; the same `.react-flow` element is kept. The Task 2.2
  chip test now finds the chip as a button, the intended change of this
  task. 823 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 3.1 — Orphaned and Untagged

- Summary: Added shared `unassigned(graph, tagKeys, rules)`, which returns
  sorted `orphaned`, `untagged`, and `unreadable` ID lists over claimable
  resources without a sub-system tag (context infrastructure, containers,
  stubs, and exempt types excluded). A resource is Untagged when a homed
  resource reaches it outbound through `lb-target` or `connects-to` edges,
  discovered or declared, transitively through resources without a home.
  Otherwise it is Orphaned. Resources with unreadable tags are listed apart.
  `unassignedIds` applies the Orphaned, Untagged, or Both filter. New
  provisional decision **E5a** covers direction and transitivity.
- Files: `shared/src/subsystems/unassigned.ts` (+ test),
  `shared/src/index.ts`, `docs/DECISIONS.md` (E5a).
- Tests:
  - exact sets for all three lists;
  - discovered (ALB → TG → web) and declared paths;
  - exempt (S3), VPC, container, and stub exclusions;
  - a caller-only resource is Orphaned;
  - the Acme prefix gives different exact sets;
  - filters;
  - deterministic under shuffling.

  830 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 3.2 — Unassigned in the picker and on the canvas

- Summary: "Unassigned (N)" sits at the top of the sub-system picker, with N
  = Orphaned + Untagged so the count is always visible. Its value is a
  NUL-prefixed constant that cannot be an AWS tag value. Selecting it:
  - shows an "Unassigned filter" select (Orphaned and Untagged, Orphaned,
    or Untagged; the default is both);
  - draws those resources in place, with their containers and routing path
    as muted context.

  The shared context pass is exported as `withContext(graph, chosen)`;
  `subsystemView` now calls it with no behavior change, and the Maritime
  view golden still passes byte for byte. The app memoizes
  `unassigned(...)` on the view graph and the rules. A rules switch keeps an
  Unassigned selection.
- Files: `shared/src/subsystems/subsystemView.ts` (+ test),
  `shared/src/index.ts`, `frontend/src/features/subsystems/SubsystemPicker.tsx`
  (+ test), `frontend/src/App.tsx`.
- Tests:
  - picker order with Unassigned first and its count;
  - the filter is hidden until Unassigned is selected;
  - filter options and changes;
  - `withContext` draws the chosen resource, its subnet, VPC, Region, and NAT
    as context, hides others, keeps only visible edges, and is deterministic
    under shuffling;
  - the existing Maritime golden is unchanged.

  832 tests pass.
- New dependencies: none.
- Golden files: none (the Maritime view golden was verified unchanged).

### Task 3.3 — Created dates from collector responses

- Summary: Collectors record an ISO `createdAt` attribute from fields their
  existing calls already return (decision E6; no new commands):

  | Collector | Source field |
  | --- | --- |
  | EC2 instances | `LaunchTime` |
  | Auto Scaling | `CreatedTime` |
  | DynamoDB | `CreationDateTime` |
  | ECS services | `createdAt` |
  | EFS | `CreationTime` |
  | EKS clusters and node groups | `createdAt` |
  | ElastiCache | `CacheClusterCreateTime` / `ReplicationGroupCreateTime` |
  | ELB load balancers | `CreatedTime` |
  | RDS | `InstanceCreateTime` / `ClusterCreateTime` |
  | S3 | `CreationDate` (already recorded) |

  Lambda functions and target groups have no created date. The shared
  `timestampSchema` (`Date` or string) and `isoTimestamp` live in
  `collectors/common/collect.ts`, and S3 now uses them instead of its own
  helper.
- Files: `backend/src/collectors/common/collect.ts` (+ test), the nine
  collectors above plus `s3.ts`, their tests, the per-service fixtures under
  `fixtures/aws/<service>/us-gov-west-1/` (date fields added), and the
  ArcGIS generator and its regenerated fixture files.
- Tests:
  - `isoTimestamp` converts `Date` objects and strings;
  - every collector test asserts an ISO `createdAt` on each of its resource
    types from the fixture.

  The fixture changes add fields only; existing assertions are unchanged.
  845 tests pass.
- Golden files: **changed** `fixtures/golden/arcgis-enterprise-graph.json`
  (intended): 10 `createdAt` lines added (7 instances, RDS, EFS, ALB);
  nothing else changed. The Maritime view golden is unchanged.
- New dependencies: none.

### Task 3.4 — Unassigned list

- Summary: Added shared `unassignedRows(graph, result, filter)`, with rows
  `{ id, type, name, region, createdAt?, category }`, and
  `sortUnassignedRows(rows, key?, direction)`. The default order is
  category, type, name; one column can be chosen either way; unknown dates
  sort last in both directions; ties break by ID (decision E10). The same
  rows will feed the Unassigned CSV in Task 4.3.

  `UnassignedList` renders below the canvas when Unassigned is selected.
  - Columns are type label, name, region, created date (`YYYY-MM-DD` or
    "unknown"), and category.
  - Headers are buttons that toggle the sort, with `aria-sort`.
  - Each name is a button that centers its resource.
- Files: `shared/src/subsystems/unassignedRows.ts` (+ test),
  `shared/src/index.ts`,
  `frontend/src/features/unassigned/UnassignedList.tsx` (+ test),
  `frontend/src/App.tsx`, `frontend/src/styles.css`.
- Tests: rows per filter, with and without dates; default order; sorting
  both directions with unknown dates last; ID tie-break independent of input
  order; cell text; sort buttons and `aria-sort`; name centers. 852 tests
  pass.
- New dependencies: none.
- Golden files: none.

### Task 4.1 — Shared export stamp and CSV writer

- Summary:
  - Added shared `exportStamp(rules, warnings)`: the marking text and color
    when the rules file enables markings, and the coverage note (from the
    shared `coverageNote`) when the scan was partial. This is the single
    stamp function every export uses (AGENTS.md); Milestone 5 reuses it.
  - Added `csvCell` and `toCsv(header, rows, stamp)`:
    - RFC 4180 quoting;
    - CRLF line ends, no BOM;
    - the marking as the first and last line, and the coverage note second;
    - formula-like cells (starting with `=`, `+`, `-`, `@`, tab, or CR)
      prefixed with `'` (decision E7). Tab and CR go beyond E7's list,
      following the OWASP guidance.
- Files: `shared/src/export/exportStamp.ts`, `shared/src/export/csv.ts`
  (+ `csv.test.ts`, which covers both), `shared/src/index.ts`.
- Tests: the stamp with and without markings, rules, or gaps (findings
  ignored, no raw messages); quoting; formula neutralization, including a
  quoted formula cell; the stamped layout; an unstamped CSV; no BOM. 858
  tests pass.
- New dependencies: none.
- Golden files: none.

### Task 4.2 — CSV inventory

- Summary: Added shared `inventoryRows(graph, rules)` and
  `inventoryCsv(graph, rules, warnings)`: one row per claimable resource in
  the given view (decision E8), sorted by ID. The columns are the spec's:
  - type, ID, name, region, AZ;
  - VPC: the resource ID of the nearest VPC ancestor;
  - subnet: the parent subnet, or the sorted attached subnets for multi-AZ
    resources;
  - tags: sorted `key=value; …` with `\`-escaped separators, or `unknown`
    (E9);
  - compliance: `compliant`, `unknown`, or the violations joined by `; `.

  It is stamped through `exportStamp`/`toCsv`. `ExportCsvButton` builds the
  CSV at click time and saves it through a local Blob URL (no network). The
  app shows "Export CSV" for the current view.
- `.gitattributes` gained `fixtures/golden/*.csv -text`. CSV goldens carry
  CRLF (E7), and the existing `fixtures/** eol=lf` rule would otherwise
  rewrite them on checkout and break the byte comparison.
- Files: `shared/src/export/inventory.ts` (+ test), `shared/src/index.ts`,
  `frontend/src/features/export/ExportCsvButton.tsx` (+ test),
  `frontend/src/App.tsx`, `backend/src/scan/arcgisEnterprise.test.ts`,
  `.gitattributes`, `fixtures/golden/arcgis-enterprise-inventory.csv`.
- Tests:
  - exact rows, including unknown tags, a multi-AZ subnet list, escaping,
    and compliance text;
  - tags text;
  - the stamped CSV is stable under shuffling;
  - the button builds at click time and downloads through a revoked blob
    URL with the CSV MIME type and exact content;
  - the ArcGIS whole-account inventory matches its golden, with the marking
    first, the coverage note second, and the header third.

  860 tests pass.
- Golden files: **new** `fixtures/golden/arcgis-enterprise-inventory.csv`
  (13 resources, example rules, marking enabled, partial-scan note).
- New dependencies: none.

### Task 4.3 — Unassigned list CSV

- Summary: Added shared `unassignedCsv(rows, stamp)`, with columns type, ID,
  name, region, created (ISO, or `unknown`), and category, keeping rows in
  the order given. "Export Unassigned CSV" on the Unassigned list writes the
  rows in the list's current sort order through the same `toCsv` and
  `exportStamp` as the inventory.
- Files: `shared/src/subsystems/unassignedRows.ts` (+ test),
  `shared/src/index.ts`, `frontend/src/features/unassigned/UnassignedList.tsx`
  (+ test), `frontend/src/App.tsx`.
- Tests: the exact stamped CSV in a non-default sort, with an unknown date;
  in the UI, sorting by Created and then exporting gives a file named for
  the account, starting with the marking, with rows in the sorted order.
  862 tests pass.
- Process note: escaped `\r\n` in shell heredocs turned into real line breaks
  in source (twice). Lines that need escapes are now written with the
  file-writing tool and spliced in.
- New dependencies: none.
- Golden files: none.

### Task 5.0 — Unassigned and compliance golden on a dedicated fixture scan

- Summary: Added `fixtures/scans/unassigned-scan.json`, a scan produced by
  the committed generator `fixtures/scans/generate-unassigned-scan.mjs` and
  validated with `scanSchema`. It holds one of each kind:
  - homed and compliant: an ALB (Ops) and `ua-app-01` (Maritime);
  - Untagged through a discovered load balancer: the target group and
    `ua-web-01`;
  - Untagged through a declared ConnectsTo: `ua-db-01`;
  - Orphaned and non-compliant: `ua-orphan-01` (Environment `Prod` not
    allowed);
  - Orphaned in the regional band: an untagged S3 bucket;
  - two unreadable-tag hosts, one reached by a declared reference to its
    instance ID;
  - context infrastructure: VPC, subnet, and a route table (also exempt);
  - an exempt `ec2:network-acl`;
  - an unresolved reference (`ua-license-server`);
  - one denied service (Lambda).

  It also carries `Acme.*` tags for Task 5.1. The test evaluates it under
  `fixtures/config/tag-rules.egis.yaml`.
- Files: `fixtures/scans/generate-unassigned-scan.mjs`,
  `fixtures/scans/unassigned-scan.json`,
  `shared/src/subsystems/unassignedGolden.test.ts`, the two goldens.
- Tests:
  - exact Orphaned (2), Untagged (3), and unreadable (2) sets;
  - compliance covers exactly the 9 claimable resources (route table and
    ACL excluded): compliant ALB, compliant app with its review note, the
    orphan's three violations, the database's two, unknown hosts;
  - both goldens byte for byte;
  - identical results for shuffled input.

  866 tests pass.
- Golden files: **new** `fixtures/golden/unassigned.egis.json` and
  `fixtures/golden/compliance.egis.json`. Per the run brief, these may only
  change with a task that changes that behavior.
- New dependencies: none.

### Task 5.1 — Second rules file with a different prefix

- Summary: Added `fixtures/config/tag-rules.acme.yaml`. It differs from the
  EGIS rules in every respect that matters:
  - prefix `Acme` and a `,` delimiter;
  - required `{prefix}.Subsystem` and `{prefix}.Owner`;
  - ELB types require `CostCenter`;
  - `Environment` must be `prod` or `test`;
  - exempts `s3:*` and route tables;
  - marking "CONTROLLED".

  The ArcGIS generator adds `Acme.*` tags to the ALB, web hosts, and RDS,
  and the fixture was regenerated. Both scans are re-evaluated under both
  rules files from one scan, with no rescan:
  - **Dedicated scan (shared test):** exact Acme sets. Orphaned is app, db,
    and the network ACL (no longer exempt); Untagged is the target group;
    the bucket is now exempt. Acme-only compliance shows ALB missing
    CostCenter, web missing Acme.Owner, and the orphan's Environment `Prod`
    outside `[prod, test]`. The EGIS ConnectsTo review note disappears.
  - **ArcGIS (backend end-to-end test):** Unassigned, compliance, and
    inventory under both rules from the single mocked scan. Under Acme,
    Portal, Server, and others become Orphaned (no Maritime), and the Acme
    CSV is stamped "CONTROLLED".
- Cleanup: five template literals in `arcgisEnterprise.test.ts` (one from
  Milestone 3) ended in a raw line break instead of `\n`, from shell
  escaping. They are restored with a byte-level fix. A scan of all sources
  found no other cases.
- Files: `fixtures/config/tag-rules.acme.yaml`,
  `fixtures/aws/accounts/arcgis-enterprise/generate.mjs` and its regenerated
  files (instances, RDS, tagging, README),
  `shared/src/subsystems/unassignedGolden.test.ts`,
  `backend/src/scan/arcgisEnterprise.test.ts`, goldens.
- Tests: exact Acme sets and compliance on the dedicated scan; differs from
  EGIS; Acme goldens; ArcGIS both-rules goldens and key assertions. 869
  tests pass.
- Golden files:
  - **Changed (intended, Acme tags added to the fixture):**
    - `arcgis-enterprise-graph.json`: 5 tag lines;
    - `arcgis-enterprise-inventory.csv`: the tags column of 4 rows (web-01,
      web-02, ALB, RDS).
  - **New:** `unassigned.acme.json`, `compliance.acme.json`,
    `arcgis-enterprise-unassigned.egis.json`,
    `arcgis-enterprise-unassigned.acme.json`,
    `arcgis-enterprise-compliance.egis.json`,
    `arcgis-enterprise-compliance.acme.json`,
    `arcgis-enterprise-inventory.acme.csv`.
  - Unchanged: the Maritime view and the dedicated EGIS goldens.
- New dependencies: none.
