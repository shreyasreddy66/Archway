# Milestone 5 Progress

NEXT: Owner draw.io check (F3a); review F1a, F11, F12, F3a, F6a, and G1–G10; then Milestone 6 Task 1.1 (docs/plan-m6.md)

## Run summary

Milestone 5 is complete: all 13 tasks (1.0–6.1) and the completion gate are
done, except the owner's manual draw.io check, and `docs/plan-m6.md` is
written. Branch `m5-exports`, from `m4-tags` (Milestones 1–4), not pushed.

- **Completed:** 1.0, 1.1, 1.2, 2.1, 2.2, 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 5.1,
  6.1.
- **Blocked:** none, so there are no `blocked/*` branches.
- **Completion gate (2026-10-21):**
  - typecheck, lint, and test pass (595 backend, 186 frontend, 167 shared =
    948), and `npm run build` succeeds with pptxgenjs bundled.
  - Built app (stub server, ArcGIS fixture scan with OpenSearch denied,
    rules with markings), Maritime view:
    - the canvas shows both "UNCLASSIFIED" banners;
    - every format saved with F7 names;
    - CSV, SVG, and draw.io each carry the marking twice and the coverage
      note once;
    - PNG decoded at 2623×1109 (1x) and 5246×2219 (2x), and the 1x PNG was
      inspected visually;
    - the deck has the PowerPoint MIME type;
    - no console errors and no non-local requests.
  - The exported files' sizes match the Jest goldens exactly.
  - **Owner action still open:** open
    `fixtures/golden/arcgis-enterprise-maritime.drawio` offline in draw.io
    desktop, confirm it stays editable, and confirm the AWS 4 shape names
    render (F3a). The agent cannot run draw.io.
- **New dependencies:**
  - `pptxgenjs@4.0.1` (frontend, exact; the spec names it; MIT; offline once
    installed; its only network code, the path-image loader, is never used,
    F6a);
  - `jszip@3.10.2` (frontend dev dependency, exact; already present through
    pptxgenjs; used by tests to unpack decks).
- **Provisional decisions to review** (DECISIONS.md, "PROVISIONAL –
  review"):
  - Planned before the run: **F1–F10**.
  - Added during the run:
    - **F11:** exporters run in the browser; goldens run in frontend Jest.
    - **F12:** binary-format golden strategy.
    - **F3a:** AWS 4 shape names are unverified until opened in draw.io.
    - **F6a:** the pptxgenjs offline audit and test setup.
    - **F1a:** exports use collapsed groups and all edge kinds, not the
      canvas toggles.
  - Planned for Milestone 6: **G1–G10**.
  - **Note on F9:** draw.io cell IDs are the node IDs themselves (stable
    and unique), not hashes as F9 proposed.
- **Golden files:**
  - **New:**
    - `arcgis-enterprise-maritime.svg` (LF);
    - `arcgis-enterprise-maritime.drawio` (LF);
    - `arcgis-enterprise-maritime.csv` (CRLF, `-text`);
    - `arcgis-enterprise-maritime.pptx-slide1.xml` (LF).
  - No existing golden changed (`minimal-network-layout.json` was verified
    unchanged after the edge-route work).
- **Remaining:** none in the Milestone 5 plan. Carried to Milestone 6:
  - optional per-sub-system PowerPoint slides (G9);
  - exports following canvas toggles, only if F1a is overturned;
  - the owner's draw.io check.
- **Review first:**
  1. **F1a:** exports do not follow the canvas's group expansion or legend
     toggles. Decide whether that is acceptable.
  2. **F3a:** open the draw.io golden in draw.io. Any blank shape means a
     wrong `mxgraph.aws4.*` name in `shared/src/export/drawioShapes.ts`.
  3. The decorate-export enforcement:
     - `ExportStamp` is now branded, so only `exportStamp` can make one;
     - both registries (`shared/src/export/exporters.ts`,
       `frontend/src/features/export/exporters.ts`) have sentinel tests;
     - naming-rule guards fail on any unregistered exporter. The rule made
       me rename the save helper `downloadCsv` to `saveCsvFile`.
  4. Task 3.2 order change: the draw.io marking cells were built before
     Task 3.5, because the guard refuses an undecorated exporter even
     between tasks.
  5. The pptxgenjs dependency and its audit (F6a).
  6. Process: escape-handling mistakes recurred twice in tests and were
     fixed before committing. Plan-m6 makes "write escapes with the file
     tool" a hard rule.

## Task log

### Setup — plan alignment

- `docs/plan-m5.md` already existed. It was aligned with the run brief
  before any task started:
  - new Task 1.0 makes `exportStamp` the one decorate-export function, with
    a branded type, an exporter registry, and a test that fails if any
    exporter skips it;
  - draw.io is split into shapes, containers, resources and icons, edges and
    labels, and markings (3.1–3.5);
  - PowerPoint (4.1) comes before the export menu (5.1), as the brief
    orders;
  - new Task 6.1 adds goldens for every format from one fixture scan.
- New provisional decisions: **F11** (exporters run in the browser as pure
  `shared` functions plus frontend PNG and PowerPoint modules; goldens in
  frontend Jest) and **F12** (binary-format golden strategy).

### Task 1.0 — One decorate-export function, enforced

- Summary: `exportStamp` is the single decorate-export function. Its
  `ExportStamp` is now branded with a type-only `unique symbol` private to
  `exportStamp.ts`, so a hand-built object no longer type-checks (F10);
  `exportStamp` is the one place the brand is applied.
  - New registry `sharedExporters` (`shared/src/export/exporters.ts`) lists
    every exporter with a sample runner: `toCsv`, `inventoryCsv`,
    `unassignedCsv`.
  - The sentinel test runs each registered exporter with sentinel markings
    and a coverage gap. It fails unless the marking appears top and bottom
    and the coverage note appears, and checks that nothing appears when
    markings are off and the scan was complete.
  - A guard test scans `shared/src` for exporters (`to<Format>` or
    `<thing>Csv`) and fails if one is not registered.
  - Frontend exporters (PNG, PowerPoint) will get the same treatment when
    they are added.
- Files: `shared/src/export/exportStamp.ts`, `shared/src/export/exporters.ts`
  (+ test), `shared/src/index.ts`, `shared/src/export/csv.test.ts`,
  `shared/src/subsystems/unassignedRows.test.ts`,
  `frontend/src/features/unassigned/UnassignedList.test.tsx`. The three tests
  now build their stamps with `exportStamp` instead of literals; the
  expectations are unchanged.
- Tests: the sentinel test and the empty-stamp test for each of the 3
  exporters; the registry guard; a `@ts-expect-error` forgery check. 878
  tests pass.
- New dependencies: none.
- Golden files: none.

### Task 1.1 — Classification banners on the canvas

- Summary: `MarkingBanner` shows the active rules file's marking above and
  below the canvas when `markings.enabled`.
  - The background is the configured color; the text is black or white,
    chosen by WCAG contrast (F4) through shared `markingTextColor`, which
    always reaches at least 4.5:1.
  - The banners are regions named "Classification marking, top" and
    "Classification marking, bottom".
  - They follow rules-file switches without a rescan.
- Files: `shared/src/export/markingColors.ts` (+ test), `shared/src/index.ts`,
  `frontend/src/features/markings/MarkingBanner.tsx` (+ test),
  `frontend/src/App.tsx` (+ test), `frontend/src/styles.css`.
- Tests:
  - luminance and contrast;
  - text color for green, yellow, and purple markings;
  - a sweep across the color space showing at least 4.5:1;
  - banner text, colors, region names, and the hidden states;
  - in the app, no banner under rules with markings off, then both banners
    after switching to a file with markings on, with no scan request and
    the same canvas.

  884 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 1.2 — Absolute export geometry and edge routes

- Summary:
  - `layoutForExport(graph)` in `frontend/src/diagram/layout.ts` runs the
    same ELK graph with `elk.json.edgeCoords: ROOT` and returns the node
    boxes (identical to `layoutNetworkGraph`) plus each edge's route (start,
    bend points, end), rounded like the node geometry. It is keyed by the
    canvas edge ID.
  - Shared `exportGeometry(view, boxes, routes)` gives:
    - absolute boxes, with the parent-relative position kept for nesting
      formats;
    - depth and z-order (parents first, then by ID);
    - edge polylines;
    - the diagram's width and height.

    Nodes without a box, such as hidden group members, are left out, as on
    the canvas (F1).
  - `layoutNetworkGraph`, `toElkGraph`, and the layout golden are unchanged.
- Files: `shared/src/export/geometry.ts` (+ test), `shared/src/index.ts`,
  `frontend/src/diagram/layout.ts` (+ test).
- Tests:
  - absolute positions through three levels, plus relative positions;
  - z-order and dropping unplaced nodes;
  - routes attached by edge ID, and empty points without a route;
  - the bounding box;
  - deterministic under shuffling;
  - with the real ELK, the export layout matches the canvas layout, and a
    route starts on the source box and ends on the target box.

  890 tests pass.
- New dependencies: none.
- Golden files: none (`minimal-network-layout.json` still matches).

### Task 2.1 — SVG exporter with inlined icons

- Summary: Added shared `toSvg({ geometry, roles, stamp, icons, iconFor,
  typeLabel })`, which returns a standalone SVG document:
  - containers with the canvas's stroke colors and dash styles;
  - resources with inlined icons (each bundled icon once as a
    `data:image/svg+xml` image in `<defs>`, referenced with `<use>`, F2),
    names, type labels, the shared sub-system label, and flag text;
  - edges as polylines from the ELK routes, with arrowheads, labels, and
    dashes for declared edges;
  - context resources at 0.55 opacity;
  - the marking as top and bottom rows in the configured color with
    contrast-picked text (F4), and the coverage note below the top marking
    (F8);
  - XML-escaped text, a system font stack (F5), and deterministic output.

  The icon file and type-label functions are injected, so `shared` stays
  free of frontend code. The frontend `loadIcons` fetches the needed icons
  from the app's own `/assets/aws/` and skips responses that are not SVG.
  `toSvg` is registered and passes the decorate-export sentinel test.
- Files: `shared/src/export/svg.ts` (+ test),
  `shared/src/export/exporters.ts` (adds `sampleGeometry` and the `toSvg`
  entry), `shared/src/index.ts`,
  `frontend/src/features/export/icons.ts` (+ test),
  `frontend/src/features/export/svgExport.test.ts`.
- Tests:
  - stamp placement and order;
  - nothing added for an empty stamp;
  - escaping;
  - one inlined copy per icon;
  - no URLs other than the `w3.org` namespace, and no external `href`;
  - dashed declared edges with exact points, roles, and flags;
  - deterministic under shuffled input;
  - the icon loader requests only same-origin files and skips non-SVG;
  - the ArcGIS fixture laid out with the real ELK and the real bundled
    icons gives an SVG that parses with `DOMParser`, without errors.

  900 tests pass.
- New dependencies: none.
- Golden files: none yet (the SVG golden comes in Task 6.1).

### Task 2.2 — PNG at 1x and 2x in the browser

- Summary: Added `toPng(svg, scale, rasterize?)`, which reads the stamped
  SVG's size and renders it at 1x or 2x (pixel sizes rounded).
  `createRasterizer` is browser-only: it loads the SVG from a local Blob URL
  into an `Image`, draws it on a `<canvas>`, calls `toBlob("image/png")`,
  and always revokes the URL. Its dependencies (image, canvas, object URLs)
  are injected for tests. No headless browser, no native image library, and
  nothing fetched.
  - Added the frontend exporter registry `frontendExporters` with a sentinel
    test and a guard test (as in Task 1.0), so PNG must carry the marking
    and the coverage note from `exportStamp`, through `toSvg`.
  - Renamed the Milestone 4 save helper `downloadCsv` to `saveCsvFile`. It
    only saves already-stamped CSV text, so it is not an exporter, and the
    guard's naming rule flagged it.
- Files: `frontend/src/features/export/png.ts` (+ test),
  `frontend/src/features/export/exporters.ts` (+ test),
  `frontend/src/features/export/ExportCsvButton.tsx` (+ test, rename only).
- Tests:
  - SVG size parsing;
  - 1x and 2x canvas and draw sizes;
  - the blob URL is revoked on success and on failure;
  - the stamped SVG is passed through unchanged;
  - a load failure gives a fixed error;
  - the sentinel test, empty-stamp test, and guard for frontend exporters.

  906 tests pass.
- Built-app check: deferred to Task 5.1 and the completion gate, because the
  export menu is what triggers PNG in the app.
- New dependencies: none.
- Golden files: none (F12: PNG is checked by signature and dimensions).

### Task 3.1 — AWS 4 shape mapping

- Summary: Added shared `drawioStyleFor(node)` with draw.io's built-in
  AWS 4 styles:
  - group shapes (`shape=mxgraph.aws4.group`, `grIcon=…`,
    `container=1`) for Region, VPC, and public and private subnets
    (security-group style in AWS green or teal), plus Auto Scaling and EKS
    node groups;
  - dashed plain groups for AZs, the regional band, and the external box;
  - AWS 4 resource and service icon styles (`shape=mxgraph.aws4.*`,
    `resourceIcon` / `resIcon`) for every resource type, with category
    fill colors, and the network load balancer variant;
  - a plain dashed fallback for declared stubs.

  `drawioContainerTypes` lists the types drawn as containers. No style holds
  a URL, `image=`, or `data:`. New provisional decision **F3a**: the shape
  names are unverified until opened in draw.io.
- Files: `shared/src/export/drawioShapes.ts` (+ test), `shared/src/index.ts`,
  `frontend/src/features/export/drawioCoverage.test.ts`,
  `docs/DECISIONS.md` (F3a).
- Tests:
  - every container type is a container style;
  - region and VPC group icons;
  - the public/private subnet split and the network load balancer variant;
  - resource and service shapes and the fallback;
  - no URLs or images, and well-formed `key=value;` pairs;
  - in the frontend, every canvas-supported type has an AWS 4 style except
    `external:declared`.

  911 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 3.2 — draw.io containers

- Summary: Added shared `toDrawio({ geometry, roles, stamp, typeLabel })`, an
  uncompressed `mxfile` / `diagram` / `mxGraphModel` document with root
  cells `0` and `1`.
  - Container nodes (Region, VPC, AZ, subnet, band, external box, and
    Auto Scaling / EKS groups) become AWS 4 group cells (`container=1`).
    Each is nested under its parent container with parent-relative geometry,
    so moving a VPC in draw.io moves its contents. Root containers are
    offset below the marking rows and coverage note.
  - Cell IDs are the node IDs themselves (escaped): stable and unique. This
    is simpler than the hash F9 proposed, and is noted for review.
  - **Ahead of plan:** the marking (locked, colored top and bottom text
    cells with contrast-picked text) and coverage-note cells, taken from the
    stamp only, were added here. The Task 1.0 registry guard rejects an
    unregistered or undecorated exporter, so `toDrawio` had to be registered
    and pass the sentinel test as soon as it existed. The plan notes this;
    Task 3.5 keeps the verification work.
- Files: `shared/src/export/drawio.ts` (+ test),
  `shared/src/export/exporters.ts` (registers `toDrawio`),
  `shared/src/index.ts`, `docs/plan-m5.md` (note on 3.5).
- Tests:
  - uncompressed, balanced XML with the root cells;
  - nesting Region > VPC > AZ > subnet with parent attributes and relative
    geometry;
  - escaping;
  - every container is a container style;
  - root offset with and without the stamp;
  - stable IDs and deterministic output under shuffling;
  - the sentinel and empty-stamp registry tests for `toDrawio`.

  917 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 3.3 — draw.io resources and icons

- Summary: Every non-container box becomes an AWS 4 icon vertex (Task 3.1
  styles), nested in the container the layout placed it in, with
  parent-relative geometry (or at the page root, offset). It is written
  after all containers so parents always precede children.
  - Labels are HTML (`html=1`): name, type label, and a role line ("Shared:
    <sub-system>", "Needs a sub-system tag", or "Tags unreadable"), each
    HTML-escaped and then XML-escaped.
  - Container labels and the stamp cells are now HTML-escaped too. Without
    that, a name such as `egis <vpc>` would have rendered as markup in
    draw.io.
  - `roleStyle`: context is muted with `opacity=55`; shared gets a dashed
    `#4A4A4A` outline at width 2, replacing the icon's `strokeColor=none`.
  - Group nodes (Auto Scaling, EKS) are container-styled cells. Their
    members keep their layout parent (the subnet), exactly as the canvas
    draws them, so they are not reparented into the group.
- Files: `shared/src/export/drawio.ts` (+ test).
- Tests:
  - exactly one cell per view node;
  - resource parent and relative geometry;
  - AWS 4 shape and HTML label;
  - shared and context styles;
  - a shared label with `&` double-escaped;
  - balanced XML;
  - the container-label assertion updated for the intended HTML escaping.

  919 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 3.4 — draw.io edges and labels

- Summary: Each view edge becomes a draw.io edge cell after all vertices
  (painted on top). It has:
  - `source` and `target` set to the node cells;
  - an orthogonal style with a block arrow;
  - the ELK bend points (route minus its endpoints) as `<Array as="points">`
    waypoints in page coordinates;
  - the label (ports or CIDR), HTML-escaped and then XML-escaped;
  - `dashed=1` for declared (ConnectsTo) edges.

  Edge cell IDs are `edge:` plus the canvas edge key: stable, and never
  clashing with node IDs.
- Files: `shared/src/export/drawio.ts` (+ test), `shared/src/index.ts`.
- Tests:
  - one cell per view edge, with existing source and target cells;
  - orthogonal style;
  - balanced XML;
  - a dashed declared edge with escaped label and exact page-coordinate
    waypoints;
  - a discovered edge without waypoints is not dashed.

  921 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 3.5 — draw.io markings and coverage note

- Summary: Verification for the stamp cells (built in 3.2) and the whole
  draw.io export:
  - marking cells at the top and bottom are full page width, filled with
    the marking color, with contrast-picked text, locked
    (`locked=1;editable=0;movable=0;deletable=0;…`), and HTML- and
    XML-escaped;
  - the coverage note sits just below the top marking, before any diagram
    cell, and the bottom marking comes after every resource;
  - no `http(s)` URL appears anywhere.

  New frontend test: the ArcGIS fixture's Maritime view (rules from
  `fixtures/config/tag-rules.egis.yaml`) laid out with the real ELK and
  exported to draw.io:
  - parses with `DOMParser` without errors;
  - has unique cell IDs, with every parent, source, and target present;
  - has one edge cell per view edge, and one vertex per view node plus the
    three stamp cells;
  - contains no `http(s)` URL and no `image=` or `data:image`;
  - is byte-identical for shuffled input.
- Files: `shared/src/export/drawio.test.ts`,
  `frontend/src/features/export/drawioExport.test.ts`.
- Tests: as listed. The registry sentinel test for `toDrawio` was already
  passing. 927 tests pass.
- New dependencies: none.
- Golden files: none (the draw.io golden comes in Task 6.1).

### Task 4.1 — PPTX with pptxgenjs

- Summary: Added `toPptx({ slides, stamp, notes })` (frontend), a 16:9 deck
  with one slide per exported view. Each slide has:
  - the marking as header and footer bars (configured fill,
    contrast-picked text);
  - the coverage note under the header when the scan was partial;
  - the view title;
  - the diagram as an embedded PNG (from `toPng`), fitted between header
    and footer with its aspect ratio kept;
  - speaker notes.

  Images are always `data:` URIs, so pptxgenjs never loads a path or URL.
  `toPptx` is registered in `frontendExporters`; the registry test unpacks
  the deck and checks every slide's XML for the sentinel marking and
  coverage note. The test helpers (`blobBytes`, `unpack`, a runtime-resolved
  `JSZip`) live in `pptxTestSupport.ts`, which only tests import.
- New dependencies:
  - **`pptxgenjs@4.0.1`** (frontend, exact): the spec names it for
    PowerPoint export. MIT licensed, works offline, no native modules.
    Audited: its only network code is the browser path-image loader, which
    this exporter never uses (F6a).
  - **`jszip@3.10.2`** (frontend dev dependency, exact): already installed
    by pptxgenjs; declared so tests can unpack decks.
- Files: `frontend/src/features/export/pptx.ts` (+ test),
  `frontend/src/features/export/pptxTestSupport.ts`,
  `frontend/src/features/export/exporters.ts` (+ test),
  `frontend/jest.config.cjs` (maps `pptxgenjs` to its CJS build),
  `frontend/package.json`, `package-lock.json`, `docs/DECISIONS.md` (F6a).
- Tests:
  - two views give two slides, each with the marking twice, the coverage
    note, the title, a picture, and the configured color;
  - the PNG is embedded under `ppt/media`;
  - no relationship has `TargetMode="External"`;
  - speaker notes are present;
  - an empty stamp adds nothing;
  - generation runs with `XMLHttpRequest` and `fetch` replaced by throwing
    stubs;
  - the registry sentinel and empty-stamp tests for `toPptx`.

  932 tests pass.
- Golden files: none yet (slide-XML golden in Task 6.1, F12).

### Task 5.1 — Export menu

- Summary: Added `ExportMenu`, a group with a labelled Calcite "Export
  format" select (CSV inventory, SVG, PNG 1x, PNG 2x, draw.io, PowerPoint)
  and an "Export view" button. It replaces Milestone 4's inventory CSV
  button; the Unassigned list keeps its own CSV button.
  - It exports the current view (whole account, sub-system, or
    Unassigned) and saves the file locally through a Blob URL (`saveFile`).
  - It shows a fixed error on failure and disables the button while busy.
  - `buildExport` (`exportView.ts`) orchestrates every format with injected
    dependencies (layout, icons, rasterizer, data-URL reader). Every path
    is decorated by `exportStamp`: CSV directly, SVG and draw.io from the
    stamp, PNG and PowerPoint from the stamped SVG.
  - File names follow F7 (`<account>-<view>-<YYYYMMDD-HHmm>.<ext>`, scan
    time). The PowerPoint blob gets the real PowerPoint MIME type
    (pptxgenjs labels it `application/zip`).
  - New provisional decision **F1a**: exports use collapsed groups and all
    edge kinds, not the canvas's transient toggles.
- Built-app check (stub server, ArcGIS fixture, Maritime view, rules with
  markings):
  - all six formats saved with F7 names;
  - CSV, SVG, and draw.io each contain the marking twice and the coverage
    note once, with no non-namespace `http(s)`;
  - PNG decoded at 2623×1109 (1x) and 5246×2219 (2x) through the real
    canvas, and visually shows the markings, coverage note, AWS icons,
    shared outlines, the flag, and routed edges;
  - the PowerPoint file is a valid zip;
  - no console errors, no non-local requests, and the same canvas element.

  The MIME fix came from this check.
- Files: `frontend/src/features/export/ExportMenu.tsx` (+ test),
  `frontend/src/features/export/exportView.ts`,
  `frontend/src/features/export/saveFile.ts`,
  `frontend/src/features/export/ExportCsvButton.tsx` (uses `saveFile`),
  `frontend/src/App.tsx`, `docs/DECISIONS.md` (F1a).
- Tests:
  - all six options;
  - F7 names with sanitizing;
  - CSV, SVG, and draw.io each saved stamped with the right MIME type;
  - PNG 1x and 2x rasterize the stamped SVG at the right width;
  - the PowerPoint deck has the PowerPoint MIME type and a slide with the
    marking twice, the coverage note, and the title;
  - a failure shows an alert and saves nothing.

  941 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 6.1 — Goldens for every format from one fixture scan

- Summary: The new frontend suite `exportGoldens.test.ts` takes one fixture
  scan: the ArcGIS graph golden, OpenSearch denied, and
  `fixtures/config/tag-rules.egis.yaml`. It builds the Maritime view and
  runs `buildExport` for every format with the real ELK layout and the real
  bundled icons; only rasterizing is stood in for, per F12.
  - **Byte-exact goldens:** SVG, draw.io, CSV, and the PowerPoint
    `slide1.xml`. The deck zip carries timestamps, but the slide XML proved
    deterministic across runs.
  - **PNG:** the rasterizer receives exactly the stamped SVG at 1x and 2x
    of its size.
  - The draw.io output parses with `DOMParser` and contains no `http(s)`.
  - Under the second rules file, "CONTROLLED" appears in the SVG, draw.io,
    CSV, the SVG behind the PNG, and the slide.
  - The decorate-function enforcement (sentinel and empty-stamp tests plus
    guards in `shared` and the frontend) already covers all 7 exporters.
  - Cross-check: the browser export in Task 5.1 produced files of exactly
    the golden sizes (SVG 97,064 bytes, draw.io 44,154, CSV 3,990), so the
    goldens are what users get.
- Files: `frontend/src/features/export/exportGoldens.test.ts`, four goldens.
- Tests: 7 new (3 byte goldens, slide XML, PNG sizes, draw.io parse and URL
  check, Acme marking in every format). 948 tests pass.
- Golden files (all **new**):
  - `fixtures/golden/arcgis-enterprise-maritime.svg` (LF);
  - `fixtures/golden/arcgis-enterprise-maritime.drawio` (LF);
  - `fixtures/golden/arcgis-enterprise-maritime.csv` (CRLF, `-text`);
  - `fixtures/golden/arcgis-enterprise-maritime.pptx-slide1.xml` (LF).
- New dependencies: none.
