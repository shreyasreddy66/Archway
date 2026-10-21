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

### 1. Markings and geometry

#### [ ] Task 1.1 — Classification banners on the canvas (45 min)

When the active rules file enables markings, show a banner row above and
below the canvas with the marking text, colored with the configured color
and a contrast-checked text color (decision F4). The coverage banner stays
where it is. Banners are landmarks with accessible names ("Classification
marking, top" and "…, bottom").

Files to create:

- `frontend/src/features/markings/MarkingBanner.tsx` (+ test)
- `shared/src/export/markingColors.ts` (+ test): the text color for a
  background color, by WCAG contrast

Files to update:

- `frontend/src/App.tsx`
- `frontend/src/styles.css`

Tests to add:

- Shown and hidden with `markings.enabled`.
- Text and color come from the rules.
- Contrast is at least 4.5:1 for black or white text.
- Switching rules files updates the banners without remounting the canvas.

#### [ ] Task 1.2 — Absolute export geometry and edge routes (55 min)

Extend the layout output with ELK edge sections (start, bend points, end)
and add a pure `exportGeometry(view, layout)`:

- absolute node boxes (ELK coordinates are relative to the parent);
- z-order: parents before children;
- edge polylines in absolute coordinates;
- the diagram's bounding box.

Collapsed groups and hidden edge kinds export as drawn (decision F1).

Files to update:

- `frontend/src/diagram/layout.ts` (+ test): keep edge sections; the
  existing layout golden must stay byte-identical
- `shared/src/export/geometry.ts` (+ test)

Tests to add:

- Absolute coordinates for nested containers.
- Z-order.
- Edge polylines.
- Determinism.
- The `minimal-network-layout.json` golden is unchanged.

### 2. SVG and PNG

#### [ ] Task 2.1 — SVG exporter (55 min)

Add a pure `toSvg(view, geometry, roles, stamp, icons)`. It draws:

- AWS-style containers (stroke colors and dash styles as on the canvas);
- resource boxes with inlined icons (data URIs from the bundled SVGs,
  decision F2) and labels;
- orthogonal edges with labels and arrowheads, dashed for declared edges;
- shared and context styling.

Marking rows go at the top and bottom, and the coverage note just below the
top marking (decision F8). Text is XML-escaped.

Files to create:

- `shared/src/export/svg.ts` (+ test)
- `fixtures/golden/arcgis-enterprise-maritime.svg` (LF line ends)

Tests to add:

- Well-formed XML (parsed with the platform `DOMParser` in a frontend test,
  or a minimal checker).
- Exactly the stamp's text.
- Escaping of `<&"`.
- Icons are inlined, with no `http` URLs.
- The golden matches byte for byte.

#### [ ] Task 2.2 — PNG at 1x and 2x (45 min)

The frontend renders the SVG string to a canvas at 1x or 2x through an
`Image` loaded from a Blob URL, then calls `canvas.toBlob`. The rasterizer is
injected so tests run without a real canvas. Fonts are system fonts, and
nothing is fetched.

Files to create:

- `frontend/src/features/export/png.ts` (+ test)

Tests to add:

- Pixel dimensions at 1x and 2x from the geometry.
- The SVG passed in is the `toSvg` output (so it is stamped).
- Blob URLs are revoked.
- No network.

Built-app check: export a PNG of the Maritime view and confirm the marking
rows are visible.

### 3. draw.io

#### [ ] Task 3.1 — AWS shape mapping for draw.io (45 min)

A table maps every `supportedNodeTypes` entry to a draw.io built-in AWS 4
style (`mxgraph.aws4.*` resource icons and group shapes for Region, VPC, AZ,
and subnets), with a generic fallback for external stubs (decision F3).

Files to create:

- `shared/src/export/drawioShapes.ts` (+ test)

Tests to add:

- Every supported node type maps.
- Containers map to group shapes.
- Styles contain no URLs.

#### [ ] Task 3.2 — draw.io XML exporter (55 min)

Add a pure `toDrawio(view, geometry, roles, stamp)`, producing uncompressed
`mxfile` / `diagram` / `mxGraphModel` XML:

- containers are parent cells, so they move as groups in draw.io;
- vertices use the Task 3.1 styles;
- edges use orthogonal style with ELK waypoints and labels, dashed for
  declared edges;
- marking and coverage-note text cells sit outside the diagram bounds,
  locked from editing;
- cell IDs are stable and derived from node IDs (decision F9).

Files to create:

- `shared/src/export/drawio.ts` (+ test)
- `fixtures/golden/arcgis-enterprise-maritime.drawio` (LF line ends)

Tests to add:

- Well-formed XML.
- Every view node has exactly one cell, with the right parent.
- Every edge has a source and a target cell.
- Exactly the stamp's text.
- Escaping.
- The golden matches byte for byte.
- Determinism under shuffled input.

#### [ ] Task 3.3 — Export menu (45 min)

An "Export" control groups CSV (moved here from Milestone 4's button), SVG,
PNG 1x, PNG 2x, and draw.io. File names follow decision F7. Every path calls
the shared exporters with `exportStamp(activeRules, scan.warnings)`.

Files to create:

- `frontend/src/features/export/ExportMenu.tsx` (+ test)

Files to update:

- `frontend/src/App.tsx`
- `frontend/src/calciteComponents.ts` (any new Calcite component is
  registered and mocked in the same task)

Tests to add:

- Each format downloads with the right name and MIME type.
- The stamp is passed to every exporter.
- The canvas element is kept.

### 4. PowerPoint

#### [ ] Task 4.1 — PPTX with pptxgenjs (55 min)

Add `pptxgenjs` (new dependency: the spec names it, it is MIT licensed, it
needs no network at runtime, and it bundles JSZip). Generate:

- one 16:9 slide with the current view as an image (SVG, with PNG fallback,
  decision F6), the marking as banner shapes top and bottom, and the
  coverage note;
- optionally, one slide per sub-system (each rendered with
  `subsystemView`).

Speaker notes list the scan time, account, and rules file.

Files to create:

- `frontend/src/features/export/pptx.ts` (+ test)

Tests to add:

- The generated PPTX (a zip) is unpacked with JSZip, already present through
  pptxgenjs, and the slide XML is checked for the marking, the coverage
  note, the slide count with and without per-sub-system slides, and no
  external relationships (`TargetMode="External"`).

### 5. End-to-end

#### [ ] Task 5.1 — Export goldens for the ArcGIS Maritime view (50 min)

The backend end-to-end test builds the Maritime view from the mocked scan,
lays it out with the real ELK in Node (as `layout.test.ts` does), and checks
SVG, draw.io, and CSV goldens with markings and the coverage note.

Tests to add:

- All three goldens match byte for byte.
- The draw.io cells' parents mirror the view's containers.
- The same exports under the Acme rules carry "CONTROLLED".

## Milestone 5 completion gate

After Task 5.1, but not as a separate feature change:

- `npm run typecheck`, `npm run lint`, and `npm test` pass offline.
- `npm run build` succeeds. In the built app (stub server, ArcGIS fixture),
  every export format downloads with markings and the coverage note, with no
  console errors and no non-local requests.
- The Maritime `.drawio` file is opened offline in draw.io desktop and stays
  editable. This is a manual check for the owner, because the agent cannot
  run draw.io; the run summary must list it.
- Any decision added during Milestone 5 is confirmed or amended in
  `docs/DECISIONS.md`.
