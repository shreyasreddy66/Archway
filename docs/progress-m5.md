# Milestone 5 Progress

NEXT: 2.1 SVG exporter with inlined icons

## Run summary

(Written at the end of the run.)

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
