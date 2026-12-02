# AWS Architecture Diagrammer

A local web app that scans **one AWS account, read-only**, draws its
architecture in AWS reference style (Region › VPC › AZ › subnet), and narrows
the view to tag-defined **sub-systems**. It runs entirely on your machine: the
only network traffic is to AWS service endpoints. There are no CDNs, no
telemetry, and no update checks.

> **Status (2026-10-22):** Milestones 1–5 of 6 are built and tested (948 Jest
> tests). The app works end to end on fixture data. **It is not
> release-ready:** diagram layout quality has not been polished, Milestone 6
> (pinning, recorder, end-to-end tests, release bundle) has not started, and
> real-account behavior beyond the original smoke test is unverified. Read
> [What is not done](#what-is-not-done-yet) before you change anything.

---

## Contents

- [Goals](#goals)
- [Status at a glance](#status-at-a-glance)
- [What is not done yet](#what-is-not-done-yet)
- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Project layout](#project-layout)
- [Key concepts](#key-concepts)
- [Development workflow](#development-workflow)
- [Gotchas we hit](#gotchas-we-hit)
- [Where to start](#where-to-start)
- [Docs index](#docs-index)

---

## Goals

From [`docs/SPEC.md`](docs/SPEC.md), which is the source of truth.

1. **Whole-account view.** Every supported resource, nested
   Region › VPC › AZ › subnet, with network paths drawn between them.
2. **Sub-system view.** Pick a value of `<prefix>.Subsystem` to see those
   resources, their dependencies (up to one hop into other sub-systems), their
   direct callers, and the network they sit in as muted context.
3. **Declared dependencies.** `<prefix>.ConnectsTo` tags draw application
   connections the AWS APIs cannot discover, for example web tier → Portal →
   RDS.
4. **Tag hygiene.** Highlight non-compliant resources, and list resources with
   no home ("Unassigned": Orphaned or Untagged).
5. **Trustworthy exports.** draw.io, PNG, SVG, PowerPoint, and CSV, each
   stamped with classification markings and, when the scan was partial, a
   coverage note.

**Non-goals for v1:** writing to AWS in any way, continuous monitoring,
multi-account aggregation, and Kubernetes internals.

**Design constraints that shape everything:**

- **Read-only AWS.** Only allowlisted `Describe*`/`List*`/`Get*` commands. A
  test fails the build if any collector imports anything else.
- **Fully offline.** Every asset is bundled: Calcite, fonts, icons, AWS
  Architecture Icons, and ELK.
- **Localhost only.** The backend binds to `127.0.0.1` on a random port, uses a
  per-session token, checks Host and Origin, and enables no CORS.
- **Partitions.** `aws`, `aws-us-gov`, `aws-iso`, and `aws-iso-b`. No
  hard-coded partitions or `amazonaws.com`.
- **Tag keys come from config,** never code. The string "EGIS" appears only in
  example config and fixtures, and a test enforces it.

---

## Status at a glance

| Milestone | Scope | State |
| --- | --- | --- |
| 1. Skeleton | Credentials, partitions and endpoints, identity check, VPC/subnet/route collectors, cache, nested canvas, Host/Origin checks | ✅ Done (one real GovCloud smoke test by the owner) |
| 2. Full inventory | 12 more collectors, network edges, multi-AZ placement, Auto Scaling and EKS groups, security-group reachability panel, search, minimap, coverage banner | ✅ Done, on fixtures |
| 3. Sub-systems | Rules file, `ConnectsTo` resolution, external stubs, sub-system picker and views, edge legend | ✅ Done, on fixtures |
| 4. Tags and Unassigned | Rules files per account, compliance, tag overlay, Unassigned view and list, CSV export | ✅ Done, on fixtures |
| 5. Exports and markings | Canvas markings, SVG, PNG, draw.io, PowerPoint, export menu, goldens for every format | ✅ Done, on fixtures (manual draw.io check pending) |
| 6. Hardening and release | Layout pinning, fixture recorder, Playwright, offline release bundle | ⬜ Planned in [`docs/plan-m6.md`](docs/plan-m6.md), not started |

**Branches** (nothing is pushed to a remote): **`master` has everything**
(Milestones 1–5 and this README); start there. The milestone branches
(`m1-skeleton` … `m5-exports`) are fully merged into `master` and kept only
as history. They are safe to delete.

---

## What is not done yet

Be honest with yourself about these before you demo or ship anything.

### Diagram layout has not been cleaned up

This is the biggest visible gap. Layout is **correct and deterministic** (same
graph in, same positions out, with golden tests), but it has **never been
tuned for looks**. Expect:

- **Sprawl and long edges.** ELK's layered algorithm with hierarchy handling
  places containers left to right. Route and endpoint edges often run long
  distances across and around containers.
- **Edge crossings and overlapping labels.** There is no edge bundling, no
  label collision avoidance, and no port constraints. Busy subnets get
  crowded.
- **The regional-services band** (S3, DynamoDB, and others) is kept from
  overlapping VPCs, but its side is not pinned. It may sit below or beside the
  VPCs (decision C5a).
- **Fixed node sizes.** Every resource box is 168×72. Container sizes come
  from ELK. Long names are cut off with an ellipsis.
- **Route tables float** at VPC level as plain boxes, with no association
  lines to their subnets (only the data link from decision D11).
- **No manual pinning.** Dragging is disabled. Pinning across rescans is
  Milestone 6, Task 1.x.
- **Not tested at scale.** The spec targets up to 500 resources, but the
  largest fixture has about 30 nodes.

ELK tuning lives in
[`frontend/src/diagram/layout.ts`](frontend/src/diagram/layout.ts)
(`fixedLayoutOptions` and `layoutOptionsFor`). Changing it changes
`fixtures/golden/minimal-network-layout.json` and every export golden. That
is expected for a deliberate layout change: regenerate with `WRITE_GOLDEN=1`
and review the diffs.

### Other known gaps

| Gap | Notes |
| --- | --- |
| **Milestone 6 not started** | Pinning, fixture recorder, Playwright (`npm run test:e2e` is a placeholder), and the offline release bundle. See [`docs/plan-m6.md`](docs/plan-m6.md). |
| **Real-account coverage** | Only Milestone 1 was run against a real GovCloud account, by the owner. Every collector after that was built and tested on scrubbed, hand-made fixtures. Real API shapes, pagination, throttling, and permission edge cases are unproven. The "500 resources in under 60 s" target is unmeasured. |
| **NACLs are not collected** | The spec lists NACLs in v1 network scope, but there is no collector. Security-group reachability ignores NACLs (decision C11). |
| **draw.io shapes unverified** | The export uses draw.io's built-in `mxgraph.aws4.*` shapes, but nobody has opened the output in draw.io yet (decision F3a). A wrong shape name shows as a blank box. Open `fixtures/golden/arcgis-enterprise-maritime.drawio` to check. |
| **Exports ignore canvas toggles** | Exports always use collapsed Auto Scaling and EKS groups and show every edge kind. Expanded groups and hidden edge kinds on screen are not carried over (decision F1a). |
| **PowerPoint: one slide only** | The optional "one slide per sub-system" deck is not built (Milestone 6, Task 5.1). Diagrams are images; editable shapes are phase 2. |
| **No offline UI harness in the repo** | UI checks used a throwaway stub server (fake identity, no AWS, a cached fixture scan) that lives outside the repo. Milestone 6, Task 3.1 is meant to commit it. Until then, see [Running without AWS](#running-without-aws). |
| **Many provisional decisions** | The latest planning sets are `F*` (exports) and `G*` (Milestone 6), plus `E1a`, `E3a`, and `E5a`. Search `docs/DECISIONS.md` for `PROVISIONAL – review`. |
| **No rules-file editor** | Rules are YAML files you edit by hand. The app reloads them on page load or with the Reload button. |
| **No AWS SSO** | IAM Identity Center profiles are shown as unsupported (spec decision). Use static or `credential_process` profiles, environment credentials, or a role ARN. |
| **One large frontend bundle** | Vite warns about a 2.5 MB chunk. Nothing is code-split yet. |
| **No scan history diff** | The cache keeps the last 5 scans per account and region set, but there is no diff view (spec: not in v1). |

---

## Quick start

**Requirements:** Node **22+** (`engines` in `package.json`; decision B1
moved the baseline from 20, which is end-of-life), npm, and Windows, macOS,
or Linux.

```bash
npm install
```

```bash
npm start
```

`npm start` builds whatever is stale, starts the backend on
`127.0.0.1:<random port>`, and opens your browser at a one-time bootstrap URL.
In the app:

1. **Account:** choose a saved target or profile (or rely on environment
   credentials), optionally a role ARN and external ID, then **Check
   identity** and **Confirm account**.
2. **Regions:** pick regions and press **Scan**. Results are cached under
   `~/.aws-diagrammer/cache/` and reopen instantly next time.
3. **Rules file:** pick one per account (see below). Then use the
   **Sub-system** picker, the tag overlay, Unassigned, and **Export view**.

**Credentials** follow the AWS SDK chain: environment variables, then
profiles in `~/.aws/config` and `~/.aws/credentials`, then an optional
assumed role. The app is read-only, and the IAM actions it needs are in
[`backend/policies/least-privilege.json`](backend/policies/least-privilege.json)
(a test keeps the policy equal to what collectors declare).

**Your config lives in `~/.aws-diagrammer/`:**

| File | Purpose |
| --- | --- |
| `rules/*.yaml` | One tag-rules file per system (prefix, required tags, allowed values, exemptions, markings). Start from [`config/tag-rules.example.yaml`](config/tag-rules.example.yaml). |
| `tag-rules.yaml` | Legacy single rules file (still read). |
| `account-rules.json` | Which rules file each account uses (written by the UI). |
| `targets.json` | Saved account targets (label, profile, role ARN; never secrets). |
| `endpoints.yaml` | Optional endpoint overrides for isolated partitions. `AWS_CA_BUNDLE` and `AWS_USE_FIPS_ENDPOINT` are honored. |
| `cache/` | Cached scans (the last 5 per account and region set). |

### Running without AWS

For UI work, start the built backend with the app's own `createApp` and
injected fakes: a fake `confirmIdentity`, fake profiles and targets, and a
scan cache seeded from `fixtures/golden/arcgis-enterprise-graph.json` or
`fixtures/scans/unassigned-scan.json`. That is how every browser check in
Milestones 2–5 was done. The harness itself is not committed yet (see
[What is not done](#what-is-not-done-yet)). [`backend/src/server/app.ts`](backend/src/server/app.ts)
shows the injectable `AppOptions`.

---

## How it works

```
 Browser (React + Calcite + React Flow + ELK)                     Backend (Fastify, 127.0.0.1)
 ─────────────────────────────────────────────                     ──────────────────────────────
 Account form ──► /api/identity ─────────────────────────────────► STS GetCallerIdentity
 Scan button  ──► /api/scans (job) ──────────────────────────────► collector registry ──► AWS (read-only)
                                                                    │  per (collector, region) unit,
                                                                    │  concurrency cap 8, adaptive retry
                                                                    ▼
                                                                  tags (Tagging API first) → graph passes
                                                                  (groups, LB edges, placement, band,
                                                                  reachability) → Scan JSON → cache
 Canvas ◄── /api/scans/latest ◄──────────────────────────────────── cache
   │
   │  view time, in the browser (pure functions from `shared`):
   │    rules file → ConnectsTo edges + stubs → sub-system / Unassigned view
   │    → compliance → ELK layout → React Flow
   ▼
 Export menu → exportStamp (markings + coverage note) → CSV | SVG | PNG | draw.io | PowerPoint → local file
```

**The rule that matters most:** anything that depends on the rules file is
computed **at view time from the cached scan** and is never written into the
cache. That covers `ConnectsTo` edges, sub-system views, compliance,
Unassigned, and exports (decision D2). Switching rules files never needs a
rescan.

---

## Project layout

```
aws-diagrammer/
├── AGENTS.md                 Rules for anyone (human or AI) changing the code. Read it first.
├── CLAUDE.md                 Points AI agents at AGENTS.md.
├── README.md                 This file.
├── package.json              npm workspaces and root scripts (start, dev, test, lint, typecheck, build).
├── tsconfig.base.json        Strict TypeScript, NodeNext, verbatimModuleSyntax.
├── eslint.config.js          typescript-eslint, strict and type-aware.
├── jest.preset.cjs           Shared Jest (ts-jest, ESM) preset.
├── .gitattributes            Fixtures pinned to LF; CSV goldens are binary (CRLF by design).
│
├── docs/
│   ├── SPEC.md               The v1 spec. Source of truth; never edited by agents.
│   ├── DECISIONS.md          Every decision and deviation (A*…G*), with status.
│   ├── plan-mN.md            Task plan per milestone ([x] = done).
│   └── progress-mN.md        Run logs: what changed, tests, goldens, and why.
│
├── config/
│   └── tag-rules.example.yaml   Bundled example rules (used when the user has none).
│
├── shared/                   Zod schemas and pure logic used by both sides. No I/O.
│   └── src/
│       ├── schema/           Node, Edge, Scan, Graph, rules config, security groups, reachability.
│       ├── coverage.ts       Coverage gaps → banner lines and the export note.
│       ├── dependencies/     ConnectsTo parse → resolve → external stubs (withDeclaredDependencies).
│       ├── subsystems/       Sub-system index and views, Unassigned (orphaned/untagged), list rows.
│       ├── compliance/       Required keys, allowed values, type globs, exemptions.
│       └── export/           exportStamp (the one decorate function), geometry, CSV, inventory,
│                             SVG, draw.io (+ AWS 4 shape map), marking colors, exporter registry.
│
├── backend/                  Fastify server and AWS SDK v3 collectors (Node only).
│   ├── policies/least-privilege.json   IAM policy; must equal the collectors' declared actions.
│   └── src/
│       ├── aws/              Credentials, identity, partitions and endpoints, regions,
│       │                     allowedCommands.ts (the read-only allowlist).
│       ├── collectors/       One collector per service + registry.ts + common/ helpers + test/ harness.
│       ├── graph/            buildNetworkGraph passes: groups, LB edges, placement, band, reachability.
│       ├── scan/             Scan jobs (runScan.ts) + the mocked ArcGIS end-to-end test.
│       ├── cache/            Scan cache with locking, retention, and quarantine.
│       ├── rules/            Rules files: directory listing, per-account choice, validation.
│       ├── targets/          Saved targets store.
│       └── server/           app.ts (security policy, routes), session, bootstrap, static, start.
│
├── frontend/                 React + Vite + Calcite + React Flow + ELK.
│   ├── public/assets/        Bundled Calcite assets and the AWS icon subset (no CDN).
│   ├── scripts/              Copy Calcite assets and AWS icons into public/ (run manually).
│   └── src/
│       ├── App.tsx           Wires account → scan → rules → view → canvas, panels, exports.
│       ├── api/client.ts     Same-origin API client, Zod-validated responses.
│       ├── diagram/          ArchitectureCanvas, ELK layout (layout.ts), flow model, icons,
│       │                     group collapsing, minimap, node components.
│       ├── features/         account, scan, rules, subsystems, unassigned, compliance,
│       │                     coverage, markings, search, legend, details (side panel), export.
│       └── test/             Calcite and React Flow test doubles, fixtures.
│
├── fixtures/                 Scrubbed, synthetic data only. Never real account data.
│   ├── aws/<service>/…       Recorded-shape SDK pages per collector ({ "pages": [...] }).
│   ├── aws/accounts/arcgis-enterprise/   A whole synthetic account + generate.mjs (its generator).
│   ├── scans/                Hand-designed scans (Unassigned and compliance cases) + generator.
│   ├── config/               Rules (EGIS, Acme), endpoints, and targets fixtures.
│   └── golden/               Byte-exact expected outputs (graph, view, compliance, CSV, SVG, draw.io, slide XML).
│
├── scripts/                  start.mjs (build if stale, launch, open browser) and dev.mjs (watch mode).
└── vendor/aws-icons/         The AWS Architecture Icons package (release 07312026), source for the subset.
```

---

## Key concepts

**Graph model (`shared/src/schema`).** A `Scan` holds an identity, regions,
warnings, and a `Graph` of `Node`s and `Edge`s.

- **Node IDs** are ARNs, or synthetic IDs for containers and stubs:
  `region:<partition>:<region>`, `az:…`, `band:…`, and `external:…`.
- **Containers** nest through `parentId`; multi-AZ resources sit at VPC
  level, with `attachments` to subnets (decision C6).
- **Group members** carry `groupId`.
- **Edge kinds:** `route`, `peering`, `tgw-attachment`, `lb-target`,
  `endpoint`, `subnet-attachment`, and `connects-to`.
- **Tags** are `known` or `unknown`. Unreadable tags are never treated as
  empty.

**Collectors (`backend/src/collectors`).** One per service. Each declares
`{ service, regionScope, iamActions }` and returns
`{ nodes, edges, warnings }`. AccessDenied, throttling, and failures become
warnings that feed the coverage banner, never crashes. Every response page is
Zod-validated. Shared helpers live in `common/collect.ts`, and the registry
in `registry.ts` drives scans.

**Rules files.** YAML with:

- `system.tagPrefix` and the suffixes that form `<prefix>.Subsystem` and
  `<prefix>.ConnectsTo`;
- `markings` (text and color for banners and exports);
- `defaults.required`, `rules` (type globs → required keys; key → allowed
  values), and `exempt.types`.

`{prefix}` expands inside rule keys. See
[`config/tag-rules.example.yaml`](config/tag-rules.example.yaml).

**Views.** `subsystemView` starts from tagged resources, follows `lb-target`
and `connects-to` edges outbound, and treats each resource it reaches like
this:

- **Untagged:** joins the view with a "needs a sub-system tag" flag.
- **Another sub-system:** drawn as shared, and the walk stops there.

It then adds one hop of inbound callers (a target group and its load
balancers count as one caller) and the routing context: containers, route
tables, gateways, and endpoints. **Unassigned** splits resources with no
sub-system into Orphaned and Untagged (decision E5a).

**Exports.** `exportStamp(rules, warnings)` is the **only** way to make an
`ExportStamp` (a branded type). Every exporter takes one, and registries in
`shared/src/export/exporters.ts` and `frontend/src/features/export/exporters.ts`
have tests that fail if an exporter is missing from them or drops the
marking or coverage note.

---

## Development workflow

| Command | What it does |
| --- | --- |
| `npm install` | Install all workspaces. |
| `npm start` | Build if stale, launch, and open the browser. |
| `npm run dev` | Backend and frontend in watch mode. |
| `npm test` | All Jest suites (backend, frontend, shared): about 950 tests, fully offline. |
| `npm run lint` / `npm run typecheck` | Must pass before every commit. |
| `npm run build` | Build shared → backend → frontend. Run it before any browser check; a stale `shared/dist` breaks Vite. |
| `npm run fixtures:arcgis` | Regenerate the ArcGIS fixture account from its generator, then review golden diffs. |
| `npm run test:e2e` | Placeholder until Milestone 6. |

**Definition of done for every change** (from [`AGENTS.md`](AGENTS.md)):
typecheck, lint, and test pass; no hard rule broken; deviations logged in
`docs/DECISIONS.md`; a short summary of what changed.

**Golden files.** `fixtures/golden/*` are compared byte for byte. Regenerate
only for an intended change, and say so in the commit or summary:

```bash
WRITE_GOLDEN=1 npm test -w backend -- arcgisEnterprise
```

```bash
WRITE_GOLDEN=1 npm test -w frontend -- exportGoldens
```

**Fixtures.**

- Fixtures are synthetic and must pass the scrubbing audit
  (`backend/src/collectors/test/fixtureAudit.ts`).
- Change the generators, not the JSON: the ArcGIS account in
  `fixtures/aws/accounts/arcgis-enterprise/generate.mjs`, and
  `fixtures/scans/generate-unassigned-scan.mjs`.
- **Never** commit real account data, and never point tests at a real
  account. The future recorder (Milestone 6) scrubs before it writes.

**Hard rules (short version; [`AGENTS.md`](AGENTS.md) is authoritative):**

1. Read-only AWS: only commands in `allowedCommands.ts`.
2. No live AWS from automation, and never read `~/.aws/` in tests.
3. Offline: no CDNs, remote fonts, runtime downloads, or telemetry.
4. Localhost only, with a token, Host/Origin checks, and no CORS.
5. No secrets on disk.
6. Every new dependency needs a written justification and must work offline.

**Plans and decisions.** Work milestone by milestone from
`docs/plan-mN.md`. Log every product decision or spec deviation in
`docs/DECISIONS.md` in the same change. Mark it `PROVISIONAL – review` until
the owner confirms it.

---

## Gotchas we hit

- **Windows line endings.** `core.autocrlf` rewrites text files, and
  `.gitattributes` pins `fixtures/**` to LF. CSV goldens are `-text` because
  CSV uses CRLF by design (decision E7). PowerPoint slide-XML goldens are
  `-text` too, because pptxgenjs writes a CRLF after the XML declaration.
  Any new golden with CRLF bytes needs the same treatment. If a golden test fails right after a
  fresh clone, check line endings first.
- **Lowercase drive letters on Windows.** A build started from `c:\…`
  instead of `C:\…` used to bundle React twice, and the app went blank with
  "Cannot read properties of null (reading 'useRef')".
  `frontend/vite.config.ts` now sets `resolve.dedupe` for React, and a test
  guards it. If you ever see that error, rebuild and check for duplicate
  packages first.
- **Jest runs in jsdom, which has no `Blob.text()`, `Blob.arrayBuffer()`,
  `TextDecoder`, `ResizeObserver`, or canvas.** Use `FileReader`, the React
  Flow test environment (`frontend/src/test/reactFlowEnvironment.ts`), and the
  injected rasterizer. Any test that renders the app past a loaded scan must
  install the React Flow environment, or React silently unmounts the tree.
- **Packages with ESM in `.js` files but no `"type": "module"`** (React Flow,
  pptxgenjs) need a `moduleNameMapper` entry in `frontend/jest.config.cjs`.
- **Calcite in tests** is mocked (`frontend/src/test/calciteMock.tsx`). Every
  Calcite component used must also be imported in
  `frontend/src/calciteComponents.ts`, and a test enforces this. In a real
  browser, fill `calcite-input` with `setFocus()` plus typing, not by setting
  `value`.
- **The canvas must never remount.** A new graph keeps the old geometry until
  the new layout lands, then fits. Remounting broke search centering before.
  Tests assert the same `.react-flow` element across view switches.
- **Exporter naming is policed.** Any `export const to<Format>` or
  `<thing>Csv` must be registered and decorated, or the guard tests fail.
  Name file savers something else (`saveFile`, `saveCsvFile`).
- **Shell escapes.** Scripted edits through shell here-strings turned `\n`
  inside TypeScript strings into real line breaks more than once. Use an
  editor or file-writing tool for code containing escapes.

---

## Where to start

1. Read [`AGENTS.md`](AGENTS.md), then the spec's "Diagram rendering" section
   in [`docs/SPEC.md`](docs/SPEC.md).
2. On `master`, run `npm install` and then `npm test`. Everything
   should be green offline.
3. Skim the latest [`docs/progress-m5.md`](docs/progress-m5.md) run summary
   and the open `PROVISIONAL – review` items in
   [`docs/DECISIONS.md`](docs/DECISIONS.md).
4. **Recommended next work, in order:**
   1. **Open the draw.io golden in draw.io** and fix any blank AWS 4 shapes
      (decision F3a).
   2. **Run a real scan** of a non-production account with the
      least-privilege policy, then compare the result with the fixtures.
      This is the biggest unknown.
   3. **Layout clean-up:** tune ELK options, add edge routing and label
      improvements, and pin the band to one side. Expect to regenerate every
      layout and export golden deliberately.
   4. **Milestone 6** as planned: pinning, recorder, Playwright, release
      bundle. Commit the stub server as part of the Playwright setup.
   5. **Add a NACL collector** if NACLs stay in v1 scope.

---

## Docs index

| Document | Use it for |
| --- | --- |
| [`docs/SPEC.md`](docs/SPEC.md) | What v1 must do. The source of truth. |
| [`docs/SETUP.md`](docs/SETUP.md) | Step-by-step local setup against a real AWS account, with troubleshooting. |
| [`AGENTS.md`](AGENTS.md) | Hard rules, stack, architecture rules, definition of done. |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Why things are the way they are (A1…G10), with status. |
| `docs/plan-m1.md` … `docs/plan-m6.md` | Task-level plans; `[x]` marks done tasks. |
| `docs/progress-m1.md` … `docs/progress-m5.md` | Per-task logs: files, tests, goldens changed and why, plus run summaries. |
| `fixtures/aws/accounts/arcgis-enterprise/README.md` | The synthetic ArcGIS Enterprise account used by end-to-end and export goldens. |
