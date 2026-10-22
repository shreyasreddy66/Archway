# Milestone 5 Progress

NEXT: 1.1 Classification banners on the canvas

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
