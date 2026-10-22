# Milestone 5 Plan — Exports and markings

Date: 2026-10-21

## Goal and boundaries

Export the current view (the whole account, a sub-system, or Unassigned) as
SVG, PNG, draw.io, and PowerPoint. Show the configured classification
markings on the canvas, and stamp every export with them and the coverage
note through the shared `exportStamp` built in Milestone 4.

Milestone 5 is done when a draw.io export of the ArcGIS Enterprise Maritime
view opens offline in draw.io and stays editable: AWS shapes, containers as
groups, and labelled edges.

Out of scope:

- Milestone 6: layout pinning, the fixture recorder, Playwright, and the
  offline release bundle.
- Phase 2: editable PowerPoint shapes, Visio (dropped), and edge
  suggestions.

Each numbered task below is one change, is scoped to less than one hour, and
must stop after its own definition of done.

Open questions and their recommended answers are recorded in
`docs/DECISIONS.md` as F1–F10, marked "PROVISIONAL – review". Confirm or
amend them, and the Milestone 4 run's provisionals E1a, E3a, and E5a, before
Task 1.1.

## Rules for every task

- Read `AGENTS.md` and `docs/SPEC.md` ("Diagram rendering", "Caching and
  exports") before starting the task.
- Do only the named task; do not begin the next task in the same change.
- Use strict TypeScript and no `any`.
- Do not contact AWS or read the developer's AWS configuration in tests.
- Run `npm run typecheck`, `npm run lint`, and `npm test` before finishing.
- Record any spec deviation or new product decision in `docs/DECISIONS.md` in
  the same change.
- In the task summary, give a one-line justification for every newly added
  npm package, and state which files and tests changed. The only planned new
  dependency is `pptxgenjs` (Task 4.1). It must run offline once installed
  and must never fetch fonts or images.

### Export model (applies to every task)

- Every exporter is a pure function in `shared` that takes the drawn view,
  its ELK geometry, view roles, and `exportStamp(...)`, and returns a string
  or bytes. Only the download step is in the frontend.
- **AGENTS.md:** markings and the coverage note come only from
  `exportStamp`. Each export task adds a test that the exporter's output
  contains exactly the stamp's text, and nothing when the stamp is empty.
- Exports are deterministic: the same view, geometry, and stamp give
  byte-identical output. Goldens for SVG and draw.io follow the Milestone 4
  golden rules.
- No exporter reaches the network. Icons are inlined from the bundled
  `frontend/public/assets/aws/` files (decision F2), and fonts are system
  fonts named in CSS.

### Lessons carried from Milestones 1–4 (hard rules)

- **Gate commits on the check output**, never on a piped exit status
  (`check.sh > out; grep -q "ALL PASS" out`). Milestone 4 committed one lint
  error that way.
- **Shell heredocs mangle escapes.** Write any source containing `\r`, `\n`,
  or backticks with the file-writing or editing tool, never through a shell
  here-string. Milestone 4 had to repair template literals that had gained
  raw line breaks.
- **CSV and other CRLF goldens are marked `-text`** in `.gitattributes`.
  Every new golden type must state its line ends.
- **Install the React Flow test environment** in any test that renders the
  app past a loaded scan. Without it, React silently unmounts the tree after
  `ResizeObserver` throws.
- **Check each plan expectation against the spec before writing its test.**
  When the plan and spec disagree, the spec wins and the summary says so.
- **Fixtures come from committed generators.** Regenerate them, never
  hand-edit, and review every golden diff line by line.
- **The canvas never remounts.** Exporting must not change the view.
- **Run the full `npm run build` before browser checks.** Check with the
  stub server and fixture scans, and report console errors and non-local
  requests.

## Build plan

Aligned with the Milestone 5 run brief on 2026-10-21, before any task started:
- the decorate-export guard is Task 1.0;
- draw.io is split into containers, resources, edges, and markings;
- the export menu follows PowerPoint;
- every format gets a golden from one fixture scan (Task 6.1).

### 1. Decoration, markings, and geometry

#### [x] Task 1.0 — One decorate-export function, enforced (45 min)

`exportStamp(rules, warnings)` from Milestone 4 is the decorate-export
function. Make it the only way to produce an `ExportStamp`: a branded type
whose brand is private to `exportStamp.ts` (decision F10). Every exporter
takes the branded stamp, so skipping decoration fails to type-check. Add:

- an exporter registry (`shared/src/export/exporters.ts`) listing every
  exporter with a function that runs it on a fixed sample view;
- a test that runs each registered exporter with a sentinel stamp and fails
  unless the marking text (top and bottom, where the format has both) and
  the coverage note appear;
- a guard test that fails if any `export const` exporter in
  `shared/src/export/` or `frontend/src/features/export/` is missing from
  the registry.

The existing CSV exporters (inventory and Unassigned) are wired through it.

Files to create:

- `shared/src/export/exporters.ts` (+ test)

Files to update:

- `shared/src/export/exportStamp.ts` (+ test)
- the CSV callers

Tests to add:

- The brand cannot be constructed outside `exportStamp`
  (`@ts-expect-error` check).
- The sentinel test.
- The registry guard.
- An empty stamp adds nothing.

#### [x] Task 1.1 — Classification banners on the canvas (45 min)

When the active rules file enables markings, show a banner row above and
below the canvas with the marking text, colored with the configured color
and a contrast-checked text color (decision F4). Banners are landmarks with
accessible names ("Classification marking, top" and "…, bottom").

Files to create:

- `frontend/src/features/markings/MarkingBanner.tsx` (+ test)
- `shared/src/export/markingColors.ts` (+ test)

Files to update:

- `frontend/src/App.tsx`
- `frontend/src/styles.css`

Tests to add:

- Shown and hidden with `markings.enabled`.
- Text and color come from the rules.
- Contrast is at least 4.5:1.
- Switching rules files updates the banners without remounting the canvas.

#### [x] Task 1.2 — Absolute export geometry and edge routes (55 min)

Keep ELK edge sections in the layout result and add a pure
`exportGeometry(view, layout)`:

- absolute node boxes;
- z-order: parents before children;
- edge polylines in absolute coordinates;
- the diagram's bounding box.

The existing layout golden must stay byte-identical.

Files to update:

- `frontend/src/diagram/layout.ts` (+ test)

Files to create:

- `shared/src/export/geometry.ts` (+ test)

### 2. SVG and PNG

#### [x] Task 2.1 — SVG exporter with inlined icons (55 min)

Add a pure `toSvg(view, geometry, roles, stamp, icons)`:

- containers, resources with icons inlined as `data:image/svg+xml` URIs
  (decision F2), orthogonal labelled edges, and shared and context styling;
- marking rows at the top and bottom, and the coverage note just below the
  top marking (F8);
- XML-escaped text.

The frontend loads icons from the app's own `/assets/aws/` (same origin) at
export time. Tests read them from `frontend/public/assets/aws/`.

Files to create:

- `shared/src/export/svg.ts` (+ test)
- `frontend/src/features/export/icons.ts` (+ test)

Tests to add:

- Well-formed XML.
- Exactly the stamp's text.
- Escaping.
- Icons are inlined, with no `http(s)` or external `href`.
- Deterministic.

#### [x] Task 2.2 — PNG at 1x and 2x in the browser (45 min)

Render the SVG string to a canvas through an `Image` loaded from a Blob URL,
at 1x or 2x, then call `canvas.toBlob("image/png")`. No headless browser and
no native image library. The rasterizer is injected for tests.

Files to create:

- `frontend/src/features/export/png.ts` (+ test)

Tests to add:

- Pixel dimensions.
- The input is the stamped SVG.
- Blob URLs are revoked.
- No network.

### 3. draw.io

#### [x] Task 3.1 — AWS 4 shape mapping (45 min)

Map every `supportedNodeTypes` entry to a draw.io built-in `mxgraph.aws4.*`
style, including group shapes for Region, VPC, AZ, and subnets, with a
generic fallback (F3).

Files to create:

- `shared/src/export/drawioShapes.ts` (+ test)

Tests to add:

- Every supported type maps.
- Containers map to group styles.
- Styles contain no URLs or `image=`.

#### [x] Task 3.2 — draw.io containers (45 min)

Add the `toDrawio(...)` skeleton: an uncompressed `mxfile` / `diagram` /
`mxGraphModel` with root cells and nested container cells (Region > VPC >
AZ > subnet, plus the regional band and the external box). Children use
parent-relative geometry, and cell IDs are stable (F9).

Files to create:

- `shared/src/export/drawio.ts` (+ test)

Tests to add:

- Well-formed XML.
- Container nesting mirrors the view.
- Relative coordinates.
- Stable IDs.

#### [ ] Task 3.3 — draw.io resources and icons (45 min)

Add resource vertices inside their containers with the Task 3.1 AWS 4
styles and labels (name plus type). Group nodes become containers of their
members. Shared and context roles are styled (dashed, muted) as on the
canvas.

Tests to add:

- Every view node has exactly one cell, with the right parent and style.
- Roles are styled.

#### [ ] Task 3.4 — draw.io edges and labels (45 min)

Add edge cells with source and target, orthogonal style, ELK waypoints,
labels (ports and CIDRs), and dashed style for declared edges. Edge IDs are
stable.

Tests to add:

- Every view edge has one cell with existing source and target.
- Waypoints are present.
- Labels are escaped.
- Declared edges are dashed.

#### [ ] Task 3.5 — draw.io markings and coverage note (40 min)

(Adjusted during the run: the marking and coverage-note cells were built in
Task 3.2, because the Task 1.0 registry guard refuses an exporter that is not
registered and decorated, even between tasks. This task keeps locking and
styling checks, `DOMParser` parsing, the no-URL test, and the shuffle test.)

Add marking text cells above and below the diagram, filled with the marking
color and locked, and the coverage note below the top marking, all from the
stamp. Register the exporter (Task 1.0).

Tests to add:

- The sentinel stamp test passes for draw.io.
- The XML parses with `DOMParser`.
- The XML contains no `http://` or `https://` anywhere.
- Determinism under shuffled input.

### 4. PowerPoint

#### [ ] Task 4.1 — PPTX with pptxgenjs (55 min)

Add `pptxgenjs` (new dependency: the spec names it, it is MIT licensed, and
it works offline once installed). Generate one 16:9 slide per exported view.
The current view is the default, and optional per-sub-system slides each use
`subsystemView`. Each slide has:

- the diagram as an embedded PNG image (from Task 2.2's rasterizer; F6);
- the marking as a header and footer bar;
- the coverage note when present.

Speaker notes list the scan time, account, and rules file.

Files to create:

- `frontend/src/features/export/pptx.ts` (+ test)

Tests to add:

- The PPTX zip is unpacked with JSZip (bundled with pptxgenjs). Check the
  slide XML for the marking header and footer, the coverage note, the slide
  count, an embedded image, and no external relationship targets.

### 5. Export menu

#### [ ] Task 5.1 — Export menu (45 min)

A Calcite "Export" control lists every format (CSV, SVG, PNG 1x, PNG 2x,
draw.io, PowerPoint) for the current view and saves the file locally with F7
names. It replaces the Milestone 4 CSV button. Every path goes through the
registered exporters with `exportStamp(activeRules, scan.warnings)`.

Files to create:

- `frontend/src/features/export/ExportMenu.tsx` (+ test)

Files to update:

- `frontend/src/App.tsx`
- `frontend/src/calciteComponents.ts` and its mock (any new component)

Tests to add:

- Each format saves the right name and MIME type.
- The stamp is passed everywhere.
- The canvas element is kept.

### 6. Goldens

#### [ ] Task 6.1 — Goldens for every format from one fixture scan (55 min)

From the ArcGIS fixture graph (`fixtures/golden/arcgis-enterprise-graph.json`)
and the example rules, the frontend Jest suite builds the Maritime view,
lays it out with the real ELK, and checks goldens:

- `arcgis-enterprise-maritime.svg` (LF line ends);
- `arcgis-enterprise-maritime.drawio` (LF line ends);
- `arcgis-enterprise-maritime.csv` (CRLF, `-text`);
- `arcgis-enterprise-maritime.pptx-slide1.xml`: slide XML, because the zip
  itself embeds timestamps (decision F12).

PNG is checked by dimensions and a valid signature, because pixels depend on
the browser (F12).

Tests to add:

- Every golden matches byte for byte.
- The draw.io XML parses and has no `http(s)` URL.
- The registry sentinel test covers every format.
- Acme rules produce "CONTROLLED" in every format.

## Milestone 5 completion gate

After Task 6.1, but not as a separate feature change:

- `npm run typecheck`, `npm run lint`, and `npm test` pass offline.
- `npm run build` succeeds. In the built app (stub server, ArcGIS fixture),
  every export format downloads with markings and the coverage note, with no
  console errors and no non-local requests.
- The Maritime `.drawio` file is opened offline in draw.io desktop and stays
  editable. This is a manual check for the owner, because the agent cannot
  run draw.io; the run summary must list it.
- Any decision added during Milestone 5 is confirmed or amended in
  `docs/DECISIONS.md`.
