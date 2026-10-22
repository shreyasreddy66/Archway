# Milestone 6 Plan — Hardening and release

Date: 2026-10-21

## Goal and boundaries

Make the app dependable and shippable:

- dragged nodes pinned per account and view, kept across rescans;
- a fixture recorder that turns a real scan into scrubbed fixtures;
- a Playwright end-to-end suite against fixture scans;
- an offline release bundle.

Also close the Milestone 5 carry-overs:

- optional per-sub-system PowerPoint slides;
- the owner's draw.io check;
- whether exports should follow the canvas's group and legend toggles
  (decision F1a).

Milestone 6 is done when a machine with only Node runs `npm start` from the
release bundle with no internet access except AWS endpoints (spec,
"Milestones" 6).

Out of scope: the phase 2 items (edge suggestions from IAM policies and
security groups, editable PowerPoint shapes, a diff view between scans).

Each numbered task below is one change, is scoped to less than one hour, and
must stop after its own definition of done.

Open questions and their recommended answers are recorded in
`docs/DECISIONS.md` as G1–G10, marked "PROVISIONAL – review". Confirm or
amend them, and the Milestone 5 provisionals (F1–F12, F1a, F3a, F6a), before
Task 1.1.

## Rules for every task

- Read `AGENTS.md` and `docs/SPEC.md` ("Diagram rendering", "Architecture
  and stack" testing strategy, "IAM permissions and non-functional
  requirements") before starting the task.
- Do only the named task; do not begin the next task in the same change.
- Use strict TypeScript and no `any`.
- **Never run the recorder, or any code, against a real account (AGENTS.md
  hard rule 2).** Recorder tests use `aws-sdk-client-mock`. Only the owner
  records real fixtures, and only scrubbed output may be committed.
- Run `npm run typecheck`, `npm run lint`, and `npm test` before finishing.
  Once Task 3.1 lands, also `npm run test:e2e`.
- Record any spec deviation or new product decision in `docs/DECISIONS.md` in
  the same change.
- In the task summary, give a one-line justification for every newly added
  npm package. Planned additions are `@playwright/test` (dev dependency, its
  browser installed from the npm registry's postinstall into a local cache,
  decision G6) and nothing else.

### Lessons carried from Milestones 1–5 (hard rules)

- **Gate commits on the check output** (`check.sh > out; grep -q "ALL PASS"
  out`), never on a piped exit status.
- **Write source that contains `\r`, `\n`, or backticks with the
  file-writing or editing tool,** never through shell here-strings. Both
  Milestone 4 and Milestone 5 had to repair raw line breaks from shell
  escaping.
- **Normalize line ends before scripted edits:** some working-copy files
  carry CRLF from earlier text-mode writes.
- **A new exporter or saver must not match the exporter naming rule**
  (`to<Format>`, `<thing>Csv`) unless it is registered and decorated. The
  guards in `shared` and the frontend fail otherwise.
- **jsdom lacks `Blob.text()`, `Blob.arrayBuffer()`, `TextDecoder`, and
  canvas;** use `FileReader` and injected rasterizers in Jest. Real-browser
  behavior belongs in Playwright (Task 3.x) or the stub-server check.
- **Packages whose ESM build ships `.js` without `"type": "module"`** (React
  Flow, pptxgenjs) need a Jest `moduleNameMapper` to their CommonJS or `.mjs`
  build.
- **Golden files are byte-exact.** LF for text, `-text` for CRLF CSV.
  Regenerate only with `WRITE_GOLDEN=1` for an intended change.
- **The canvas never remounts.** Pinning must keep the same `.react-flow`
  element.

## Build plan

### 1. Layout pinning

#### [ ] Task 1.1 — Pin store per account and view (45 min)

Persist dragged node positions as `{ accountId → { viewKey → { nodeId →
{ x, y } } } }` in `~/.aws-diagrammer/pins.json`. It is validated with Zod,
written atomically, quarantined if malformed, and served with `GET` and
`PUT /api/pins?accountId=&view=` (decision G1). View keys are `all`, the
sub-system value, or `unassigned`.

Files to create:

- `backend/src/pins/pinStore.ts` (+ test)
- `backend/src/server/routes/pins.ts` (+ test)

#### [ ] Task 1.2 — Layout around pinned nodes (55 min)

`layoutNetworkGraph` and `layoutForExport` accept pins. Pinned nodes keep
their saved positions (as ELK fixed positions through the
`interactive` / `fixed` options, or a post-layout overlay; decision G2),
removed nodes drop their pins, and new nodes are laid out around the pinned
ones. Layout stays deterministic for the same graph and pins.

Tests to add:

- A pinned node keeps its position after a rescan adds and removes nodes.
- No pinned box overlaps a new box.
- Determinism.
- Without pins, the existing layout golden is unchanged.

#### [ ] Task 1.3 — Drag to pin on the canvas (50 min)

Enable node dragging for resources (containers stay unmovable, G3). On drag
stop, save the pin for the current account and view. Add "Reset layout" to
clear the view's pins. Exports use the pinned layout.

Tests to add:

- A drag saves a pin.
- Reset clears it.
- A reload restores the position.
- The canvas element is kept.
- Keyboard users can move a focused node with the arrow keys plus a
  modifier (accessibility, G3).

### 2. Fixture recorder

#### [ ] Task 2.1 — Recorder CLI over the collector registry (55 min)

Add `npm run record-fixtures -- --profile <name> --regions <list> --out
<dir>`. It runs every registered collector through middleware that captures
each response page as `{ pages: [...] }` per service, region, and
operation. It uses the same credential chain and read-only allowlist as the
app, and refuses any command not in `allowedCommands.ts`.

Tests to add (mocked SDK only):

- Captured layout and page order.
- A disallowed command is refused.
- Nothing is written outside `--out`.

#### [ ] Task 2.2 — Scrubber (55 min)

Deterministically rewrite account IDs, IPs (into RFC 5737 ranges), ARNs,
resource IDs (into `fixture` shapes), names, and tag values (keeping tag
keys and the rules prefix structure, decision G4). Drop any field outside a
per-operation allowlist. The output must pass `findFixtureViolations`
before it is written, or the recorder fails.

Tests to add:

- Stable mapping across files.
- Relationships are preserved (the same ID maps to the same synthetic ID
  everywhere).
- Secrets-shaped values are refused.
- Audit enforcement.

#### [ ] Task 2.3 — Recorded fixture to golden workflow (40 min)

Document and script turning a recorded and scrubbed account into an
end-to-end golden test, using the ArcGIS test as the pattern. Add a README
under `fixtures/aws/accounts/`. No real recording happens in this task.

### 3. Playwright

#### [ ] Task 3.1 — Playwright setup against the built app (50 min)

Add `@playwright/test` (dev dependency). Tests start the built backend with
the stub dependencies (a promoted, committed version of the scratch stub
server, with fixture scans and no AWS clients). Network access is blocked
except the app's own origin (G6). `npm run test:e2e` replaces the
placeholder script.

#### [ ] Task 3.2 — Scan from fixtures, pick a sub-system, export (55 min)

End-to-end flow:

1. Bootstrap.
2. Confirm the account (stubbed).
3. Load the cached ArcGIS fixture scan.
4. Pick Maritime.
5. Export every format.
6. Assert each download's name, MIME type, marking, and coverage note.
7. Check the PNG dimensions and the draw.io parse.
8. Assert no console errors and no non-local requests.

#### [ ] Task 3.3 — Visual snapshots of the canvas (45 min)

Playwright screenshots of "All resources" and Maritime at a fixed viewport,
with a tolerance threshold (G7). Snapshots are stored per platform.

### 4. Release bundle

#### [ ] Task 4.1 — Offline release bundle (55 min)

Add `npm run release`, which produces `release/aws-diagrammer-<version>/`:

- the built `shared`, `backend`, and `frontend`;
- production `node_modules` only;
- `config/` (the example rules);
- `start.mjs`;
- a README.

A test verifies that `npm start` inside the bundle works with the npm
registry unreachable and no build step (G8).

#### [ ] Task 4.2 — Offline smoke test of the bundle (45 min)

A script starts the bundled app in a sandbox where network access is
denied except loopback (env-level proxy refusal plus checks), opens the
bootstrap URL with Playwright, and asserts the app loads with all assets
local.

### 5. Milestone 5 carry-overs

#### [ ] Task 5.1 — Per-sub-system PowerPoint slides (45 min)

An export option, "PowerPoint (one slide per sub-system)", adds a slide per
sub-system value (each its own `subsystemView`, layout, and PNG) after the
current view's slide (F6). Every slide carries the markings and the
coverage note.

#### [ ] Task 5.2 — Exports follow canvas toggles, if F1a is overturned (40 min)

Only if the owner overturns F1a: lift group expansion and hidden edge kinds
out of the canvas into the app state, and pass them to `buildExport`.
Otherwise, mark this task not needed.

## Milestone 6 completion gate

- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run test:e2e`
  pass offline.
- The release bundle runs with `npm start` on a machine with only Node, with
  no internet access except AWS endpoints (the owner's manual check on one
  real machine, plus the Task 4.2 sandbox test).
- The owner has opened the Milestone 5 draw.io golden in draw.io (F3a) and
  recorded one scrubbed real account with the recorder.
