# Milestone 4 Plan — Tags and Unassigned

Date: 2026-10-21

## Goal and boundaries

Make tag rules a first-class, per-account configuration and use them:

- **Rules files:** several rules files, one per system, chosen per account
  and reloaded without a rescan.
- **Compliance:** required keys and allowed values per resource, shown in the
  side panel, a summary chip, and a tag overlay on either view.
- **Unassigned:** a built-in picker entry with Orphaned and Untagged filters,
  drawn in place, with a sortable list.
- **CSV inventory export:** stamped with classification markings and the
  coverage note through one shared function.

Milestone 4 is done when switching the ArcGIS fixture account to a second
rules file with a different prefix re-evaluates sub-systems, compliance,
Unassigned, and the CSV without a rescan.

Out of scope:

- Milestone 5: SVG, PNG, draw.io, and PowerPoint exports, and canvas
  classification banners. The shared stamp function is built here for CSV;
  Milestone 5 reuses it.
- Milestone 6: layout pinning, the fixture recorder, Playwright, and the
  release bundle.
- Phase 2: edge suggestions.

Each numbered task below is one change, is scoped to less than one hour, and
must stop after its own definition of done.

Open questions are recorded in `docs/DECISIONS.md` as E1–E10. They were all
confirmed as proposed on 2026-10-21. The same review:
- confirmed D3a and D4a, and the Milestone 1 B decisions;
- amended D11: route tables are linked to their subnets in Task 0.2;
- added Task 0.1, which moves the fixture generator into the repo.

## Rules for every task

- Read `AGENTS.md` and `docs/SPEC.md` before starting the task.
- Do only the named task; do not begin the next task in the same change.
- Use strict TypeScript and no `any`.
- Do not contact AWS or read the developer's AWS configuration in tests.
- Run `npm run typecheck`, `npm run lint`, and `npm test` before finishing.
- Record any spec deviation or new product decision in `docs/DECISIONS.md` in
  the same change.
- In the task summary, give a one-line justification for every newly added
  npm package, and state which files and tests changed.
- No new AWS commands are expected. Created dates (Task 3.3) come from
  responses the collectors already receive.

### View-time evaluation (applies to every task)

- Compliance, Unassigned, and CSV rows are pure functions in `shared` over
  the cached scan plus the active rules file (decision D2). Nothing derived
  from rules is written to the scan cache.
- Rules-dependent results are memoized on the scan and the rules, so
  switching rules re-renders without remounting the canvas.
- Tag keys come only from the rules file. The "EGIS" grep test from
  Milestone 3 stays green.
- Every function is deterministic and ships an order-shuffling test.

### Lessons carried from Milestones 1–3 (hard rules)

- **Check each plan expectation against the spec rule it exercises before
  writing the test.** In Milestone 3 the plan said a caller would be hidden,
  but spec rule 4 includes it. When the plan and spec disagree, the spec
  wins and the summary says so.
- **Golden files are compared byte for byte** (LF pinned by
  `.gitattributes`) and regenerated only with `WRITE_GOLDEN=1` for intended
  changes, called out in the summary. Hand-built scans pass `scanSchema`
  (UUID `scanId`).
- **Fixture accounts are generated, not hand-edited.** Keep the generator's
  output byte-stable, and review every golden diff line by line.
- **End-to-end scans mock every registered client** and guard the registry.
- **The canvas never remounts.** A new graph keeps the old geometry until the
  new layout lands, then fits. Every frontend task asserts the same
  `.react-flow` element across the change it introduces.
- **Run the full `npm run build` before browser checks.** Check with the
  local stub server and fixture scans (no AWS). Fill Calcite inputs with
  `setFocus()` plus typing, and report console errors and non-local
  requests.
- **React Flow node classes:** combine role, overlay, and highlight classes;
  never replace one with another.
- **Prefer Calcite components that are already registered and mocked**
  (`calcite-select`, `calcite-checkbox`). A new Calcite component needs its
  registration import, a mock, and the registration test in the same task.

## Build plan

### 0. Groundwork

#### [x] Task 0.1 — Fixture account generator in the repo (45 min)

Port the ArcGIS Enterprise fixture generator (a Python script kept outside
the repo during Milestone 3) to a Node script,
`fixtures/aws/accounts/arcgis-enterprise/generate.mjs`, run with
`npm run fixtures:arcgis`. Its output must be byte-identical to the
committed fixture files. Later fixture changes edit the script and
regenerate. No new dependencies (Node built-ins only).

Files to create:

- `fixtures/aws/accounts/arcgis-enterprise/generate.mjs`
- `backend/src/scan/arcgisFixtureGenerator.test.ts`

Files to update:

- root `package.json` (the script), with the Commands list in `AGENTS.md`
  updated in the same change
- the fixture README

Tests to add:

- Generating into a temporary directory reproduces every committed fixture
  file byte for byte.
- The output passes the scrubbing audit.

#### [x] Task 0.2 — Subnet route-table associations (55 min)

The EC2 route normalizer records each subnet's route table as the subnet
attribute `routeTableId`, using the explicit association or else the VPC's
main table (decision D11 as amended). This uses data `DescribeRouteTables`
already returns; no new commands.

`subsystemView`'s context then adds only the route tables of visible
subnets, instead of every table of each visible VPC.

Intended golden changes, reviewed line by line and called out in the
summary:
- `minimal-network-graph.json`;
- the ArcGIS graph and Maritime view goldens. The Maritime view loses the
  public route table only if no visible subnet uses it.

Files to update:

- `backend/src/collectors/ec2Routes.ts` (+ test)
- `shared/src/subsystems/subsystemView.ts` (+ test)
- the affected goldens and `fixtures/scans/minimal-network-scan.json`

Tests to add:

- An explicit association.
- A main-table fallback.
- A subnet with no table in a VPC without a main table keeps no attribute.
- The view includes only associated tables.
- Deterministic under shuffling.

### 1. Rules files per account

#### [x] Task 1.1 — Rules directory and listing (45 min)

Read every `*.yaml` in `~/.aws-diagrammer/rules/`, plus the legacy
`~/.aws-diagrammer/tag-rules.yaml` and the bundled example, each validated
with `evaluateRulesText`. `GET /api/rules/files` lists them:

- `{ id, fileName, source, status, systemName?, tagPrefix?, error? }`;
- sorted by file name;
- IDs are file names, never paths (decision E1).

Files to create:

- `backend/src/rules/rulesDirectory.ts` (+ test)
- `backend/src/server/routes/rulesFiles.ts` (+ test)

Files to update:

- `backend/src/server/app.ts`
- `backend/src/server/start.ts`
- `shared/src/schema/rulesConfig.ts` (the listing schema)

Tests to add:

- Valid, invalid, and non-YAML files.
- A missing directory gives an empty list plus the example.
- Path traversal in names is rejected.
- The listing is sorted.
- The route needs the session and the Origin checks.

#### [x] Task 1.2 — Per-account rules selection (45 min)

Store `{ accountId → rules file ID }` in
`~/.aws-diagrammer/account-rules.json`, validated with Zod and written
atomically like saved targets.

- `GET /api/rules?accountId=` returns the chosen file. Unknown or missing
  choices fall back to the D1 order.
- `PUT /api/accounts/:accountId/rules` stores a choice. Only listed IDs are
  accepted.

Files to create:

- `backend/src/rules/accountRules.ts` (+ test)

Files to update:

- `backend/src/server/routes/rules.ts` (+ test)

Tests to add:

- Round trip.
- A malformed store is quarantined (decision B9 pattern).
- Unknown IDs are rejected with 400.
- A 12-digit account ID is enforced.
- No path is ever echoed.

#### [x] Task 1.3 — Rules picker and reload in the frontend (50 min)

A "Rules file" `calcite-select` in the account header lists the files, with
invalid ones disabled and their reason as the option label. The choice is
saved per account. A "Reload rules" action re-fetches the active file
(decision E2).

`useRules` becomes keyed by account and exposes `reload()`. Switching or
reloading re-evaluates the cached scan with no scan request.

Files to update:

- `frontend/src/api/client.ts` (+ test)
- `frontend/src/features/rules/useRules.ts` (+ test)
- `frontend/src/App.tsx`

Files to create:

- `frontend/src/features/rules/RulesPicker.tsx` (+ test)

Tests to add:

- Listing and disabled invalid files.
- Saving the choice.
- Reload re-fetches.
- No `/api/scans` call happens on switch.
- The canvas element is kept.

Built-app check: switch between the example rules and a second-prefix file,
and confirm the picker values change with no scan request.

### 2. Compliance

#### [x] Task 2.1 — Evaluate compliance (55 min)

Add a pure `evaluateCompliance(graph, rules)`. Per claimable resource, it
returns violations:

- `{ kind: "missing", key }`
- `{ kind: "not-allowed", key, value, allowed }`

How rules apply:

- `defaults.required` plus every `rules[].types` glob match (`ec2:*`, exact
  types) give the required keys, with `{prefix}` expanded.
- `rules[].key` / `allowed` apply when the key is present.
- Context types (`isContextNode`) and `exempt.types` globs are skipped.
- Unknown tags give the state `unknown`, not a violation (decision E3).
- ConnectsTo references that resolve to nothing in the account are returned
  as `review` notes, not violations. The spec draws them as external stubs
  and says they are not compliance errors; the run brief asks for them to be
  flagged for review.

Files to create:

- `shared/src/compliance/evaluateCompliance.ts` (+ test)
- `shared/src/compliance/typeGlob.ts` (+ test)

Tests to add:

- Unresolved ConnectsTo references become review notes, never violations.
- Defaults.
- Type globs.
- Prefix expansion.
- Allowed values (case-sensitive, decision D10).
- Exempt globs.
- Unknown tags.
- Containers and stubs are skipped.
- A second prefix gives different results.
- Deterministic under shuffling.

#### [ ] Task 2.2 — Violations in the side panel and a summary chip (45 min)

The side panel gains a "Tag compliance" section listing each violation, or
"Compliant", or "Unknown: tags could not be read". A `calcite-chip`
(registered, mocked, and registration-tested in this task) in the canvas
toolbar shows "N non-compliant". It counts the current view only, and
clicking it turns on the overlay from Task 2.3 (decision E4).

Files to update:

- `frontend/src/features/details/SidePanel.tsx` (+ test)
- `frontend/src/diagram/ArchitectureCanvas.tsx` (+ test)
- `frontend/src/calciteComponents.ts`
- `frontend/src/test/calciteMock.tsx`

Files to create:

- `frontend/src/features/compliance/ComplianceChip.tsx` (+ test)

#### [ ] Task 2.3 — Tag overlay (40 min)

A "Tag overlay" checkbox outlines non-compliant resources in the Calcite
warning color, on "All resources" and on any sub-system view. Accessible
names gain ", non-compliant". The overlay class is combined with role and
highlight classes, never replacing them.

Files to update:

- `frontend/src/diagram/flowModel.ts`
- `frontend/src/diagram/ArchitectureCanvas.tsx` (+ test)
- `frontend/src/styles.css`

Tests to add:

- Outline classes on both views.
- Combined classes.
- Toggling keeps node positions and the canvas element.

### 3. Unassigned

#### [ ] Task 3.1 — Orphaned and Untagged (50 min)

Add a pure `unassigned(graph, tagKeys, rules)`. Over claimable resources
without a sub-system tag (excluding context types and `exempt.types`):

- **Untagged:** a homed resource depends on it (an incoming `lb-target` or
  `connects-to` edge from a resource with a sub-system).
- **Orphaned:** otherwise.

Unknown-tag resources are listed separately as "tags unreadable", never as
orphaned (decision E5).

Files to create:

- `shared/src/subsystems/unassigned.ts` (+ test)

Tests to add:

- Each category.
- Declared and discovered edges both count.
- Exempt and context types are excluded.
- A second prefix changes the result.
- Deterministic under shuffling.

#### [ ] Task 3.2 — Unassigned in the picker and on the canvas (50 min)

"Unassigned (N)" sits at the top of the sub-system picker, with its count
always visible. Selecting it draws the Unassigned resources in place, plus
their containers as context (reusing the context pass). An
"Orphaned / Untagged / Both" filter appears, with Both as the default.

Files to update:

- `frontend/src/features/subsystems/SubsystemPicker.tsx` (+ test)
- `frontend/src/App.tsx`
- `shared/src/subsystems/subsystemView.ts`: export the context pass for
  reuse, with no behavior change. The Maritime golden must stay
  byte-identical.

#### [ ] Task 3.3 — Created dates from collector responses (55 min)

Collectors add an ISO `createdAt` attribute where the response they already
fetch provides one (decision E6):

| Service | Field |
| --- | --- |
| EC2 | `LaunchTime` |
| RDS | `InstanceCreateTime` / `ClusterCreateTime` |
| S3 | `CreationDate` |
| EFS | `CreationTime` |
| ELB | `CreatedTime` |
| EKS | `createdAt` |
| ECS | `createdAt` (services) |
| DynamoDB | `CreationDateTime` |
| ElastiCache | `CacheClusterCreateTime` |
| Lambda | none; `LastModified` is not a created date |

No new commands. Regenerate the ArcGIS fixture with launch times and update
the goldens as an intended change.

Files to update:

- the listed collectors (+ tests)
- the ArcGIS fixture generator output
- `fixtures/golden/arcgis-enterprise-graph.json`

#### [ ] Task 3.4 — Unassigned list (50 min)

A sortable table below the canvas when Unassigned is selected, with columns
type, name, region, created date (or "unknown"), and category. It can be
sorted by any column (deterministic tie-break by ID). Each row centers its
node. The table is keyboard sortable via header buttons with `aria-sort`.

Files to create:

- `frontend/src/features/unassigned/UnassignedList.tsx` (+ test)

### 4. CSV export

#### [ ] Task 4.1 — Shared export stamp and CSV writer (50 min)

Add a pure `exportStamp(rules, warnings)` that returns the marking text (or
nothing when disabled) and the coverage note, the one function every export
uses (AGENTS.md). Add a pure `toCsv(header, rows, stamp)`:

- RFC 4180 quoting and CRLF line ends;
- a marking line at the top and bottom;
- the coverage note line after the top marking when the scan was partial;
- cells starting with `=`, `+`, `-`, or `@` prefixed with `'` (formula
  injection, decision E7).

Files to create:

- `shared/src/export/exportStamp.ts` (+ test)
- `shared/src/export/csv.ts` (+ test)

#### [ ] Task 4.2 — CSV inventory (55 min)

Add a pure `inventoryRows(graph, rules)`. It produces one row per claimable
resource, sorted by ID, with columns type, ID, name, region, AZ, VPC,
subnet, tags (`key=value; …`, keys sorted), and compliance (`compliant`,
`unknown`, or the violations joined).

An "Export CSV" button downloads the current view through a Blob URL (local
only; no network). Add a golden `fixtures/golden/arcgis-enterprise-inventory.csv`
for the example rules.

Files to create:

- `shared/src/export/inventory.ts` (+ test)
- `frontend/src/features/export/ExportCsvButton.tsx` (+ test)
- the golden

#### [ ] Task 4.3 — Unassigned list CSV (30 min)

"Export CSV" on the Unassigned list writes its rows in the current sort
order through the same `toCsv` and stamp.

### 5. End-to-end golden

#### [ ] Task 5.0 — Unassigned and compliance golden on a dedicated fixture scan (50 min)

Add a hand-built scan, `fixtures/scans/unassigned-scan.json` (validated with
`scanSchema`). It contains at least one resource of each kind:

- orphaned;
- untagged (reached by a homed resource through `lb-target` and through
  `connects-to`);
- exempt type;
- tags unknown;
- context infrastructure;
- compliant;
- non-compliant (missing key, and value not allowed).

Tests assert the exact Orphaned, Untagged, and tags-unreadable ID sets, plus
the compliance results. Goldens:

- `fixtures/golden/unassigned.egis.json`
- `fixtures/golden/compliance.egis.json`

Never update these to make a test pass unless a task changes that behavior.

#### [ ] Task 5.1 — Second rules file with a different prefix (55 min)

Add `fixtures/config/tag-rules.acme.yaml`, with prefix `Acme` and different
required keys and allowed values. Give the ArcGIS fixture a few `Acme.*`
tags (generator, README, and the M2 golden as an intended change).

The same scans (the dedicated scan from Task 5.0 also carries `Acme.*` tags)
are re-evaluated under the Acme rules. The backend end-to-end test evaluates sub-systems, compliance, Unassigned,
and the inventory CSV under both rules files from one mocked scan, with
goldens:

- `arcgis-enterprise-compliance.egis.json` and
  `arcgis-enterprise-compliance.acme.json`;
- `arcgis-enterprise-unassigned.egis.json` and
  `arcgis-enterprise-unassigned.acme.json`;
- `arcgis-enterprise-inventory.acme.csv`.

Tests to add:

- Results differ only where the prefix and rules differ.
- No second scan runs (one `createScanJobs` start).
- Shuffled pages give identical goldens.

## Milestone 4 completion gate

After Task 5.1, but not as a separate feature change:

- `npm run typecheck`, `npm run lint`, and `npm test` pass offline.
- `npm run build` succeeds. The built app (stub server with two rules files)
  switches the ArcGIS account between rules files. The picker, the chip, the
  overlay, Unassigned, and the CSV all change with no scan request, no
  console errors, and no non-local requests.
- The downloaded CSV opens with the marking lines and the coverage note.
- Any decision added during Milestone 4 is confirmed or amended in
  `docs/DECISIONS.md`.
