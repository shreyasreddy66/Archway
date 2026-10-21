# Milestone 3 Progress

NEXT: Review D3a, D4a, D11, and E1–E10, then Milestone 4 Task 1.1 (docs/plan-m4.md)

## Run summary

Milestone 3 is complete: all 12 tasks and the completion gate are done, and
`docs/plan-m4.md` is written. Branch `m3-subsystems` (from `m2-inventory`),
not pushed.

- **Completed:** 1.1, 1.2, 2.1, 2.2, 2.3, 2.4, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6,
  4.1.
- **Blocked:** none, so there are no `blocked/*` branches.
- **Completion gate (2026-10-21):**
  - typecheck, lint, and test pass (562 backend, 128 frontend, 89 shared =
    779), and `npm run build` succeeds;
  - the built app (stub server, ArcGIS fixture, a user rules file) showed
    the Maritime view: 11 members, 3 shared (RDS "Shared", the Imagery
    caller, the license-server stub), the target group flagged "Needs a
    sub-system tag", and 12 declared edges;
  - no console errors and no non-local requests;
  - changing the user file's `tagPrefix` to `Acme` and reloading
    re-evaluated the cached scan (no sub-systems, no declared edges) with no
    scan request;
  - "EGIS" appears only in example config, fixtures, and tests, enforced by
    `noHardcodedPrefix.test.ts`.
- **Provisional decisions to review** (DECISIONS.md, "PROVISIONAL –
  review"):
  - **D3a:** colon-split ARNs are rejoined by per-service field counts.
  - **D4a:** an extra resource-ID tier and display-name tier; ambiguity
    across all tiers; group nodes, containers, and stubs are never targets.
  - **D11:** route tables in a view are all tables of visible VPCs, because
    the graph has no subnet-to-route-table link.
  - **E1–E10:** Milestone 4 planning questions.
- **Golden files:**
  - **Changed** `fixtures/golden/arcgis-enterprise-graph.json` (Task 4.1,
    intended fixture change):
    - RDS is now tagged `Shared`;
    - new host `egis-imagery-01` (Imagery) calls the Portal;
    - the target group has no sub-system tag;
    - Notebook references `egis-license-server`.
  - **New** `fixtures/golden/arcgis-enterprise-maritime-view.json`.
  - `minimal-network-graph.json` and `minimal-network-layout.json` are
    unchanged.
- **Remaining:** none in Milestone 3. Milestone 4 is planned in
  `docs/plan-m4.md`. Nothing is merged into `master`: M2 lives on
  `m2-inventory` and M3 on top of it on `m3-subsystems`.
- **Review first:**
  1. The plan correction in Task 4.1: the plan said the Imagery host is
     hidden, but spec rule 4 (direct inbound callers) shows it as shared.
     I followed the spec.
  2. D11 and whether to record subnet-to-route-table associations in the
     EC2 collector. That would narrow context to the associated tables, but
     changes every network golden.
  3. D4a's ambiguity rule: a bare name that matches an EC2 Name tag and an
     RDS identifier draws nothing. Confirm this is the behavior you chose
     in D4.
  4. The canvas change in Task 3.5: a new graph no longer shows the loader;
     the old layout stays until the new one lands, then fits. This applies
     to rescans as well as view switches.
  5. Task 3.5's UI choices: Calcite `select` and `checkbox` instead of
     combobox and switch; muted context by opacity; the shared label and
     badge text.
  6. The ArcGIS fixture is produced by a generator script kept outside the
     repo. Consider committing a generator (Python is not in the stack, so
     perhaps a Node script) before Milestone 4 changes the fixture again.
  7. Release note for Milestone 6: the release bundle must include
     `config/` (the example rules).

## Task log

### Task 1.1 — Load the rules file in the backend

- Summary: `GET /api/rules` serves the active rules file (decision D1). It
  reads `~/.aws-diagrammer/tag-rules.yaml`, or the bundled
  `config/tag-rules.example.yaml` (flagged `source: "example"`) when the user
  file is missing. The file is re-read on every request, so edits apply on
  page reload. Invalid YAML reports only the line; schema failures report the
  first failing path and Zod's message, never the file's values. Other read
  errors become a sanitized 500. Added a shared `rulesResponseSchema`.
- Files: `backend/src/rules/rulesFile.ts` (+ test),
  `backend/src/rules/noHardcodedPrefix.test.ts`,
  `backend/src/server/routes/rules.ts` (+ test),
  `backend/src/server/app.ts`, `backend/src/server/start.ts`,
  `shared/src/schema/rulesConfig.ts`, `shared/src/index.ts`,
  `config/tag-rules.example.yaml`.
- Tests: the user file wins; fallback to the example; invalid YAML and schema
  errors are sanitized; root-level failures; non-ENOENT errors propagate; the
  route needs the session and the right Origin; a sanitized 500; and a grep
  that fails if "EGIS" appears in any non-test source file. 704 tests pass.
- New dependencies: none.
- Golden files: none.
- Note for Milestone 6: the release bundle must include `config/`.

### Task 1.2 — Rules in the frontend

- Summary: The API client gained `getRules()`, validated with
  `rulesResponseSchema`. The `useRules` hook loads the rules once per session
  and exposes `tagKeys` (from `deriveTagKeys`), the delimiter, the source, and
  the load state; `readyRules` gives the usable rules or nothing.
  `RulesNotice` shows:
  - a closable info notice when the example file is in use;
  - a warning that sub-system views are unavailable when the file is invalid
    (naming the file and reason) or cannot be fetched.

  Both notices are announced politely. The app renders the notice above the
  account form.
- Files: `frontend/src/api/client.ts` (+ test),
  `frontend/src/features/rules/useRules.ts` (+ test),
  `frontend/src/features/rules/RulesNotice.tsx` (+ test),
  `frontend/src/test/rulesFixture.ts`, `frontend/src/App.tsx`,
  `frontend/src/App.test.tsx`.
- Tests: tag keys come from a non-default prefix ("Fixture"); example,
  invalid, and error states; fixed error messages; the polite live region;
  hidden when loading or using the user's own file; the client rejects
  malformed rules. 714 tests pass.
- Built-app check: deferred to Task 2.4, the first task with visible canvas
  output, to cover both tasks in one build.
- New dependencies: none.
- Golden files: none.

### Task 2.1 — Parse ConnectsTo references

- Summary: Added the pure `parseConnectsTo(tags, rulesConfig)`.
  - It reads `<prefix>.ConnectsTo` and `<prefix>.ConnectsTo.<n>` in numeric
    order (via `isConnectsToTagKey`), splits on the configured delimiter,
    trims, drops empty parts, and de-duplicates while keeping first-seen
    order.
  - Type prefixes (`ec2`, `rds`, `s3`, `efs`, `elb`) bind to the following
    part under a `:` delimiter (D3), or are read as `type:value` under other
    delimiters.
  - A lone trailing prefix is reported as malformed.
  - New provisional decision **D3a**: colon-split ARNs are rejoined by
    per-service field counts, keeping S3's empty fields.
- Files: `shared/src/dependencies/parseConnectsTo.ts` (+ test),
  `shared/src/test/rulesFixture.ts`, `shared/src/index.ts`,
  `docs/DECISIONS.md` (D3a).
- Tests: delimiter splitting; numeric key order (`.10` after `.3`); the spec's
  `rds:` example and `rds:rds`; a comma delimiter; malformed prefixes; S3,
  RDS, and EC2 ARNs in one value; a truncated ARN; de-duplication; other
  prefixes ignored; no length cap. 723 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 2.2 — Resolve references into declared edges

- Summary: Added the pure `resolveConnectsTo(graph, rulesConfig)`. It parses
  every known-tag resource's references and resolves them in tiers:
  1. exact ID, ARN, or resource ID;
  2. Name tag;
  3. RDS identifier;
  4. bucket name;
  5. display name.

  Typed references search only their service. It returns sorted
  `connects-to`/`declared` edges from caller to target, plus a per-reference
  resolution list (resolved, ambiguous, unresolved, or malformed, with
  targets and matched types) for the side panel. Ambiguous references draw
  nothing (D4). A Name shared by several nodes of one type fans out. New
  provisional decision **D4a** covers the extra tiers, the cross-tier
  ambiguity rule, the exclusion of group and container nodes, and
  self-references.
- Files: `shared/src/dependencies/resolveConnectsTo.ts` (+ test),
  `shared/src/test/graphFixture.ts`, `shared/src/index.ts`,
  `docs/DECISIONS.md` (D4a).
- Tests: every tier; typed isolation; ambiguity across types; ASG fan-out
  (the group itself excluded); self-references, de-duplication, unresolved,
  and malformed references; unknown tags and containers; only the configured
  prefix is read; deterministic under shuffling. 731 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 2.3 — External stubs for unresolved references

- Summary: Added `withDeclaredDependencies(graph, rules)`, the single
  view-time entry point (D2). It adds:
  - the declared edges from `resolveConnectsTo`;
  - one `external:declared` stub per distinct unresolved reference, with ID
    `external:declared:<reference>` and shared by every caller;
  - a top-level `container:external` node with ID `outside-account`
    ("Outside this account"), added only when there are stubs (D5).

  It returns the resolutions for the side panel, and the input graph is left
  untouched. The constants live in the dependencies module, not
  `schema/node.ts`, because the node schema accepts any `prefix:name` type.
  The ELK root is partitioned only when the external container exists, so
  the Milestone 1 layout golden is unchanged and the container sits after
  every Region.
- Files: `shared/src/dependencies/withDeclaredDependencies.ts` (+ test),
  `shared/src/index.ts`, `frontend/src/diagram/layout.ts` (+ test).
- Tests:
  - shared stubs and caller edges;
  - the result passes `graphSchema` and the input is unmodified;
  - no container when everything resolves;
  - deterministic under shuffling;
  - layout puts the container in partition 1, with no overlap with the
    Region, identical shuffled layouts, and stubs inside the container;
  - root options are unchanged without stubs.

  741 tests pass.
- New dependencies: none.
- Golden files: none (`minimal-network-layout.json` still passes unchanged).

### Task 2.4 — Declared edges on the canvas and in the side panel

- Summary: The app renders `withDeclaredDependencies(scan.graph, rules)`,
  memoized on the scan and rules so the canvas stays mounted. Without usable
  rules it renders the scan graph unchanged.
- Canvas:
  - Declared edges get the class `diagram-edge--declared` (dashed, with
    arrowheads in the direction of traffic) and an accessible name starting
    "declared".
  - The "Outside this account" container is an iconless dashed container.
  - Stubs are "External reference" nodes with a dashed outline and the AWS
    General "Generic Application" icon.
  - The canvas takes a `centerRequest` prop to center and select a node
    without remounting.
- Side panel:
  - "Connects to" lists each reference with its status (resolved,
    ambiguous with matched types, not found, or malformed). Resolved
    targets are buttons that center the node.
  - Selecting a stub or the external container shows "Declared references
    to review": every unresolved reference with its callers.
- Files: `frontend/src/App.tsx`, `frontend/src/diagram/ArchitectureCanvas.tsx`
  (+ test), `frontend/src/diagram/flowModel.ts`, `frontend/src/diagram/awsIcons.ts`,
  `frontend/src/features/details/SidePanel.tsx` (+ test),
  `frontend/src/styles.css`, `frontend/scripts/copy-aws-icons.mjs`,
  `frontend/public/assets/aws/generic-application.svg` and `manifest.json`
  (33 icons).
- Tests:
  - declared and discovered edge classes and names;
  - stub and container nodes, labels, variant, and icon;
  - a center request selects and highlights the node with the same
    `.react-flow` element;
  - side panel statuses, links, the review list, and its absence without
    rules;
  - the icon test covers `external:declared` and the iconless container.

  743 tests pass.
- Built-app check (stub server, ArcGIS fixture scan, bundled example
  rules):
  - the example-rules notice shows;
  - 10 declared edges render, including `rds:egis-pg-rds` from the colon form
    (D3);
  - web-01's panel lists Portal, Server, and Notebook as resolved;
  - clicking "egis-server-01" centered, highlighted, and selected it;
  - no console errors.

  There are no stubs yet because the fixture has no unresolved names (Task
  4.1 adds one).
- New dependencies: none. Added one icon from the vendored 07312026 package.
- Golden files: none.

### Task 3.1 — Sub-system index and picker

- Summary: Added shared `subsystemIndex(graph, tagKeys)`. It returns distinct
  sub-system values with counts, trimmed and case-sensitive (D10) and sorted
  by value, plus a count of claimable resources with unreadable tags. Also
  added:
  - `subsystemOf`: a node's trimmed value, or nothing when the tag is blank
    or unknown;
  - `isContextNode`: containers, external stubs, and the routing
    infrastructure types in `contextNodeTypes`. These are never counted and
    will be reused by the view and by Unassigned in Milestone 4.

  `SubsystemPicker` shows "All resources" first, then `Value (count)`, plus a
  note when some tags are unreadable. The app shows it above the canvas when
  the rules are usable and stores the selection; rendering the view is Task
  3.5. The picker uses Calcite's labelled `calcite-select` (already
  registered and mocked) rather than a combobox: it gives the same keyboard
  behavior with no new component registration.
- Files: `shared/src/subsystems/subsystemIndex.ts` (+ test),
  `shared/src/index.ts`, `frontend/src/features/subsystems/SubsystemPicker.tsx`
  (+ test), `frontend/src/App.tsx`.
- Tests: counts, trimming, and case sensitivity; containers, stubs, and
  routing types are excluded; the unreadable count; only the configured key
  is read; blank and unknown values; deterministic under shuffling; picker
  order and labels, the note, keyboard focus, and change reporting. 751 tests
  pass.
- New dependencies: none.
- Golden files: none.

### Task 3.2 — Members, dependencies, and the stop rule

- Summary: Added shared `subsystemView(graph, tagKeys, value)`, which returns
  view entries `{ id, role, flag?, subsystem? }` sorted by ID.
  - Members start from claimable resources tagged with the value.
  - Traversal follows `lb-target` and `connects-to` edges outbound
    (`dependencyEdgeKinds`, D9).
  - Untagged resources join as members flagged `needs-subsystem-tag`, or
    `tags-unreadable` for unknown tags, and traversal continues through them
    (D7 as amended).
  - A resource of another sub-system becomes `shared` with its sub-system
    label, and traversal stops there.
  - External stubs become `shared`.
  - Routing and container nodes are not traversed (context is Task 3.4).

  Roles depend only on a node's own tags and reachability, so the result is
  independent of order.
- Files: `shared/src/subsystems/subsystemView.ts` (+ test),
  `shared/src/index.ts`.
- Tests: free traversal; untagged pass-through with flag; unknown-tag
  pass-through; stop with label; stubs shared; route edges not followed;
  cycles terminate; only tagged starts; deterministic under shuffling. 757
  tests pass.
- New dependencies: none.
- Golden files: none.

### Task 3.3 — Inbound callers

- Summary: `subsystemView` adds one hop of inbound callers. These are the
  sources of dependency edges into members that are not members themselves,
  drawn as `shared` with their own sub-system label when they are tagged.
  When a caller is a target group, every load balancer forwarding to it is
  added too (D8). Members keep their role, callers of callers are left out,
  and context nodes are never callers.
- Files: `shared/src/subsystems/subsystemView.ts` (+ test).
- Tests:
  - the target group plus the ALB and NLB in front of it are shared, with
    labels;
  - callers of callers are excluded;
  - a caller that is itself a member stays a member;
  - deterministic under shuffling.

  The Task 3.2 "Imagery" expectation now also contains the untagged caller
  `app`, shared, as this task intends. 760 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 3.4 — Muted routing context

- Summary: `subsystemView` now also returns the visible subgraph
  (`graph`: nodes sorted by ID, and edges whose ends are both visible). It
  adds `context` entries for:
  - the parent chain of every visible node;
  - the subnets a multi-AZ resource attaches to;
  - the routing path: route, endpoint, transit gateway, and peering targets
    of visible subnets and VPCs, repeated for the subnets those targets sit
    in (so NAT, then the NAT's public subnet, then the IGW);
  - the route tables of visible VPCs (new provisional decision **D11**: the
    graph has no subnet-to-route-table link).

  Group nodes take their strongest visible member's role. Security groups are
  never added, and everything else is hidden.
- Files: `shared/src/subsystems/subsystemView.ts` (+ test),
  `docs/DECISIONS.md` (D11).
- Tests:
  - context for a private-subnet member: Region, band, VPC, AZ, app subnet,
    NAT, the NAT's public subnet, IGW, S3 endpoint, and route table;
  - the attached data subnet for multi-AZ RDS;
  - the Auto Scaling group as member;
  - unrelated subnets, VPCs, route tables, other buckets, and a hidden
    group member stay hidden;
  - edges have visible ends, and parents are visible;
  - no security groups;
  - deterministic under shuffling.

  764 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 3.5 — Render the view

- Summary: Choosing a sub-system draws `subsystemView(...).graph` with the
  existing deterministic layout.
  - Nodes get `diagram-node--member`, `--shared`, or `--context` classes.
  - Shared resources get a dashed border and their sub-system label.
  - Context is muted (opacity; colors are Calcite tokens).
  - Flagged members show a "Needs a sub-system tag" or "Tags unreadable"
    badge.
  - Accessible names gain the role: ", shared, sub-system Imagery",
    ", needs a sub-system tag", or ", context".
  - Search runs over the whole account. Picking a hidden resource switches
    to "All resources" and centers it.
  - **Canvas fix:** a new graph no longer clears the geometry (which used to
    swap React Flow for a loader). The previous layout stays until the new
    one lands, then a `FitOnChange` helper fits the viewport. Switching
    views or rescanning keeps the same canvas element. Group expansion and
    the highlight still reset per graph, and center requests are applied
    after that reset.
- Files: `frontend/src/App.tsx`, `frontend/src/diagram/ArchitectureCanvas.tsx`
  (+ test), `frontend/src/diagram/flowModel.ts`,
  `frontend/src/diagram/nodes/ResourceNode.tsx`, `frontend/src/styles.css`.
- Tests:
  - role classes, flags, and accessible names (member, flagged, shared with
    label, context);
  - a hidden resource is absent;
  - the badge and label render;
  - All → Maritime → All keeps the same `.react-flow` element;
  - the same view lays out identically twice;
  - search reveals a hidden resource through `onRevealHidden`.

  768 tests pass.
- Built-app check (stub server, ArcGIS fixture, example rules):
  - the picker shows "All resources" and "Maritime (12)";
  - choosing Maritime gives 12 members and 16 context nodes, all 28 visible,
    because the ALB spans both public subnets;
  - the same React Flow element is kept;
  - no console errors.
- The plan listed `ContainerNode.tsx` and `SearchBox.tsx`; neither needed
  changes, because role classes sit on the React Flow node wrapper and the
  canvas handles hidden search results.
- New dependencies: none.
- Golden files: none.

### Task 3.6 — Edge-kind legend

- Summary: Added `EdgeLegend` in the canvas toolbar: one labelled Calcite
  checkbox per edge kind present in the drawn graph, in a fixed order with a
  swatch (dashed for ConnectsTo), inside a fieldset named "Edge kinds".
  Hiding a kind removes its edges but not its nodes. Layout still uses every
  edge, so no node moves. Toggles live in the canvas, which stays mounted, so
  they persist across views for the session only. Calcite checkboxes are
  used instead of switches because they are already registered and mocked
  and behave the same for keyboard users.
- Files: `frontend/src/features/legend/EdgeLegend.tsx` (+ test),
  `frontend/src/diagram/ArchitectureCanvas.tsx` (+ test),
  `frontend/src/styles.css`.
- Tests: only present kinds, in order; labels, checked state, focus, and
  toggle reporting; empty graph; on the canvas, declared edges hide and
  return while node positions stay unchanged. 772 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 4.1 — Maritime view golden on the ArcGIS fixture account

- Summary: Extended the ArcGIS fixture account. The generator was rerun, and
  the README was updated:
  - RDS is tagged `Shared`;
  - new host `egis-imagery-01` (Imagery) connects to the Portal;
  - the target group lost its sub-system tag;
  - Notebook references the non-existent `egis-license-server`.

  The Server's ConnectsTo already used the spec form
  `egis-datastore-01:rds:egis-pg-rds:egis-server-objectstore`. The end-to-end
  test now also builds the Maritime view with the bundled example rules,
  using the same fully mocked registry scan (no network).
- **Plan correction (spec wins):** the plan said the Imagery host would be
  hidden. Spec rule 4 includes direct callers one hop inbound, so it appears
  as `shared`, labelled Imagery. The plan text is annotated.
- Files: `backend/src/scan/arcgisEnterprise.test.ts`,
  `fixtures/aws/accounts/arcgis-enterprise/**` (instances, RDS, tagging,
  README), `fixtures/golden/arcgis-enterprise-graph.json` (changed),
  `fixtures/golden/arcgis-enterprise-maritime-view.json` (new),
  `docs/plan-m3.md`.
- Tests:
  - the view golden matches byte for byte;
  - edges run ALB → target group → both web hosts, each web → Notebook,
    Portal, Server, Server → data store, RDS (via `rds:` prefix), and object
    store, and Portal → content bucket;
  - RDS is `shared Shared`;
  - the target group is a member flagged `needs-subsystem-tag`;
  - Portal and ALB are members;
  - the Imagery host is shared, with only its Portal edge;
  - the license-server stub is shared and listed as unresolved, with no
    ambiguous references;
  - NAT, IGW, S3 endpoint, and VPC are context;
  - shuffled pages and arrays give an identical view.

  779 tests pass.
- Golden files:
  - **Changed** `arcgis-enterprise-graph.json`: an intended fixture change
    (tags only, plus the new Imagery host and its reachability peers).
  - **New** `arcgis-enterprise-maritime-view.json`: 11 members, 3 shared, 17
    context, 33 edges.

  Regenerate either only with
  `WRITE_GOLDEN=1 npm test -w backend -- arcgisEnterprise`.
- New dependencies: none.
