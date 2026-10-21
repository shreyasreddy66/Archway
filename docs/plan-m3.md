# Milestone 3 Plan — Sub-systems and dependencies

Date: 2026-10-21

## Goal and boundaries

Turn the Milestone 2 inventory into sub-system views:

- Load the rules file's `system` block so the tag keys come from
  configuration.
- Resolve `<prefix>.ConnectsTo` tags into declared edges, supporting type
  prefixes, ambiguity flags, and external stubs.
- Add a sub-system picker with value counts.
- Build the view itself:
  - follow dependencies freely inside a sub-system;
  - stop one hop into another sub-system;
  - include one hop of inbound callers;
  - add the routing path as muted context.
- Add the deferred edge-kind legend (decision C18).

Milestone 3 is done when the Maritime view of the ArcGIS Enterprise fixture
account shows, from tags alone:

- ALB → web;
- web → Portal, Server, and Notebook;
- Server → data store, RDS, and S3.

Out of scope:

- Milestone 4: tag compliance, the tag overlay, the Unassigned view, CSV
  export, multiple rules files per account, and hot reload of the rules file.
- Milestone 5: exports and classification markings.
- Milestone 6: layout pinning, the fixture recorder, and Playwright.
- Phase 2: edge suggestions from IAM policies and security groups.

Each numbered task below is one change, is scoped to less than one hour, and
must stop after its own definition of done.

Open questions and their answers are recorded in `docs/DECISIONS.md` as
D1–D10. They were reviewed on 2026-10-21: D7 was amended to flag untagged
dependencies, and the others were confirmed. C1–C18 from Milestone 2 were
confirmed the same day.

## Rules for every task

- Read `AGENTS.md` and `docs/SPEC.md` before starting the task.
- Do only the named task; do not begin the next task in the same change.
- Use strict TypeScript and no `any`.
- Do not contact AWS or read the developer's AWS configuration in tests.
- Run `npm run typecheck`, `npm run lint`, and `npm test` before finishing.
- Record any spec deviation or new product decision in `docs/DECISIONS.md` in
  the same change.
- In the task summary, give a one-line justification for every newly added npm
  package, and state which files and tests changed.
- No new AWS commands are expected in Milestone 3. If one turns out to be
  needed, stop and record a decision first.

### View-time evaluation (applies to every task)

- Declared edges, external stubs, and sub-system views are computed by pure
  functions in `shared` from the cached scan plus the rules file. They are
  never written into the scan cache (decision D2).
- Changing the rules file must therefore never require a rescan.
- Tag keys come only from `deriveTagKeys(rulesConfig)`. The string "EGIS"
  appears only in example config and fixtures. Add a test that greps `shared`,
  `backend/src`, and `frontend/src` (tests excluded) for it.
- Every function is deterministic. The same graph and rules give the same
  output, regardless of node, edge, tag, or page order. Each task ships an
  order-shuffling test.

### Lessons carried from Milestones 1 and 2 (hard rules)

- **Golden files are compared byte for byte.**
  - `.gitattributes` pins `fixtures/**` to LF.
  - Goldens are regenerated only with `WRITE_GOLDEN=1` for an intended change
    that is called out in the summary.
- **Fixture scans must pass `scanSchema`.** For example, `scanId` is a UUID.
  Validate every hand-built scan in tests with `scanSchema.parse`.
- **End-to-end scans mock every registered client.** They also guard
  `collectorRegistry` so that a new collector without a mock fails before
  anything can reach the network.
- **Do not reuse React Flow's built-in node type names** (such as `group`).
  Custom types keep their own names (`resourceGroup`).
- **Keep the canvas mounted across re-layouts.**
  - Switching views must not remount it, or the initial `fitView` overrides
    centering and selection.
  - Each frontend task tests that switching views keeps the same canvas
    element.
- **Run the full `npm run build` before browser checks.** A stale
  `shared/dist` breaks the Vite bundle.
- **Browser checks use the local stub server with a fixture scan.** There is
  no AWS involved.
  - Calcite inputs are filled with `setFocus()` plus typing, not by setting
    `value`.
  - Each check reports console errors and non-local requests (both must be
    none).
- **Coverage text names the endpoint service** (`es`), not the client name.
  Tests should assert on the shared coverage helpers, not on literals.
- **Concurrency and ordering tests synchronize with explicit barriers**, never
  with timers.

## Build plan

### 1. Rules configuration

#### [x] Task 1.1 — Load the rules file in the backend (50 min)

Read the active rules file and serve it at `GET /api/rules`, validated with
`rulesConfigSchema`. Milestone 3 uses one file:

- `~/.aws-diagrammer/tag-rules.yaml` when it exists;
- otherwise the bundled `config/tag-rules.example.yaml`, which is flagged as
  the example (decision D1).

An invalid file returns a sanitized error naming the file and the first
failing path. The server does not crash, and the frontend falls back to no
sub-system features.

Files to create:

- `backend/src/rules/rulesFile.ts`
- `backend/src/rules/rulesFile.test.ts`
- `backend/src/server/routes/rules.ts`
- `backend/src/server/routes/rules.test.ts`
- `config/tag-rules.example.yaml` (copied from
  `fixtures/config/tag-rules.egis.yaml`)

Files to update:

- `backend/src/server/app.ts`
- `shared/src/schema/rulesConfig.ts` (export a response schema)

Tests to add:

- The user file wins over the example.
- A missing user file falls back to the example, flagged as such.
- Invalid YAML and schema failures become sanitized errors, with no file
  contents echoed.
- The route requires the session token and the Host/Origin checks.
- The no-"EGIS" grep test.

#### [x] Task 1.2 — Rules in the frontend (40 min)

Fetch `/api/rules` once per session into a `useRules` hook that exposes
`tagKeys` (from `deriveTagKeys`), the delimiter, and a load state.

- When the example file is in use, show a Calcite notice saying so.
- When the file is invalid, show a Calcite notice that names the file, and
  hide the sub-system features.

Files to create:

- `frontend/src/features/rules/useRules.ts` (+ test)
- `frontend/src/features/rules/RulesNotice.tsx` (+ test)

Files to update:

- `frontend/src/api/client.ts`
- `frontend/src/App.tsx`
- `frontend/src/calciteComponents.ts`

Tests to add: loading, example, invalid, and fetch-error states; the notice is
announced politely; tag keys are derived from the response.

### 2. Declared dependencies (`ConnectsTo`)

#### [x] Task 2.1 — Parse ConnectsTo references (45 min)

Add a pure `parseConnectsTo(tags, tagKeys, delimiter)` that:

- reads every key matching `<prefix>.ConnectsTo` or `<prefix>.ConnectsTo.<n>`
  (via `isConnectsToTagKey`), in numeric key order;
- splits each value on the delimiter, trims, and drops empty parts;
- de-duplicates while keeping first-seen order.

A part equal to a known type prefix (`ec2`, `rds`, `s3`, `efs`, `elb`) binds
to the next part as that reference's type. This is how `rds:egis-pg-rds`
survives a `:` delimiter (decision D3).

Files to create:

- `shared/src/dependencies/parseConnectsTo.ts` (+ test)

Tests to add:

- Numbered keys merge in numeric order (`.10` sorts after `.2`).
- Type prefixes bind to the following part.
- A trailing lone prefix is reported as malformed.
- Empty parts are dropped.
- Other prefixes' keys are ignored.
- The 256-character tag cap is not enforced by the parser.

#### [x] Task 2.2 — Resolve references into declared edges (55 min)

Add a pure `resolveConnectsTo(graph, tagKeys, delimiter)`. It builds an
index:

- exact node ID or ARN;
- resource ID (the ARN's last segment, such as `i-…`, `fs-…`, or a DB
  identifier);
- Name tag;
- RDS identifier;
- bucket name;
- load balancer or target group name.

Bare references resolve in that order. A typed reference searches only that
type's nodes. The result:

- `connects-to` edges with origin `declared`, running from the tagged
  (calling) resource to each target;
- findings: `ambiguous` (the reference matches more than one type) and
  `unresolved`;
- a Name shared by several nodes of one type (ASG members) yields an edge to
  each.

Nodes with `tagReadState: "unknown"` produce no references.

Files to create:

- `shared/src/dependencies/resolveConnectsTo.ts` (+ test)

Tests to add:

- Each resolution tier, and that typed references never cross types.
- Ambiguous references are flagged and draw no edge (decision D4).
- ASG fan-out.
- Self-references are ignored.
- No duplicate edges.
- Deterministic under shuffled nodes and tags.

#### [x] Task 2.3 — External stubs for unresolved references (40 min)

Unresolved references become stub nodes:

- ID `external:declared:<normalized reference>`;
- type `external:declared`;
- placed in a top-level `container:external` ("Outside this account"), not in
  any Region (decision D5).

They are drawn with a dashed outline and connected by `connects-to` edges.
Add `withDeclaredDependencies(graph, rules)`, which returns the augmented graph
plus findings. It is the one entry point the frontend and the future
exporters use.

Files to create:

- `shared/src/dependencies/withDeclaredDependencies.ts` (+ test)

Files to update:

- `shared/src/schema/node.ts` (container and stub types)
- `shared/src/index.ts`
- `frontend/src/diagram/layout.ts` (the external container sits outside the
  Region containers)

Tests to add:

- One stub per distinct unresolved reference, shared by every caller.
- The graph still passes `graphSchema`.
- Layout is deterministic, and the external container does not overlap any
  Region.

#### [x] Task 2.4 — Declared edges on the canvas and in the side panel (55 min)

The canvas renders `withDeclaredDependencies(scan.graph, rules)`. Declared
edges are dashed, with arrowheads in the direction of traffic. The side panel
gains a "Connects to" section:

- each reference, with its status (resolved target as a link that centers the
  node, ambiguous, or external);
- a "Declared references to review" list of every external stub in the view,
  because typos look the same as real external systems.

Files to update:

- `frontend/src/diagram/ArchitectureCanvas.tsx`
- `frontend/src/diagram/flowModel.ts`
- `frontend/src/diagram/awsIcons.ts` (an iconless container type, and a
  generic external icon)
- `frontend/src/features/details/SidePanel.tsx`

Tests to add:

- Declared edges are styled distinctly from discovered ones.
- Reference statuses render, and are keyboard reachable.
- Clicking a resolved reference centers its node.
- External references are listed.
- The canvas element is kept across re-layout.

Built-app check: load the ArcGIS fixture graph and confirm the web → Portal
edge and a stub appear, with no console errors.

### 3. Sub-system views

#### [x] Task 3.1 — Sub-system index and picker (50 min)

Add a pure `subsystemIndex(graph, tagKeys)` that returns each distinct value
of the sub-system tag with its resource count, sorted by value.

- Containers and context types are not counted.
- Nodes whose tags are unknown are counted separately, as "tags unreadable".

The picker is a Calcite combobox above the canvas with "All resources" first,
then `Value (count)` entries. The Unassigned entry is Milestone 4
(decision D6).

Files to create:

- `shared/src/subsystems/subsystemIndex.ts` (+ test)
- `frontend/src/features/subsystems/SubsystemPicker.tsx` (+ test)

Files to update:

- `frontend/src/App.tsx`
- `frontend/src/calciteComponents.ts`

Tests to add:

- Counts and order.
- Containers are excluded.
- The unknown-tag count.
- The picker is labelled and keyboard operable.
- Selection is reported to the parent.

#### [x] Task 3.2 — Members, dependencies, and the stop rule (55 min)

Add a pure `subsystemView(graph, tagKeys, value)` that returns node roles:
`member`, `shared`, or `context`, plus a flag on members that lack the
sub-system tag.

- Start from the nodes tagged with the value.
- Follow dependency edges (`lb-target` and `connects-to`, outbound) freely.
  An untagged node reached this way joins as a member, and traversal
  continues through it. It carries the flag `needs-subsystem-tag`, or
  `tags-unreadable` when its tags are unknown (decision D7).
- A node tagged with another value becomes `shared`, labelled with its own
  sub-system, and traversal stops there.
- External stubs reached become `shared`.

Files to create:

- `shared/src/subsystems/subsystemView.ts` (+ test)

Tests to add:

- Free traversal inside.
- Stop at the first node of another sub-system.
- Untagged pass-through, with the `needs-subsystem-tag` flag on the
  untagged node.
- Unknown-tag nodes pass through with `tags-unreadable`.
- Cycles terminate.
- Deterministic under shuffling.

#### [x] Task 3.3 — Inbound callers (40 min)

Extend `subsystemView`: add one hop of inbound callers, styled `shared`.
These are the sources of dependency edges into members that are not already
included.

A target group and its load balancers count as one caller, so an inbound hop
through a target group continues to the load balancers in front of it
(decision D8). This matches the spec's ALB example.

Files to update:

- `shared/src/subsystems/subsystemView.ts` (+ test)

Tests to add:

- An ALB in front of a member web host appears as `shared`.
- Callers of callers do not.
- A caller that is already a member keeps its `member` role.

#### [x] Task 3.4 — Muted routing context (50 min)

Extend `subsystemView` to add `context` nodes:

- the containers (Region, regional band, VPC, AZ, subnet) of every member and
  shared node;
- the routing path of those subnets: associated route tables, and the NAT,
  internet gateway, transit gateway, peering, and endpoint targets of their
  routes;
- gateway endpoints of the included route tables.

These are added even when untagged. Everything else is hidden. Edges are kept
only when both ends are visible, and group nodes keep only visible members.

Files to update:

- `shared/src/subsystems/subsystemView.ts` (+ test)

Tests to add:

- The context set for a member in a private subnet: route table, NAT, and
  S3 gateway endpoint.
- Unrelated subnets and VPCs are hidden.
- Security groups are never added.
- Every visible node's parent is visible.

#### [x] Task 3.5 — Render the view (55 min)

Selecting a sub-system lays out and draws only the visible nodes, using the
existing deterministic layout:

- `shared` nodes are full color with a dashed border and their sub-system
  label;
- `context` nodes are muted (Calcite tokens, not hard-coded colors);
- flagged members show a "Needs a sub-system tag" (or "Tags unreadable")
  badge, and the side panel repeats it.

Search, the minimap, and the side panel work within the view. Search finds
hidden resources and offers to switch to "All resources".

Files to update:

- `frontend/src/diagram/ArchitectureCanvas.tsx`
- `frontend/src/diagram/flowModel.ts`
- `frontend/src/diagram/nodes/ResourceNode.tsx`
- `frontend/src/diagram/nodes/ContainerNode.tsx`
- `frontend/src/features/search/SearchBox.tsx`
- `frontend/src/styles.css`

Tests to add:

- Role styles and their accessible names (for example "shared, sub-system
  Imagery").
- The flag badge is visible and included in the accessible name.
- Hidden nodes are absent.
- Switching views keeps the canvas element.
- Layout is identical across two renders of the same view.

Built-app check: switch between "All resources" and Maritime, with no console
errors.

#### [x] Task 3.6 — Edge-kind legend (40 min)

A Calcite legend panel with one switch per edge kind present in the current
view (decision C18). Hiding a kind removes its edges, but not its nodes.
Toggles persist per session only.

Files to create:

- `frontend/src/features/legend/EdgeLegend.tsx` (+ test)

Files to update:

- `frontend/src/diagram/ArchitectureCanvas.tsx`
- `frontend/src/App.tsx`
- `frontend/src/calciteComponents.ts`

Tests to add:

- Only present kinds are listed.
- Toggling hides and shows edges.
- Switches are labelled and keyboard operable.

### 4. End-to-end golden

#### [x] Task 4.1 — Maritime view golden on the ArcGIS fixture account (55 min)

Extend `fixtures/aws/accounts/arcgis-enterprise/`:

- Correct the Server host's ConnectsTo to the spec form
  `egis-datastore-01:rds:egis-pg-rds:egis-server-objectstore`. Task 2.1 makes
  the `rds:` prefix parse correctly.
- Tag the RDS instance with a second sub-system (`Shared`).
- Add an `Imagery` host that connects to the Portal.
- Remove the target group's sub-system tag, so that it is an untagged
  dependency (decision D7).
- Add one ConnectsTo reference to a name that does not exist (an external
  stub).

Then regenerate the Milestone 2 graph golden. This is an intended change
(tags only) and must be called out. Add
`fixtures/golden/arcgis-enterprise-maritime-view.json`: the visible node IDs
with roles, and the visible edges, from
`subsystemView(withDeclaredDependencies(graph, rules), …)`.

Files to create:

- `shared/src/subsystems/arcgisMaritime.test.ts`, or the backend scan test if
  the shared test cannot read the scan
- `fixtures/golden/arcgis-enterprise-maritime-view.json`

Files to update:

- the fixture files listed above, and the README
- `fixtures/golden/arcgis-enterprise-graph.json`

Tests to add:

- The view golden matches byte for byte.
- Edges run ALB → target group → web, web → Portal, Server, and Notebook, and
  Server → data store, RDS, and S3.
- RDS is `shared` and labelled `Shared`.
- The Portal is not shared. (Corrected during the run: the plan first said
  the Imagery host is hidden, but spec rule 4 includes direct inbound
  callers, so it appears as shared and is labelled Imagery.)
- The external stub is listed.
- The routing context includes the NAT and the S3 endpoint.
- The untagged target group is a member flagged `needs-subsystem-tag`.
- Shuffled input gives an identical golden.

## Milestone 3 completion gate

After Task 4.1, but not as a separate feature change:

- `npm run typecheck`, `npm run lint`, and `npm test` pass offline.
- `npm run build` succeeds. The built app (stub server, fixture scan) shows
  the Maritime view with no console errors and no non-local requests.
- Editing the rules file's `tagPrefix` and reloading the page re-evaluates
  views from the cached scan, with no rescan.
- "EGIS" appears only in example config and fixtures.
- Any decision added during Milestone 3 is confirmed or amended in
  `docs/DECISIONS.md`.
