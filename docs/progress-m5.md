# Milestone 5 Progress

NEXT: 1.0 One decorate-export function, enforced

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
