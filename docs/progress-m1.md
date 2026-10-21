# Milestone 1 Progress

NEXT: Milestone 2 — review docs/plan-m2.md before starting Task 1.1

## Run summary (autonomous run, 2026-10-20)

- Completed: all Milestone 1 tasks. This run did setup (CLAUDE.md, Node 22
  baseline, AWS icons 07312026), unblocked 5.2, 7.1, 8.1, and 9.1, then
  finished 5.3, 6.1, 6.2, 7.2, 7.3, 7.4, 9.2, 9.3, 10.2, 10.3, and 11.2.
  Earlier runs had done 1.1–4.6, 5.1, 10.1, and 11.1. `npm run typecheck`,
  `npm run lint`, `npm test` (402 tests), and a full `npm run build` pass.
  `docs/plan-m2.md` is written (plan only, no code).
- Blocked: none. No `blocked/*` branches were created.
- Not done as asked: the `light-my-request@6.6.0` pin was kept (decision B1a).
  Dropping it breaks the server tests on any Node version, because Jest 29
  cannot `require()` the ESM-only `cookie@2` that newer releases use. Jest 30
  supports this only on Node 24.9+, so it is not a Node 20 workaround.
- Provisional decisions to review (`docs/DECISIONS.md`): B1a (test pin), B3
  (identity request shape, external ID in a header), B5 (profile, region, and
  target API shapes; SDK region table read from `@aws-sdk/core`), B6 (EC2
  inline tags and warning codes), B7 (external route-target stubs), B8 (VPC
  endpoint placement and edge direction), B9 (cache read API and quarantine),
  B10 (scan job API), B11 (account form details), B12 (region picker,
  polling, 24-hour age), B13 (canvas rendering and icon choices). B1 (Node 22),
  B2 (icons 07312026), and B4 (endpoint override lookup before the partition
  is known) are final but supersede spec or plan text: `docs/SPEC.md` still
  says Node 20.
- Remaining: none in Milestone 1. Not exercised: launching `npm start` end to
  end (it opens the user's browser) and any real-account demo. The spec's
  "demo against a real account" step is still to do.
- Review first:
  1. `backend/src/aws/regions.ts` `loadSdkPartitionMetadata`. It parses an
     internal file of `@aws-sdk/core` (validated, fails closed) because the
     SDK exports no region list, and it may break on SDK upgrades.
  2. Security surface: `backend/src/server/requestPolicy.ts` (Host/Origin
     policy against the bound socket) and the external-ID header flow
     (`routes/identity.ts`, `routes/runScan.ts`, `frontend/src/api/client.ts`).
  3. Graph semantics: decisions B6–B8 and the fixtures under `fixtures/aws/ec2/`.
  4. Dependency URL strings in the production bundle (`js.arcgis.com`,
     `reactflow.dev`, `eclipse.org`). They are literals that are never
     fetched, but a URL audit should allow-list them (see the Task 11.2 entry).
  5. `vendor/` is git-ignored. Icons are copied by
     `npm run copy:aws-icons -w frontend`, and only the 15 copied SVGs are
     committed.

## Task log

### Task 1.1 — Workspace and strict TypeScript skeleton

- Summary: Created npm workspaces for backend, frontend, and shared; strict
  TypeScript and ESLint configuration; placeholder backend/frontend entry
  points; cross-platform development launcher; all required root scripts. The
  Milestone 1 `test:e2e` command prints the required placeholder message and no
  Playwright package/configuration was added.
- Files: `package.json`, `package-lock.json`, `tsconfig.base.json`,
  `eslint.config.js`, `.gitignore`, `scripts/dev.mjs`, workspace package and
  TypeScript configs, `backend/src/index.ts`, `frontend/src/main.tsx`,
  `frontend/index.html`, `frontend/vite.config.ts`, `shared/src/index.ts`, plus
  the governing/planning documents added to the branch.
- Tests: no test files in this configuration task. Verified
  `npm run typecheck`, `npm run lint`, `npm test`, and the exact `test:e2e`
  placeholder output.
- New dependencies: TypeScript (strict compilation); ESLint, `@eslint/js`, and
  `typescript-eslint` (typed linting); Node/React type packages (compile-time
  types); React and React DOM (required frontend runtime); Vite and its React
  plugin (required frontend build/dev tooling). All install locally and require
  no runtime network access.
- Golden files: none.

### Task 1.2 — Jest with ts-jest in ESM mode

- Summary: Added a shared ts-jest ESM preset, per-workspace Node/jsdom
  environments, repository-local caches, and Node ESM VM invocation. The first
  implementation was reverted after three failed checks; the permitted retry
  passed with the compatible Jest 29/ts-jest 29 pairing.
- Files: `jest.preset.cjs`, all workspace Jest configs and package scripts,
  `frontend/src/test/setup.ts`, one smoke test per workspace, root dependency
  manifests, ESLint CommonJS-config handling, and `.gitignore`.
- Tests: backend/shared ESM import smoke tests and a frontend React Testing
  Library render assertion. `npm run typecheck`, `npm run lint`, and `npm test`
  pass across all workspaces.
- New dependencies: Jest 29 and `@jest/globals` (test runner/API); ts-jest 29
  (required TypeScript ESM transformation); jsdom Jest environment (browser DOM
  tests); React Testing Library and jest-dom (required frontend component test
  stack); Jest type declarations (strict test compilation). All are development
  dependencies and need no runtime network access.
- Golden files: none.

### Task 2.1 — AWS command allowlist and backend import guard

- Summary: Added the typed initial allowlist, mutating-command prefix check,
  recursive TypeScript-AST scan of every `.ts`/`.tsx` file under
  `backend/src`, and a synchronized read-only least-privilege policy containing
  STS identity and best-effort IAM alias lookup.
- Files: `backend/src/aws/allowedCommands.ts` and test,
  `backend/test/fixtures/{allowed-import,disallowed-import}.ts.txt`,
  `backend/policies/least-privilege.json`, and the collectors directory marker.
- Tests: 15 new assertions cover allowed/aliased imports, unlisted/default/
  namespace imports, every prohibited mutation prefix, recursive real-source
  scanning, and IAM-policy synchronization. All required checks pass (18 tests
  total across workspaces).
- New dependencies: none; the guard uses the TypeScript compiler API already
  installed for strict compilation.
- Golden files: none.

### Task 3.1 — Shared Node and Edge schemas

- Summary: Added strict shared Zod schemas/types for normalized nodes, JSON-safe
  attributes, known/unknown tag state, attachments/grouping, and all v1 edge
  kinds/origins. Re-exported the graph model from the shared package.
- Files: `shared/src/schema/node.ts`, `shared/src/schema/edge.ts`, their adjacent
  tests, `shared/src/index.ts`, and shared/root dependency manifests.
- Tests: minimal/full node parsing, invalid fields/tag state, duplicate
  attachments, non-JSON attributes, every v1 edge kind, and invalid endpoints,
  kinds, origins, labels, and extra fields. All required checks pass (40 tests
  total across workspaces).
- New dependencies: Zod provides the mandated shared runtime validation and
  inferred TypeScript types; it is bundled locally for offline runtime.
- Golden files: none.

### Task 3.2 — Rules-config schema and prefix helpers

- Summary: Added strict Zod validation and YAML parsing for system/tag suffixes,
  markings, default requirements, type/value rules, and exemptions. Added pure
  prefix expansion, derived subsystem/connection keys, and exact numbered-key
  recognition with no production hard-coding of the example prefix.
- Files: `shared/src/schema/rulesConfig.ts` and adjacent tests,
  `fixtures/config/tag-rules.egis.yaml`, shared exports, and dependency
  manifests.
- Tests: example YAML parsing, invalid section shapes, duplicate/empty entries,
  non-default prefix derivation, placeholder expansion, valid base/numbered
  connection keys, and near-match rejection. All required checks pass (54 tests
  total across workspaces).
- New dependencies: `yaml` parses the user-edited rules file and will be reused
  for endpoint overrides; it is bundled locally and performs no network access.
- Golden files: none.

### Task 3.3 — Scan and collector-result schemas

- Summary: Added strict shared schemas/types for the four supported partitions,
  caller identity, scan warnings, collector results, normalized graphs, and
  persisted scans. Added cross-field ARN/partition checks and uniqueness checks
  for node IDs and selected regions.
- Files: `shared/src/schema/scan.ts` and adjacent tests,
  `fixtures/scans/minimal-network-scan.json`, and shared exports.
- Tests: fixture parsing, unsupported partition, invalid timestamp, duplicate
  node/region rejection, malformed warning rejection, and collector contract
  validation. All required checks pass (61 tests total across workspaces).
- New dependencies: none.
- Golden files: none; the new scan is an input fixture for later golden tests.

### Task 4.1 — Local endpoint overrides

- Summary: Implemented the injectable
  `~/.aws-diagrammer/endpoints.yaml` loader, strict four-partition/service/region
  schema, HTTPS-only validation, absent-file fallback, and pure override lookup.
- Files: `backend/src/aws/endpoints.ts` and adjacent tests,
  `fixtures/config/endpoints.{valid,invalid}.yaml`, backend/root dependency
  manifests.
- Tests: all four partitions, absent service/region/file, injected path and
  UTF-8 read, default path construction without home access, explicit override
  precedence, malformed YAML, unsupported partition, and insecure URL
  rejection. All required checks pass (72 tests total across workspaces).
- New dependencies: backend declarations for Zod (external-input validation)
  and `yaml` (the decided local override format); both were already installed
  in the workspace, bundle locally, and perform no network access at runtime.
- Golden files: none.

### Task 4.2 — Partition-aware AWS client configuration

- Summary: Added injectable AWS SDK client configuration with adaptive retries,
  strict FIPS environment parsing, explicit endpoint override precedence, and
  `AWS_CA_BUNDLE` loading into a Smithy Node HTTPS handler. CA read errors are
  sanitized and contents are never persisted/logged.
- Files: `backend/src/aws/clientConfig.ts` and adjacent tests,
  `fixtures/certs/test-ca.pem`, backend/root dependency manifests.
- Tests: adaptive retry, SDK fallback, override-over-FIPS behavior, true/false
  environment forms, invalid FIPS input, injected CA content/handler, and
  sanitized unreadable-file errors. All required checks pass (85 tests total
  across workspaces).
- New dependencies: `@smithy/node-http-handler` creates the SDK-compatible
  HTTPS transport needed to honor private CA bundles; it is local/offline at
  runtime.
- Golden files: none.

### Task 4.3 — Credential selection and optional assume-role

- Summary: Implemented environment-first, selected-profile, then default-chain
  provider resolution with an optional in-memory STS assume-role layer and
  per-scan external ID. Provider failures are replaced with a credential-free
  sanitized error. Added `sts:AssumeRole` to the command allowlist and policy.
- Files: `backend/src/aws/credentials.ts` and adjacent tests, AWS allowlist/
  policy tests and policy JSON, backend/root dependency manifests.
- Tests: environment detection/precedence, profile/default selection,
  assume-role layering, external-ID inclusion/omission, and secret-free error
  sanitization. All required checks pass (92 tests total across workspaces).
- New dependencies: AWS SDK v3 STS and credential-provider packages implement
  the mandated default chain, named profiles, environment credentials, and
  assume-role flow; `@smithy/types` supplies directly imported provider types.
  They are installed locally and only contact AWS when the application runs a
  user-requested identity/scan flow.
- Golden files: none.

### Task 4.4 — Partition derivation

- Summary: Added strict caller-ARN validation and partition derivation for
  commercial, GovCloud, ISO, and ISO-B identities without endpoint/region
  heuristics.
- Files: `backend/src/aws/partition.ts` and adjacent tests.
- Tests: representative IAM/STS ARNs for all four partitions plus malformed,
  unsupported, wrong-service, bad-account, and missing-resource rejection. All
  required checks pass (101 tests total across workspaces).
- New dependencies: none.
- Golden files: none.

### Task 4.5 — Safe profile discovery

- Summary: Added an injected AWS config parser that lists sorted profile names,
  regions, safe kinds, and unsupported IAM Identity Center status. It reports
  whether environment credentials are active while stripping all credential,
  role, source-profile, and process values. Missing config yields an empty safe
  catalog.
- Files: `backend/src/aws/profiles.ts` and adjacent tests,
  `fixtures/aws/config/config`.
- Tests: sorted metadata, role/SSO classification, sensitive-field stripping,
  environment state without values, missing config, non-missing read errors,
  and injected default path. All required checks pass (107 tests total across
  workspaces).
- New dependencies: none.
- Golden files: none.

### Task 4.6 — Region catalog and saved-target store

- Summary: Added a pure region catalog that filters SDK global pseudo-regions,
  merges/deduplicates endpoint-override regions, and sorts deterministically.
  Added a strict saved-target schema/store at the decided path with atomic temp
  write/rename and no external-ID or credential fields.
- Files: `backend/src/aws/regions.ts`, `backend/src/targets/targetStore.ts` and
  adjacent tests, `fixtures/config/targets.{valid,invalid}.json`.
- Tests: all four SDK partitions, endpoint-only merge/no-client behavior,
  fixture validation, target round trip/missing file, secret-shaped and
  duplicate rejection, interrupted rename preserving the old file, and default
  path injection. All required checks pass (119 tests total across workspaces).
- New dependencies: none.
- Golden files: none.

### Task 5.1 — Localhost server and one-time bootstrap

- Summary: Added a Fastify application/launcher bound by configuration to
  `127.0.0.1:0`, one-time bootstrap-token exchange, opaque in-memory sessions,
  `HttpOnly; SameSite=Strict` cookie authentication for APIs, no CORS, and an
  injectable browser opener. Tokens are absent from response bodies and logs.
- Files: `backend/src/server/{app,bootstrap,session,start}.ts`, server tests,
  backend entry point, backend/root dependency manifests.
- Tests: distinct token creation, one-time bootstrap invalidation, strict cookie
  attributes, missing/invalid/valid session behavior, no CORS header, and exact
  loopback/random-port listen options. All required checks pass (123 tests total
  across workspaces).
- New dependencies: Fastify supplies the required local server; `@fastify/cookie`
  provides standards-based cookie parsing/serialization; `open` launches the
  one-time bootstrap URL. `light-my-request@6.6.0` is pinned as a test-only
  compatibility dependency because the newer transitive version requires a
  Node 22-only ESM cookie package, conflicting with the specified Node 20+
  baseline. All packages are installed locally and require no runtime download.
- Golden files: none.

### Task 5.2 — BLOCKED: Host and Origin policy

- Summary: Implemented the request-policy module and server hook, but reverted
  all implementation changes after the required three unsuccessful full-check
  attempts. The last attempt passed typecheck and lint; two server integration
  tests returned 403 because the default HTTP port was canonicalized out of the
  configured origin while the injected Host retained it.
- Files: only `docs/plan-m1.md` and this progress log retain the blocked status;
  all Task 5.2 source/test changes were discarded.
- Tests: the proposed policy unit suite passed. Existing server integration
  tests failed at bootstrap and cookie-auth requests, so Task 5.2 is not done.
- New dependencies: none.
- Golden files: none.

### Task 7.1 — BLOCKED: EC2 fixture mock harness

- Summary: Built the two-region scrubbed fixture set and an isolated
  `aws-sdk-client-mock` replay harness, then reverted the task after three
  unsuccessful full-check attempts. The final attempt passed typecheck and
  lint, but the empty response included the mock's synthetic `$metadata` and
  the identifier audit regex classified one fixture string too broadly.
- Files: only `docs/plan-m1.md` and this progress log retain the blocked status;
  all Task 7.1 source, fixtures, dependency, allowlist, and policy changes were
  discarded.
- Tests: pagination/network-fallback behavior passed; two assertions in the new
  suite failed, so Task 7.1 is not done.
- New dependencies: none retained.
- Golden files: none.

### Task 8.1 — BLOCKED: deterministic containment graph

- Summary: Implemented deterministic Region/VPC/AZ/subnet containment, shared
  dangling-reference validation, and a minimal golden graph, then reverted the
  task after the mandated third unsuccessful full-check run. Typecheck passed;
  lint reported one unused type import and one unused destructured binding.
- Files: only `docs/plan-m1.md` and this progress log retain the blocked status;
  all Task 8.1 source, schema, workspace-wiring, decision, and golden changes
  were discarded.
- Tests: the new tests were not reached in the final run because lint failed,
  so Task 8.1 is not done.
- New dependencies: none.
- Golden files: the proposed minimal graph golden was discarded with the task.

### Task 9.1 — BLOCKED: atomic scan cache

- Summary: Implemented validated secret-free cache writes, atomic temp-file
  rename, last-five retention, per-account/region-set paths, and per-key
  in-memory locking, then reverted after the third unsuccessful full-check run.
- Files: only `docs/plan-m1.md` and this progress log retain the blocked status;
  all Task 9.1 cache, test, package, lockfile, and Jest wiring changes were
  discarded.
- Tests: typecheck and lint passed. Round-trip, retention, separation,
  interruption, validation, and secret-rejection tests passed; the concurrency
  test observed zero writes at its early checkpoint instead of two.
- New dependencies: none.
- Golden files: none.

### Task 10.1 — Offline Calcite application shell

- Summary: Replaced the frontend placeholder with a Calcite shell containing
  accessible application/header/action/main landmarks, loading and error
  surfaces, and Calcite-token light/dark styling. Added a deterministic
  prebuild/predev copy step and configured Calcite to load assets only from
  `/assets/calcite/`. The production Vite build completed with the copied local
  assets and no runtime CDN dependency.
- Files: frontend app, styles, Calcite path/configuration, Calcite boundary
  mocks, asset-copy script, main entry, Jest/package configuration, root
  lockfile, `.gitignore`, and this plan/progress documentation.
- Tests: shell/landmark rendering, loading/error surfaces, local asset path,
  and remote-reference rejection. All required checks pass (127 tests total
  across workspaces); the frontend production build also passes.
- New dependencies: `@esri/calcite-components-react` supplies the required
  React UI components; `@esri/calcite-components` supplies the component
  runtime, CSS, icons, fonts, and localization assets copied into the local
  build. Both are installed locally and require no runtime download.
- Golden files: none.

### Task 11.1 — Deterministic ELK layout adapter

- Summary: Added a pure adapter that sorts the shared graph, constructs nested
  ELK hierarchy, applies fixed layered-layout options and explicit dimensions,
  and returns ID-sorted geometry rounded to two decimal places. The ELK call is
  injectable for deterministic tests and contains no clock, viewport, seed, or
  input iteration-order dependency.
- Files: `frontend/src/diagram/layout.ts` and adjacent tests, the minimal layout
  golden, frontend/shared workspace package exports, frontend Jest mapping,
  lockfile, and plan/progress documentation.
- Tests: golden layout, Region > VPC > AZ > subnet nesting, fixed ELK options,
  shuffled-input equivalence, and finite positive container bounds. All
  required checks pass (131 tests total across workspaces); the frontend
  production build also passes.
- New dependencies: ELK.js supplies the required deterministic hierarchical
  layout engine. The frontend also declares the existing shared workspace as an
  internal dependency so it consumes the canonical graph model.
- Golden files: added `fixtures/golden/minimal-network-layout.json` as the
  intentional deterministic baseline for the minimal GovCloud containment
  fixture.

### Task 5.2 — Host and Origin policy (unblocked)

- Summary: Added a pure request policy that compares every request's Host with
  the authority the server actually bound (`127.0.0.1:<port>` from
  `server.address()`), so no default-port canonicalization is involved. It
  validates authority syntax, fails closed before binding, rejects duplicate
  Host headers, and for `/api/*` (and non-GET requests) requires an exact
  `http://` Origin or `Sec-Fetch-Site: same-origin`; a present Origin that
  mismatches, or cross-site Fetch Metadata, is rejected. The policy runs in the
  `onRequest` hook before the cookie check and all route handlers. The launcher
  now passes a copy of the listen options (Fastify mutated the shared constant).
- Files: `backend/src/server/requestPolicy.ts`, `requestPolicy.test.ts`,
  `app.ts`, `app.test.ts`, `start.ts`.
- Tests: authority parsing/malformed cases; foreign Host, deceptive suffix,
  localhost alias, wrong/missing port, malformed Host; foreign Origin, wrong
  scheme, wrong/default port, `null` Origin; static GET without Origin; API with
  exact Origin; API with same-origin Fetch Metadata; API with neither; bootstrap
  with foreign Host leaves the token unused; unbound app fails closed. Server
  integration tests now listen on 127.0.0.1:0 and inject explicit Host/Origin
  with the session port. 183 tests pass across workspaces.
- New dependencies: none.
- Golden files: none.

### Task 7.1 — EC2 fixture mock harness (unblocked)

- Summary: Added scrubbed EC2 fixtures for `us-gov-west-1` (two VPCs, four
  subnets across two AZs, main/explicit route tables with local, NAT, IGW,
  prefix-list, propagated VGW, ENI, and blackhole instance routes, an IGW, a NAT
  gateway, gateway and interface endpoints; VPCs, subnets, route tables, and
  endpoints span two pages) and an all-empty `us-gov-east-1`. The harness
  validates fixture files with Zod, replays pages by `NextToken` per client
  region through `aws-sdk-client-mock`, rejects unmocked commands and unknown
  regions, and builds clients with static placeholder credentials and a request
  handler that always rejects, so nothing can reach the network or the default
  credential chain. Tests assert on response payloads (stripping `$metadata`),
  and the scrubbing audit only flags real AWS ID shapes (known prefix + 8 or 17
  hex chars), non-synthetic 12-digit account IDs, non-RFC 5737 IPv4 addresses,
  access-key values, and credential-shaped keys.
- Files: `backend/src/collectors/test/ec2Mock.ts`, `ec2Mock.test.ts`,
  `fixtures/aws/ec2/us-gov-west-1/*.json`, `fixtures/aws/ec2/us-gov-east-1/empty.json`,
  `backend/src/aws/allowedCommands.ts` (+ test expectation),
  `backend/policies/least-privilege.json`, `backend/package.json`, lockfile.
- Tests: paginated replay, every operation's pages in order, empty region,
  unknown-region rejection, no network/default credentials without the mock,
  token-chain unit tests, fixture audit over every EC2 fixture, and positive and
  negative audit cases. 209 tests pass across workspaces.
- New dependencies: `@aws-sdk/client-ec2` (the SDK v3 client the EC2 collector
  needs, pinned to the installed SDK release); `aws-sdk-client-mock` (dev only;
  isolated SDK v3 collector tests required by AGENTS.md). Both work offline.
- Allowlist: added read-only `ec2:DescribeVpcs`, `DescribeSubnets`,
  `DescribeRouteTables`, `DescribeInternetGateways`, `DescribeNatGateways`,
  `DescribeVpcEndpoints` to the allowlist and least-privilege policy.
- Golden files: none.

### Task 8.1 — Deterministic containment graph (unblocked)

- Summary: Same design as the reverted attempt. `buildNetworkGraph` merges
  collector results, creates `region:<partition>:<region>` containers for every
  selected/observed region, synthesizes `az:<partition>:<az>:<vpc-id>`
  containers under each VPC, moves subnets into them, places unparented
  resources under their Region, and keeps multi-AZ/VPC-level resources at the
  collector-assigned parent. Nodes, attachments, tags, edges, and warnings are
  sorted by code-unit comparison and the graph is validated by the shared
  `graphSchema`, which now also rejects dangling parent, attachment, and edge
  references. Lint issues from the earlier attempt avoided (no unused bindings).
- Files: `backend/src/graph/buildNetworkGraph.ts`, `buildNetworkGraph.test.ts`,
  `shared/src/schema/scan.ts`, `scan.test.ts`,
  `fixtures/golden/minimal-network-graph.json`, `backend/package.json`
  (internal `@aws-diagrammer/shared` dependency), `backend/jest.config.cjs`
  (shared source mapping), lockfile.
- Tests: golden comparison (byte-exact) that also equals the minimal scan
  fixture's graph; Region > VPC > AZ > subnet placement across two VPCs/AZs;
  VPC-level IGW/endpoint and subnet-level NAT placement with sorted
  attachments; empty selected region; byte-equivalent JSON from shuffled and
  split collector input; duplicate IDs and dangling parent/edge references
  rejected. Shared schema test for dangling references. 217 tests pass.
- New dependencies: none external (backend now declares the internal shared
  workspace so it consumes the canonical graph model).
- Golden files: added `fixtures/golden/minimal-network-graph.json`
  (intentional new baseline; identical content to the minimal scan fixture's
  graph, ordered by node ID).

### Task 9.1 — Atomic scan cache (unblocked)

- Summary: `createScanCache` (closure state, injected root/file system/ID
  factory) validates each scan with `scanSchema`, refuses credential-shaped keys
  or access-key values anywhere in it, writes to
  `<root>/<accountId>/<sorted regions joined by +>/<UTC yyyymmddThhmmssmmmZ>--<scanId>.json`
  through a temp file + rename, removes the temp file on failure, and prunes
  the key's directory to the newest five. Writes are serialized by a per-key
  promise chain that survives failed writes; different keys run concurrently.
  Production root defaults to `~/.aws-diagrammer/cache` only when none is
  injected. Also added `/dist/` to Jest's ignored test paths (a backend build
  had made Jest pick up compiled test copies).
- Files: `backend/src/cache/scanCache.ts`, `scanCache.test.ts`, `jest.preset.cjs`.
- Tests: region-set key and file-name helpers; default root; round trip in a
  `mkdtemp` directory; newest-five retention from shuffled timestamps with no
  leftover temp files; account and region-set separation; concurrency
  synchronized with explicit deferred `entered`/`release` barriers in the
  injected write hook (first same-key write blocks the second while another key
  enters; the second enters only after the first exits; repeated 5 runs green);
  lock recovery after a failed write; interrupted rename leaves the previous
  cache intact; invalid scan rejected before any write; credential-shaped
  content refused; written JSON audited. 229 tests pass across workspaces.
- New dependencies: none.
- Golden files: none.

### Task 5.3 — Serve the built frontend from the same origin

- Summary: `createApp` takes an optional `staticRoot`; when set it registers
  `@fastify/static` for `frontend/dist` (dotfiles denied) behind the existing
  Host/Origin and session hooks, and a not-found handler that returns the SPA
  shell only for extension-less `GET`/`HEAD` client routes, never for `/api/*`
  or missing assets. The launcher passes `defaultStaticRoot`. `npm start` now
  runs `scripts/start.mjs`, which rebuilds (shared, backend, frontend in that
  order) only when an output is missing or older than its inputs, then starts
  the backend. Root `build` now runs workspaces in dependency order. The SPA
  shell is read directly instead of `reply.sendFile`, because Fastify is
  installed only under `backend/node_modules` and the plugin's type
  augmentation cannot reach it.
- Files: `backend/src/server/static.ts`, `static.test.ts`, `startScript.test.ts`,
  `app.ts`, `start.ts`, `scripts/start.mjs`, root and backend `package.json`,
  lockfile.
- Tests: index and asset served; SPA shell for a client route with a query
  string; 404 for a missing asset; unknown `/api/*` gets 401 JSON, not the
  shell; Host policy precedes static files; five traversal/dotfile URLs
  rejected; default root resolves to `frontend/dist`; source `index.html` has
  no remote URL; build-if-needed staleness logic and build order. Verified a
  full `npm run build`, then nothing stale, and the built server served `/`
  and a client route from 127.0.0.1 on a random port (browser launch not
  exercised). 244 tests pass.
- New dependencies: `@fastify/static@8.3.0` serves the prebuilt local frontend
  from the protected localhost origin; works offline.
- Golden files: none.

### Task 6.1 — Identity service and `GET /api/identity`

- Summary: `confirmIdentity` resolves the requested credential source (existing
  resolver; role ARN and external ID passed only there), builds partition-aware
  STS config (override found by region before the partition is known, decision
  B4), validates `GetCallerIdentity` output with Zod, derives the partition from
  the ARN, and makes a best-effort `ListAccountAliases` call whose failure,
  emptiness, or malformed output omits the alias silently. All other failures
  become a sanitized `IdentityConfirmationError`. The authenticated route
  validates query input and the `X-AWS-External-Id` header (decision B3,
  provisional) and maps failures to HTTP 502 with a fixed message. The launcher
  wires the real service; nothing is persisted.
- Files: `backend/src/aws/identity.ts`, `identity.test.ts`,
  `backend/src/server/routes/identity.ts`, `identity.test.ts`,
  `backend/src/aws/endpoints.ts` (+ test), `clientConfig.ts` (+ test),
  `backend/src/server/app.ts`, `start.ts`, `fixtures/aws/sts/get-caller-identity.json`,
  `fixtures/aws/iam/list-account-aliases.json`, `docs/DECISIONS.md`,
  `backend/package.json`, lockfile.
- Tests: identity, partition, alias, client regions, and STS override from
  fixtures; role ARN/external ID routing; alias omitted when denied, empty, or
  malformed; malformed STS output (missing/malformed account, unsupported
  partition, malformed ARN) rejected; STS and credential failures sanitized;
  no credential fields in the result. Route: valid request, invalid query
  inputs, malformed external ID, cookie/Host/Origin enforcement before the
  service runs, sanitized 502. Region-only override lookup tests. 265 tests pass.
- New dependencies: `@aws-sdk/client-iam` (read-only `ListAccountAliases` for
  the confirmation screen; same SDK release as the other clients).
  `GetCallerIdentity` and `ListAccountAliases` were already allowlisted and in
  the least-privilege policy.
- Golden files: none.

### Task 6.2 — Safe profile metadata, regions, and saved targets API

- Summary: Added authenticated `GET /api/profiles` (sanitized, strict DTO;
  unsupported IAM Identity Center profiles stay visible with a reason; with
  environment credentials only the boolean state is returned and selection is
  disabled), `GET /api/regions?partition=` (SDK partition metadata plus
  endpoint-override regions, no AWS call), and `GET`/`PUT /api/targets`
  (strict label/profile/optional role ARN; external IDs and credential fields
  rejected). Failures return fixed messages. Added `loadSdkPartitionMetadata`,
  which reads the SDK's bundled partition table as validated JSON, and a shared
  `startAuthenticatedApp` test helper. Shapes logged as decision B5
  (provisional).
- Files: `backend/src/server/routes/profiles.ts`, `profiles.test.ts`,
  `targets.ts`, `targets.test.ts`, `backend/src/server/test/authenticatedApp.ts`,
  `backend/src/aws/regions.ts` (+ test), `app.ts`, `start.ts`, `docs/DECISIONS.md`.
- Tests: fixture profile DTO with no credential/process/SSO fields; environment
  credentials state; unexpected catalog fields dropped; sanitized parse error;
  override-only region merged with zero STS/EC2 calls; invalid region input;
  target list/save round trip through a temp file; external ID, credential
  field, malformed role ARN, missing profile, and extra body fields rejected
  with nothing persisted; cookie/Host/Origin enforcement on every route;
  sanitized store errors; real SDK metadata loader and malformed-format cases.
  285 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 7.2 — Collect VPCs and subnets

- Summary: Added the single EC2 collector (`ec2Collector` declares service,
  regional scope, and IAM actions) with pure `normalizeVpc`/`normalizeSubnet`
  functions. Paginated responses are validated with Zod; node IDs are ARNs
  (subnet ARN from the response when present), subnets point to their VPC
  node, AZ and CIDR/state attributes are kept, names fall back to the
  resource ID, and tag-read state follows decision B6. Each operation's
  failure becomes a sanitized warning; one region's failure never rejects the
  others.
- Files: `backend/src/collectors/ec2.ts`, `ec2.test.ts`, `docs/DECISIONS.md`.
- Tests: stable IDs/parents from paginated fixtures; AZ, CIDR, Name fallback,
  known/unknown tag state; ARN construction without `SubnetArn`; empty region;
  AccessDenied, UnauthorizedOperation, RequestLimitExceeded,
  ThrottlingException, and generic failures as warnings with no raw message;
  VPCs kept when subnets are denied; malformed response; subnets with a missing
  VPC dropped and reported; failed region isolated; declared IAM actions and
  regions match the invoked commands and the allowlist. 299 tests pass.
- New dependencies: none (DescribeVpcs/DescribeSubnets were allowlisted in 7.1).
- Golden files: none.

### Task 7.3 — Route tables, IGWs, and NAT gateways

- Summary: Added pure `ec2Routes.ts` (schemas, `routeTarget`,
  `routeDestination`, `routeTableForSubnet`, `normalizeRouteNetwork`) and moved
  shared EC2 helpers to `ec2Common.ts`. The EC2 collector now also pages route
  tables, IGWs, and NAT gateways in parallel. IGWs sit in their VPC, NAT
  gateways in their subnet, route tables in their VPC (with `main`,
  `propagatingVgws`, and `blackholeRoutes` attributes). Each subnet uses its
  explicit association or its VPC's main table; edges run subnet → target with
  the CIDR or prefix-list ID as label. `local` routes are omitted, propagated
  routes included, blackhole routes kept as attributes plus a `route-blackhole`
  warning, and out-of-inventory targets become stubs (decision B7). Partial
  failures add warnings and keep the rest.
- Files: `backend/src/collectors/ec2Routes.ts`, `ec2Routes.test.ts`,
  `ec2Common.ts`, `ec2.ts`, `ec2.test.ts` (7.2 assertions narrowed to VPC/subnet
  nodes now that the collector returns more), `docs/DECISIONS.md`.
- Tests: explicit/main/disassociated association mapping; IGW and NAT edges
  with CIDR labels; local routes omitted; propagated VGW route included;
  blackhole kept in attributes and warnings with no edge or stub; prefix-list
  label; ENI/VGW/instance stubs; IGW/NAT/route-table placement; gateway-denied
  fallback to stubs; route-table-denied partial result; every edge resolves and
  the built graph validates; identical output from reversed, repaginated
  input. 312 tests pass.
- New dependencies: none (all three Describe actions were allowlisted in 7.1).
- Golden files: none.

### Task 7.4 — VPC endpoints and endpoint routes

- Summary: Added pure `ec2Endpoints.ts` and wired `DescribeVpcEndpoints` into
  the EC2 collector (now declaring all six Describe actions). Gateway endpoints
  get subnet → endpoint `endpoint` edges labelled with the prefix list;
  interface endpoints are placed per decision B8 with deduplicated, sorted
  attachments and endpoint → subnet `subnet-attachment` edges. Denied discovery
  warns and endpoint routes fall back to stubs.
- Files: `backend/src/collectors/ec2Endpoints.ts`, `ec2Endpoints.test.ts`,
  `ec2.ts`, `ec2Routes.test.ts` (route-denied assertion now ignores
  route-table-independent attachment edges), `docs/DECISIONS.md`.
- Tests: gateway/interface normalization; edge kinds and directions; a
  multi-subnet endpoint appears once at VPC level in the built graph;
  single-subnet placement with duplicate subnet IDs; denied discovery warning,
  stubs, and a valid graph; the single collector returns every M1 network type.
  318 tests pass.
- New dependencies: none.
- Golden files: none.

### Task 9.2 — Read the latest cached scan through the API

- Summary: Added `readLatestValidScan` (validates newest-first, quarantines
  corrupt or credential-shaped files with a `.corrupt` suffix, returns
  warnings) and `listScanSummaries` to the cache, and authenticated
  `GET /api/scans/latest` and `GET /api/scans` routes with strict
  account/region-set query validation (decision B9). Wired the default cache
  into the launcher.
- Files: `backend/src/server/routes/scans.ts`, `scans.test.ts`,
  `backend/src/cache/scanCache.ts` (+ test), `app.ts`, `start.ts`,
  `docs/DECISIONS.md`.
- Tests: latest scan per account and normalized (deduplicated, reordered)
  region set; miss as HTTP 200; five invalid query forms; corrupt JSON and a
  schema-valid scan carrying `SecretAccessKey` are quarantined, never returned
  or deleted; token/Host/Origin enforcement; summaries newest first; direct
  cache quarantine/miss/summary test. Reads use only the file system. 329 tests
  pass.
- New dependencies: none.
- Golden files: none.

### Task 9.3 — Orchestrate and expose a Milestone 1 scan

- Summary: Added `createScanJobs` (closure state): per-target duplicate
  detection, identity re-confirmation with account check, bounded parallel
  regional collection (`mapWithConcurrency`, default cap 8), per-region
  progress and accumulated warnings, containment graph building, and a cache
  write through the 9.1 per-key lock. `ec2RegionCollectorFactory` resolves
  credentials once per job and builds partition-aware, adaptive-retry EC2
  clients per region. Added `POST /api/scans` and `GET /api/scans/:jobId`
  (decision B10) and wired everything into the launcher, reading the app
  version from `backend/package.json`.
- Files: `backend/src/scan/runScan.ts`, `runScan.test.ts`,
  `backend/src/server/routes/runScan.ts`, `runScan.test.ts`, `app.ts`,
  `start.ts`, `docs/DECISIONS.md`.
- Tests: concurrency cap and ordering (deferred barriers); two fixture regions
  end to end through mocked EC2 with cap 1 and adaptive retry, cached and
  readable; partial graph cached when one region fails; account mismatch
  fails before collection and writes nothing; queued → running → completed
  with per-region progress; 409 duplicate across reordered regions and
  release after completion; no external ID, keys, profile, or role in job
  JSON, cached file, or captured stdout/stderr. Routes: 202 + polling, 409,
  seven invalid bodies, job ID validation/unknown job, no cancellation route,
  token/Host/Origin. 348 tests pass; backend build passes.
- New dependencies: none.
- Golden files: none.

### Task 10.2 — Profile/account controls and identity confirmation

- Summary: Added a Zod-validated same-origin API client (identity values in
  the query, external ID only in the `X-AWS-External-Id` header, fixed server
  error text surfaced). `AccountForm` (Calcite select/input/button/notice)
  loads profiles and saved targets, shows "Using environment credentials" and
  disables the profile picker when active, lists unsupported profiles disabled
  with their reason, fills profile/role from a saved target, saves targets with
  label/profile/role only, and checks identity. `IdentityConfirm` is a Calcite
  dialog showing account ID, optional alias, principal ARN, and partition, with
  focus moved to the confirm action (or cancel on an account mismatch). App
  shows the form until confirmation and the confirmed account in the header.
  Extended the Calcite test mocks; added a small `eventValue` helper.
- Files: `frontend/src/api/client.ts`, `client.test.ts`,
  `frontend/src/features/account/AccountForm.tsx`, `AccountForm.test.tsx`,
  `IdentityConfirm.tsx`, `IdentityConfirm.test.tsx`,
  `frontend/src/calciteEvents.ts`, `frontend/src/test/calciteMock.tsx`,
  `App.tsx`, `main.tsx`, `frontend/package.json`, lockfile, `docs/DECISIONS.md`.
- Tests: client query/header separation, empty optional values, profiles and
  target save, sanitized errors, malformed/unreachable responses; form
  default-chain and named-profile submits, unsupported profiles, environment
  credentials, saved-target load/save without external ID, assume-role values
  sent but no storage writes, accessible sanitized errors, confirmation
  hand-off, region/account-ID validation; dialog details, omitted alias, focus,
  mismatch blocking, buttons. 367 tests pass; frontend production build passes.
- New dependencies: none new to the repository; the frontend now declares
  `zod` (already used by shared) for response validation.
- Golden files: none.

### Task 10.3 — Region selection, scan action, and scan-age header

- Summary: Extended the API client with regions, scan start (202/409 →
  `duplicate`), job polling, and latest-scan reads, all Zod-validated.
  `ScanControls` lists regions for the confirmed partition as Calcite
  checkboxes (override-only regions included, no discovery call), initializes
  from the stored account preference or the profile/identity region, persists
  only region names per account ID, reloads the cached scan when the region set
  changes, starts a scan, polls by job ID (following a duplicate's existing
  job), and renders per-region progress, coverage warnings, and sanitized
  failures without hiding a partial graph. `ScanAge` renders fresh/aged/missing
  states from the cached timestamp and an injected clock. App shows both after
  identity confirmation (decision B12).
- Files: `frontend/src/features/scan/ScanControls.tsx`, `ScanControls.test.tsx`,
  `ScanAge.tsx`, `ScanAge.test.tsx`, `regionPreferences.ts`,
  `regionPreferences.test.ts`, `frontend/src/api/client.ts`, `client.test.ts`,
  `features/account/AccountForm.tsx` (+ test; narrowed client type),
  `frontend/src/test/calciteMock.tsx`, `App.tsx`, `App.test.tsx`,
  `docs/DECISIONS.md`.
- Tests: default region and multi-select; override-only region with a single
  partition-catalog request; account-keyed persistence/reload without
  credential or profile data; scan disabled until confirmation and a region;
  job start, polling, progress, warnings, cache reload; duplicate 409 follows
  the existing job; warnings with a partial graph; failed job error; age
  states with a fixed clock; corrupt/blocked storage; client scan methods;
  App header updates after the cache loads. 392 tests pass; frontend build
  passes.
- New dependencies: none.
- Golden files: none.

### Task 11.2 — React Flow nested groups with canvas controls

- Summary: Added `scripts/copy-aws-icons.mjs` (`npm run copy:aws-icons -w
  frontend`), which copies 15 icons from the vendored 07312026 package (Group
  icons for Region/VPC/public and private subnets, Resource icons for route
  table, IGW, NAT, endpoints, ENI, VGW, peering, carrier gateway, router, EC2
  instance, and the Transit Gateway Service icon) into
  `frontend/public/assets/aws/` with a `manifest.json`; the vendor folder is
  git-ignored and never read at runtime. Added `awsIcons.ts` (type → local
  icon URL), `flowModel.ts` (graph + ELK geometry → parent-first React Flow
  nodes and arrowed, labelled edges), `ContainerNode`/`ResourceNode`, and
  `ArchitectureCanvas` (layout loader, error state, React Flow with zoom
  controls, background, and a Calcite "Fit to screen" button). App renders the
  canvas from the loaded cached scan. Decisions B13 (provisional).
- Files: `frontend/scripts/copy-aws-icons.mjs`,
  `frontend/public/assets/aws/*.svg` + `manifest.json`,
  `frontend/src/diagram/awsIcons.ts`, `flowModel.ts`, `ArchitectureCanvas.tsx`,
  `ArchitectureCanvas.test.tsx`, `nodes/ContainerNode.tsx`,
  `nodes/ResourceNode.tsx`, `frontend/src/test/reactFlowEnvironment.ts`,
  `App.tsx`, `main.tsx`, `styles.css`, `frontend/jest.config.cjs`,
  `frontend/package.json`, lockfile, `docs/plan-m1.md` (icon release text),
  `docs/DECISIONS.md`.
- Tests: parent IDs and deterministic positions/dimensions, order-independent
  mapping; edge direction, label, arrowhead; every M1 node type resolves to a
  bundled icon listed in the 07312026 manifest and present on disk, never a
  remote URL; bundled SVGs carry only XML namespace URIs; nested Region, VPC,
  AZ, subnet groups render from the golden graph; zoom and fit controls with
  fit view invoked; keyboard-focusable nodes with accessible names; rendering
  with `fetch` blocked makes no requests and uses only `/assets/aws/` images;
  layout failure alert. 402 tests pass; full `npm run build` passes.
- New dependencies: `@xyflow/react@12.12.0` (React Flow) supplies nested
  group rendering and canvas interactions required by the spec; bundled by
  Vite, works offline.
- Golden files: none changed (tests reuse the 8.1 graph golden).
- Note for review: the production bundle contains literal URL strings from
  dependencies (`js.arcgis.com` from Calcite, present since 10.1;
  `reactflow.dev` from a React Flow error message; `eclipse.org` from ELK).
  None is fetched at runtime by app code, but a repository URL scan should
  allow-list them.

### Post-run fix — app failed to start in the browser (2026-10-21)

- Summary: The first real browser run showed a blank page. Four causes, all
  invisible to the Jest mocks: (1) the `elkjs` package root optionally requires
  `web-worker`, which Vite left as an unresolvable bare import, so the bundle
  failed to load; the layout now imports `elkjs/lib/elk.bundled.js`. (2) The
  default ELK runner called `terminateWorker()`, which throws with the bundled
  build; it is removed. (3) Calcite 5 registers only components whose modules
  are imported, so `calcite-navigation` was undefined; `calciteComponents.ts`
  now imports every component used. (4) Calcite requests
  `<assetPath>assets/...`, but assets were copied one level too high, so
  translations and icons returned 404; the copy script now writes to
  `public/assets/calcite/assets`. The header content is now in the
  navigation's `content-start` slot, so it is visible.
- Files: `frontend/src/diagram/layout.ts` (+ test), `frontend/src/calciteComponents.ts`
  (+ test), `frontend/src/main.tsx`, `frontend/src/App.tsx` (+ test),
  `frontend/scripts/copy-calcite-assets.mjs`.
- Tests: real bundled ELK layout run; ELK import path guard; every rendered
  Calcite component registered and loaded before render; copy destination
  matches the asset path. Verified in a browser against the built server with
  an isolated home directory: no console errors, all assets served locally,
  account form and header render. Identity check and canvas were not exercised
  in the browser (no live AWS from the agent).
