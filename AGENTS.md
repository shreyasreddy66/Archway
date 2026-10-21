# AGENTS.md — AWS Architecture Diagrammer

Local web app that scans one AWS account (read-only), draws its architecture in
AWS reference style, and filters to tag-defined sub-systems. Runs fully offline
except for calls to AWS service endpoints.

## Source of truth

- `docs/SPEC.md` is the spec. Read it before every task. If a request conflicts
  with it, stop and say so; do not silently pick one.
- `docs/DECISIONS.md` records any deviation or new decision. Add an entry
  (date, decision, reason) in the same change that introduces it.
- `docs/plan-mN.md` is the task plan for milestone N. Work only on the current
  milestone's tasks, one task per change.

## Hard rules (never break these)

1. **Read-only AWS.** Collectors may only use AWS SDK v3 commands listed in
   `backend/src/aws/allowedCommands.ts`. Never import or call any Create*,
   Update*, Put*, Delete*, Modify*, Attach*, Detach*, Start*, Stop*, Tag*,
   Untag*, or similar mutating command. Never read S3 objects or secrets
   (no GetObject, GetSecretValue, GetParameter with decryption).
2. **No live AWS from the agent.** Do not run `aws` CLI commands, scans, or any
   code against a real account. Do not read `~/.aws/`. All tests use recorded,
   scrubbed fixtures under `fixtures/`.
3. **Offline.** No CDNs, remote fonts, runtime downloads, telemetry, or update
   checks. Every asset (Calcite components and assets, fonts, Calcite icons,
   AWS Architecture Icons, ELK) is bundled. Calcite's asset path points to a
   local folder.
4. **Localhost only.** Backend binds to 127.0.0.1 on a random port, requires the
   per-session token, rejects requests whose Host or Origin is not the app's own
   localhost origin, and enables no CORS.
5. **No secrets on disk.** Never write credentials to the cache, logs, exports,
   fixtures, or test snapshots.
6. **No new dependencies without saying so.** Any new npm package needs a one-line
   justification in the task summary and must work offline once installed.

## Stack

- TypeScript (strict) everywhere; Node 22+.
- npm workspaces: `backend` (Fastify, AWS SDK v3), `frontend` (React + Vite,
  `@esri/calcite-components-react`, React Flow, ELK.js), `shared` (Zod schemas
  and types for Node, Edge, Scan, rules config).
- Tests: Jest (ts-jest, ESM) + React Testing Library; Playwright for e2e.

## Commands

- `npm install` — install all workspaces
- `npm start` — build if needed and launch the app
- `npm run dev` — backend + frontend in watch mode
- `npm test` — all Jest suites
- `npm run test:e2e` — Playwright suite
- `npm run lint` / `npm run typecheck`
- `npm run fixtures:arcgis` — regenerate the ArcGIS Enterprise fixture account
  from its generator script (then review golden diffs)

Keep these script names working; update this list if a script changes.

## Architecture rules

- **Graph model lives in `shared`.** Backend produces it, frontend and every
  exporter consume it. Never add a field in one place only.
- **One collector per service** in `backend/src/collectors/<service>.ts`.
  Each declares its regions, IAM actions, and returns `{ nodes, edges, warnings }`.
  AccessDenied, throttling, or region failure becomes a warning, never a crash.
- **Tags** come from the Resource Groups Tagging API first, with per-service
  fallback. Unreadable tags are marked unknown, not empty.
- **Tag keys are never hard-coded.** Build them from the rules file's
  `tagPrefix` and suffixes (e.g. `<prefix>.Subsystem`, `<prefix>.ConnectsTo`).
  The string "EGIS" appears only in example config and fixtures.
- **Partitions:** aws, aws-us-gov, aws-iso, aws-iso-b. Never hard-code
  `amazonaws.com` or a partition; honor `endpoints.yaml`, `AWS_CA_BUNDLE`, and
  `AWS_USE_FIPS_ENDPOINT`.
- **Layout is deterministic:** same graph in, same positions out.
- Every export (PNG, SVG, draw.io, PPTX, CSV) applies classification markings
  and the coverage note through one shared function.

## Code style

- Small pure functions; no classes unless state requires it.
- Validate all external input (API responses, config files, HTTP requests) with
  Zod at the boundary.
- No `any`. No default exports except React components.
- Use Calcite components and tokens for all UI chrome; no other UI kit.
- Accessible by default: labels on controls, keyboard navigation for the canvas.

## Tests

- Every new function or collector ships with Jest tests in the same change.
- Collectors: test with `aws-sdk-client-mock` against fixtures in `fixtures/`.
- Graph builder and exporters: golden-file snapshots (fixture scan in,
  graph JSON / draw.io XML / CSV out). Update snapshots only when the change is
  intended, and say so in the summary.
- Add a test that fails if any collector imports a command not in
  `allowedCommands.ts`.

## Definition of done (for every task)

1. `npm run typecheck`, `npm run lint`, and `npm test` pass.
2. No hard rule above is broken.
3. Spec deviations are logged in `docs/DECISIONS.md`.
4. Finish with a short summary: what changed, files touched, tests added,
   anything left for the next task. Then stop; do not start the next task.
