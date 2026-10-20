# Milestone 1 Plan — Skeleton

Date: 2026-10-20

## Goal and boundaries

Deliver the smallest end-to-end, read-only skeleton that can resolve an AWS
identity, scan VPC networking from one or more selected regions, cache the
normalized graph, and render deterministic nested Region > VPC > AZ > subnet
groups. The backend remains localhost-only and all automated tests use scrubbed
fixtures—never live AWS.

This plan intentionally excludes later-milestone inventory, subsystem views,
tag compliance, exports, layout pinning, the fixture recorder, and Playwright
flows. Each numbered task below is one change, is scoped to less than one hour,
and must stop after its own definition of done.

## Rules for every task

- Read `AGENTS.md` and `docs/SPEC.md` before starting the task.
- Do only the named task; do not begin the next task in the same change.
- Use strict TypeScript and no `any`.
- Do not contact AWS or read the developer's AWS configuration in tests.
- Add no AWS command unless it is read-only and listed in
  `backend/src/aws/allowedCommands.ts` before use by a collector.
- Use scrubbed data under `fixtures/` for AWS-facing tests.
- Run `npm run typecheck`, `npm run lint`, and `npm test` before finishing.
- Record any spec deviation or new product decision in `docs/DECISIONS.md` in
  the same change.
- In the task summary, give a one-line justification for every newly added npm
  package and state which files and tests changed.

## Build plan

### 1. Workspace and test scaffold

#### [x] Task 1.1 — Create the npm workspace and strict TypeScript skeleton (45 min)

Set up the root workspace and the `backend`, `frontend`, and `shared` packages.
Keep all required root commands present from the first change. At this stage,
`start` and `dev` may invoke small checked-in placeholder entry points. The
`test:e2e` script must only print `not implemented until Milestone 6`; do not
install or configure Playwright in Milestone 1. Later tasks replace placeholders
without renaming the scripts.

Files to create:

- `package.json`
- `package-lock.json`
- `tsconfig.base.json`
- `eslint.config.js`
- `.gitignore`
- `backend/package.json`
- `backend/tsconfig.json`
- `backend/src/index.ts`
- `frontend/package.json`
- `frontend/tsconfig.json`
- `frontend/tsconfig.node.json`
- `frontend/src/main.tsx`
- `frontend/index.html`
- `shared/package.json`
- `shared/tsconfig.json`
- `shared/src/index.ts`

Tests to add:

- None in this configuration-only task; Task 1.2 proves the test runner in all
  three workspaces.

Acceptance:

- npm recognizes all three workspaces.
- `npm run typecheck` and `npm run lint` succeed.
- Root scripts named `start`, `dev`, `test`, `test:e2e`, `lint`, and
  `typecheck` exist.
- `npm run test:e2e` prints exactly `not implemented until Milestone 6` and does
  not invoke Playwright.

Dependency justification to report: TypeScript and ESLint provide the required
strict compilation and linting; React/Vite, Fastify, Zod, and their type/runtime
packages establish the stack mandated by the spec. Add only packages actually
used by this task.

#### [x] Task 1.2 — Configure Jest with ts-jest in ESM mode (35 min)

Add a shared Jest preset and per-workspace environments. Backend and shared use
Node; frontend uses jsdom and React Testing Library. Prove root `npm test` runs
all workspaces.

Files to create:

- `jest.preset.cjs`
- `backend/jest.config.cjs`
- `backend/src/smoke.test.ts`
- `frontend/jest.config.cjs`
- `frontend/src/smoke.test.tsx`
- `frontend/src/test/setup.ts`
- `shared/jest.config.cjs`
- `shared/src/smoke.test.ts`

Tests to add:

- One trivial passing test in each workspace.
- One frontend render assertion using React Testing Library.

Acceptance:

- Jest executes TypeScript as ESM through `ts-jest` in every workspace.
- `npm test` reports tests from backend, frontend, and shared.

Dependency justification to report: Jest, ts-jest, jsdom, and React Testing
Library implement the test stack required by the spec.

### 2. AWS command allowlist

#### [x] Task 2.1 — Add the command allowlist and backend import guard (45 min)

Create a typed allowlist containing only the read-only SDK v3 command imports
needed by Milestone 1. The guard must recursively inspect every TypeScript file
under `backend/src`, including STS and IAM calls in `backend/src/aws`, handle
aliased/named imports, and fail for an SDK command import that is absent from
the allowlist. It must also reject a mutating command name even if someone
accidentally adds it to the list. The initial least-privilege policy must include
`sts:GetCallerIdentity` and `iam:ListAccountAliases` and remain synchronized
with allowed calls as later collectors are added.

Files to create:

- `backend/src/aws/allowedCommands.ts`
- `backend/src/aws/allowedCommands.test.ts`
- `backend/src/collectors/.gitkeep`
- `backend/test/fixtures/allowed-import.ts.txt`
- `backend/test/fixtures/disallowed-import.ts.txt`
- `backend/policies/least-privilege.json`

Tests to add:

- Accept an allowed read-only command import.
- Reject an unlisted command, including an aliased import.
- Reject representative mutating prefixes (`Create`, `Update`, `Put`,
  `Delete`, `Modify`, `Attach`, `Detach`, `Start`, `Stop`, `Tag`, `Untag`).
- Scan all of the real `backend/src` tree so future violations fail the build.
- Verify every AWS SDK command imported anywhere under `backend/src` is listed.
- Verify the least-privilege policy contains `sts:GetCallerIdentity` and
  `iam:ListAccountAliases` and no write action.

Acceptance:

- The test is filesystem-path independent and passes on Windows, macOS, and
  Linux.
- No production code invokes AWS.

### 3. Shared schemas

#### [x] Task 3.1 — Define Node and Edge schemas (45 min)

Model resource nodes, synthetic containment nodes, tag-read state, attachments,
type-specific attributes, and the Milestone 1 edge kinds without weakening
strict typing. Export inferred TypeScript types from the same schemas.

Files to create:

- `shared/src/schema/node.ts`
- `shared/src/schema/edge.ts`
- `shared/src/schema/node.test.ts`
- `shared/src/schema/edge.test.ts`

Files to update:

- `shared/src/index.ts`

Tests to add:

- Parse minimal and fully populated valid nodes.
- Reject malformed IDs, missing required fields, and invalid tag-read state.
- Parse every v1 edge kind and origin.
- Reject invalid endpoints, kinds, and origins.

Acceptance:

- Backend and frontend can import both schemas and inferred types from
  `shared`.

#### [x] Task 3.2 — Define the rules-config schema and prefix helpers (45 min)

Represent the YAML rules shown in the spec and add pure helpers that derive the
subsystem and numbered `ConnectsTo` keys from `tagPrefix` and suffixes. Do not
embed `EGIS` in production source.

Files to create:

- `shared/src/schema/rulesConfig.ts`
- `shared/src/schema/rulesConfig.test.ts`
- `fixtures/config/tag-rules.egis.yaml`

Files to update:

- `shared/src/index.ts`

Tests to add:

- Parse the example fixture.
- Reject missing/invalid markings, defaults, rules, and exemptions.
- Expand `{prefix}` and construct subsystem/connection keys from a non-EGIS
  prefix.
- Recognize the base and numbered connection-key forms without accepting near
  matches.

Acceptance:

- The string `EGIS` appears only in the example fixture/test data, not in
  production helpers.

#### [x] Task 3.3 — Define Scan and collector-result schemas (45 min)

Define scan metadata, identity, selected regions, normalized graph, warnings,
app version, and collector results at the shared boundary. Validate timestamps,
partition values, and warning structure.

Files to create:

- `shared/src/schema/scan.ts`
- `shared/src/schema/scan.test.ts`
- `fixtures/scans/minimal-network-scan.json`

Files to update:

- `shared/src/index.ts`

Tests to add:

- Parse the scrubbed minimal scan fixture.
- Reject unsupported partitions, invalid timestamps, duplicate graph IDs, and
  malformed warnings.
- Verify collector results conform to `{ nodes, edges, warnings }`.

Acceptance:

- `Scan` is the single graph-bearing artifact consumed by backend, frontend,
  cache, and later exporters.

### 4. Credentials, partitions, and endpoints

#### [x] Task 4.1 — Parse and validate local endpoint overrides (45 min)

Parse `~/.aws-diagrammer/endpoints.yaml` with Zod using the exact hierarchy
`partition -> service -> region -> https URL`, and expose a pure lookup by those
keys. The path must be injectable. An absent file means no overrides. A matching
override wins over both SDK endpoint resolution and `AWS_USE_FIPS_ENDPOINT` for
that service/region; no commercial-domain suffix may be hard-coded.

Files to create:

- `backend/src/aws/endpoints.ts`
- `backend/src/aws/endpoints.test.ts`
- `fixtures/config/endpoints.valid.yaml`
- `fixtures/config/endpoints.invalid.yaml`

Tests to add:

- Resolve a fixture override for each supported partition.
- Fall back when no override or override file exists.
- Verify an override takes precedence over SDK/FIPS resolution.
- Reject unknown partitions, invalid URLs, and malformed YAML.

Acceptance:

- Tests use only fixture files and never resolve or contact an endpoint.

Dependency justification to report: a YAML parser is needed for the local
endpoint and tag-rules formats and operates fully offline at runtime.

#### [x] Task 4.2 — Build partition-aware AWS client configuration (50 min)

Add pure configuration assembly for SDK adaptive retry, endpoint overrides,
`AWS_USE_FIPS_ENDPOINT`, and an HTTPS agent using the CA bundle named by
`AWS_CA_BUNDLE`. File reads and environment access must be injected so tests do
not inspect the developer machine. A matching local endpoint override takes
precedence over the FIPS flag.

Files to create:

- `backend/src/aws/clientConfig.ts`
- `backend/src/aws/clientConfig.test.ts`
- `fixtures/certs/test-ca.pem`

Tests to add:

- Select adaptive retry configuration.
- Apply and omit a service endpoint override.
- Prove an endpoint override wins when the FIPS flag is also enabled.
- Interpret supported true/false forms of `AWS_USE_FIPS_ENDPOINT`.
- Load the injected CA fixture and reject an unreadable configured path without
  leaking its contents.

Acceptance:

- No SDK client is sent a request.
- Configuration supports `aws`, `aws-us-gov`, `aws-iso`, and `aws-iso-b`.

#### [x] Task 4.3 — Implement base credential selection and optional assume-role (55 min)

Resolve base credentials in this order: if AWS credential environment variables
are present, use environment credentials and ignore/disable profile selection;
otherwise use an explicitly selected profile, else the SDK default chain.
Optionally layer STS assume-role with an external ID supplied for the current
scan over the resolved base provider. Keep credentials and external IDs in
memory only. Inject environment, provider factories, and the STS client so unit
tests cannot consult environment variables, profile files, metadata endpoints,
or AWS.

Files to create:

- `backend/src/aws/credentials.ts`
- `backend/src/aws/credentials.test.ts`

Tests to add:

- Prefer environment credentials and ignore a selected profile when credential
  environment variables are present.
- Use the named-profile provider when selected and environment credentials are
  absent.
- Use the default chain when neither environment credentials nor a profile is
  selected.
- Assume the requested role from the chosen base provider.
- Include an external ID only when supplied.
- Propagate provider errors as sanitized errors with no access key, secret,
  session token, or external ID.

Acceptance:

- Nothing writes credentials to disk or logs.
- Tests use fake providers and a mocked STS client only.

Dependency justification to report: AWS SDK v3 credential providers and STS
support the mandated default chain, profiles, identity, and optional role
assumption.

#### [x] Task 4.4 — Derive partition from caller ARN (30 min)

Parse the caller ARN at the validation boundary and map only the four supported
partitions.

Files to create:

- `backend/src/aws/partition.ts`
- `backend/src/aws/partition.test.ts`

Tests to add:

- Recognize representative caller ARNs for all four supported partitions.
- Reject malformed ARNs and unsupported partitions without guessing.

Acceptance:

- No endpoint domain or region heuristic is used to infer partition.

#### [x] Task 4.5 — Discover safe profile metadata (45 min)

Read only the non-secret profile names and default regions needed by the UI
from the shared AWS config through an injected loader. Report when credential
environment variables are active so the UI can display `Using environment
credentials` and disable profile selection. Do not return or log
credential fields, `credential_process` output, source-profile credentials, or
SSO sessions; IAM Identity Center profiles must be identified as unsupported in
v1 rather than invoked.

Files to create:

- `backend/src/aws/profiles.ts`
- `backend/src/aws/profiles.test.ts`
- `fixtures/aws/config/config`

Tests to add:

- Return sorted profile names and regions from the scrubbed fixture.
- Report the environment-credentials state without returning credential values.
- Identify role profiles and unsupported IAM Identity Center profiles without
  executing either.
- Strip all credential-shaped and process fields from returned metadata.
- Return a safe empty result for a missing config file.

Acceptance:

- Tests inject the fixture path and never read the developer's `~/.aws/`.

#### [x] Task 4.6 — Build the region catalog and saved-target store (55 min)

Build the selectable region catalog from SDK partition metadata plus regions
named in the injected `endpoints.yaml`; do not call a region-discovery API.
Persist saved targets as `label + profile + optional role ARN` in
`~/.aws-diagrammer/targets.json` through an injectable path. Validate and write
the file atomically. External IDs are per-scan input and must never be stored.

Files to create:

- `backend/src/aws/regions.ts`
- `backend/src/aws/regions.test.ts`
- `backend/src/targets/targetStore.ts`
- `backend/src/targets/targetStore.test.ts`
- `fixtures/config/targets.valid.json`
- `fixtures/config/targets.invalid.json`

Tests to add:

- List SDK-metadata regions for each supported partition.
- Merge and deduplicate regions supplied only by endpoint overrides.
- Assert that region discovery sends no AWS command.
- Round-trip valid saved targets through a temporary injected path.
- Reject malformed targets and prove external IDs and credential fields are
  neither accepted nor persisted.
- Preserve the previous targets file after an invalid/interrupted write.

Acceptance:

- Production defaults to `~/.aws-diagrammer/targets.json`; tests never access
  the developer's home directory.

### 5. Local Fastify server

#### [x] Task 5.1 — Create the localhost server and one-time bootstrap (55 min)

Build a Fastify application factory and launcher that listens on `127.0.0.1`
with port `0`, generates a cryptographically random one-time bootstrap URL, and
opens that URL in the user's browser. The server exchanges the URL token once
for an `HttpOnly`, `SameSite=Strict` session cookie and immediately invalidates
the URL token. It exposes no CORS headers. Neither bootstrap nor session token
may be logged, returned by an API, persisted, or placed in browser storage.
Keep network binding and browser launching injectable in tests.

Files to create:

- `backend/src/server/app.ts`
- `backend/src/server/start.ts`
- `backend/src/server/session.ts`
- `backend/src/server/bootstrap.ts`
- `backend/src/server/app.test.ts`

Files to update:

- `backend/src/index.ts`
- `backend/package.json`
- root `package.json`

Tests to add:

- Generate a fresh, nonempty bootstrap token for separate sessions.
- Exchange a valid bootstrap URL once for an `HttpOnly`, `SameSite=Strict`
  cookie, then reject reuse of that URL token.
- Reject a missing/invalid session cookie on protected APIs.
- Verify the launcher opens the one-time localhost URL without logging it.
- Assert the listen options are exactly host `127.0.0.1`, port `0`.
- Assert responses do not enable CORS.

Acceptance:

- The bound port is reported to the launcher after Fastify starts.
- Tokens are absent from logs, response bodies after exchange, persistent
  storage, localStorage, and sessionStorage.

#### [x] Task 5.2 — Enforce Host and Origin policy (45 min)

Validate authority syntax and require every request Host to equal the actual
session origin. Static and SPA `GET` requests need only that valid Host. Every
`/api/*` request additionally requires the session cookie and either an Origin
whose scheme/host/port exactly matches the session origin or
`Sec-Fetch-Site: same-origin`; reject it if neither signal is present.

Files to create:

- `backend/src/server/requestPolicy.ts`
- `backend/src/server/requestPolicy.test.ts`

Files to update:

- `backend/src/server/app.ts`
- `backend/src/server/app.test.ts`

Tests to add:

- Reject a foreign Host, deceptive suffix, wrong port, and malformed Host.
- Reject a foreign Origin, wrong scheme, and wrong port.
- Accept static/SPA `GET` with a valid Host and no Origin.
- Accept an API request with the cookie plus an exact Origin.
- Accept an API request with the cookie plus `Sec-Fetch-Site: same-origin` and
  no Origin.
- Reject an API request with the cookie when neither Origin nor an accepted
  Fetch Metadata signal is present.

Acceptance:

- Rejected Host, Origin, Fetch Metadata, and cookie checks never reach protected
  route handlers.

#### [x] Task 5.3 — Serve the built frontend from the same origin (45 min)

Serve only checked-in/build-generated local assets and add SPA fallback without
weakening API authentication or Host/Origin checks. Replace the scaffold
`start` behavior with build-if-needed then launch.

Files to create:

- `backend/src/server/static.ts`
- `backend/src/server/static.test.ts`

Files to update:

- `backend/src/server/app.ts`
- `backend/package.json`
- root `package.json`

Tests to add:

- Serve the local index and a local static asset.
- Return the SPA shell for a client route.
- Do not use SPA fallback for an unknown `/api/*` route.
- Reject path traversal.

Acceptance:

- Runtime HTML contains no CDN, telemetry, remote-font, or update-check URL.

Dependency justification to report: the Fastify static-file plugin is needed
to serve the prebuilt local frontend from the protected localhost origin.

### 6. Identity confirmation

#### [x] Task 6.1 — Add identity service and `GET /api/identity` (55 min)

Resolve the selected credential source, call `GetCallerIdentity`, validate the
response, derive the partition from its ARN, and make a best-effort
`ListAccountAliases` call. Return sanitized identity data for the confirmation
screen. If alias lookup fails or is denied, silently omit the alias and never
block confirmation. Do not persist this response in this task.

Files to create:

- `backend/src/aws/identity.ts`
- `backend/src/aws/identity.test.ts`
- `backend/src/server/routes/identity.ts`
- `backend/src/server/routes/identity.test.ts`
- `fixtures/aws/sts/get-caller-identity.json`
- `fixtures/aws/iam/list-account-aliases.json`

Files to update:

- `backend/src/server/app.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Return account ID, principal ARN, and derived partition from the fixture.
- Return the account alias when `ListAccountAliases` succeeds.
- Omit the alias without an error or warning when alias lookup fails/is denied.
- Reject malformed SDK output at the Zod boundary.
- Require the session token and Host/Origin policy on the endpoint.
- Convert STS failure to a sanitized HTTP error.
- Assert the response never contains credential fields.

Acceptance:

- The only AWS operations are mocked `GetCallerIdentity` and best-effort
  `ListAccountAliases`; both are allowlisted and present in the least-privilege
  IAM policy.

#### [x] Task 6.2 — Expose safe profile metadata to the frontend (35 min)

Add authenticated read-only endpoints for profile names/default regions, the
region catalog, and saved targets from Tasks 4.5–4.6. Unsupported profiles
remain visible but disabled with a reason. When credential environment
variables are active, return only the boolean state needed to display `Using
environment credentials` and disable profile selection. Target mutations write
only label, profile, and optional role ARN; external ID is never accepted.

Files to create:

- `backend/src/server/routes/profiles.ts`
- `backend/src/server/routes/profiles.test.ts`
- `backend/src/server/routes/targets.ts`
- `backend/src/server/routes/targets.test.ts`

Files to update:

- `backend/src/server/app.ts`

Tests to add:

- Return only the sanitized profile DTO.
- Return SDK/override region choices without an AWS API call.
- Mark the IAM Identity Center fixture profile unsupported.
- List and save targets without accepting an external ID.
- Report active environment credentials and disable profile selection metadata.
- Require token and Host/Origin checks.
- Return a sanitized error when config parsing fails.

Acceptance:

- The API never returns credential/process fields or reads AWS credentials.

### 7. VPC network collector

#### [x] Task 7.1 — Add scrubbed EC2 network fixtures and collector test harness (40 min)

Create the reusable `aws-sdk-client-mock` harness and scrubbed responses for two
regions, including empty pages and pagination. Fixtures must contain no real
account IDs, names, ARNs, IPs, CIDRs, or credentials.

Files to create:

- `backend/src/collectors/test/ec2Mock.ts`
- `backend/src/collectors/test/ec2Mock.test.ts`
- `fixtures/aws/ec2/us-gov-west-1/vpcs.json`
- `fixtures/aws/ec2/us-gov-west-1/subnets.json`
- `fixtures/aws/ec2/us-gov-west-1/route-tables.json`
- `fixtures/aws/ec2/us-gov-west-1/internet-gateways.json`
- `fixtures/aws/ec2/us-gov-west-1/nat-gateways.json`
- `fixtures/aws/ec2/us-gov-west-1/vpc-endpoints.json`
- `fixtures/aws/ec2/us-gov-east-1/empty.json`

Tests to add:

- Replay paginated fixture responses through the mock.
- Verify fixture identifiers are synthetic and credential-shaped keys are
  absent.
- Verify an empty region returns empty pages.

Acceptance:

- No test can fall through to the network or SDK default credentials.

Dependency justification to report: `aws-sdk-client-mock` provides isolated SDK
v3 collector tests required by the repository rules.

#### [x] Task 7.2 — Collect VPCs and subnets (55 min)

Create the single EC2 service collector and its VPC/subnet normalization
functions. Declare regions and IAM actions with the collector. Preserve unknown
tag state when tag retrieval is not available in this milestone slice.

Files to create:

- `backend/src/collectors/ec2.ts`
- `backend/src/collectors/ec2.test.ts`

Files to update:

- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Normalize VPC and subnet pages into stable node IDs and parent references.
- Preserve AZ, CIDR attributes, Name fallback, and tag-read state.
- Return an empty result for an empty region.
- Convert AccessDenied, throttling exhaustion, and region failure into warnings
  rather than rejecting the whole collector.
- Assert declared IAM actions and regions match the invoked commands.

Acceptance:

- The collector returns `{ nodes, edges, warnings }` and performs only mocked
  read calls.

#### [x] Task 7.3 — Collect route tables, IGWs, and NAT gateways (55 min)

Extend the EC2 collector with normalized route-table and gateway nodes and
traffic-direction route edges. Handle main-route-table association when a
subnet has no explicit association. Omit `local` routes. Include propagated
routes. Preserve blackhole routes as node attributes for the side panel and add
coverage warnings, but do not draw them as edges. Label prefix-list destinations
with the prefix-list ID. Create external stub nodes for route targets outside
the supported inventory, including ENIs, virtual private gateways, and EC2
instances.

Files to create:

- `backend/src/collectors/ec2Routes.ts`
- `backend/src/collectors/ec2Routes.test.ts`

Files to update:

- `backend/src/collectors/ec2.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Map explicit and main route tables to subnets.
- Emit subnet-to-IGW and subnet-to-NAT route edges with CIDR labels.
- Omit `local` routes and include propagated routes.
- Keep blackhole routes in route-table attributes/warnings without emitting
  edges.
- Label prefix-list destinations with their prefix-list IDs.
- Create deterministic external stubs for ENI, VGW, and instance targets that
  are outside the collected inventory.
- Preserve warnings for partial gateway/route failures.
- Verify deterministic ordering after paginated inputs arrive out of order.

Acceptance:

- No route edge points to a resource that lacks either a node or an explicitly
  modeled external target.

#### [x] Task 7.4 — Collect VPC endpoints and endpoint routes (50 min)

Extend the EC2 collector for gateway and interface VPC endpoints, including
subnet attachments and route-table relationships needed by the Skeleton graph.

Files to create:

- `backend/src/collectors/ec2Endpoints.ts`
- `backend/src/collectors/ec2Endpoints.test.ts`

Files to update:

- `backend/src/collectors/ec2.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Normalize gateway and interface endpoint fixtures.
- Emit endpoint and subnet-attachment edges in the correct direction.
- Handle endpoints spanning multiple subnets without duplicating the resource.
- Warn, rather than crash, on denied endpoint discovery.

Acceptance:

- VPC, subnet, route-table, IGW, NAT gateway, and VPC endpoint discovery is
  exposed through one per-service EC2 collector contract.

### 8. Containment graph

#### [x] Task 8.1 — Build deterministic Region > VPC > AZ > subnet containment (55 min)

Convert the collector result into a validated `Scan` graph, synthesize stable
Region and AZ container IDs, connect each node to its drawing parent, and sort
all nodes, edges, warnings, and child lists deterministically.

Files to create:

- `backend/src/graph/buildNetworkGraph.ts`
- `backend/src/graph/buildNetworkGraph.test.ts`
- `fixtures/golden/minimal-network-graph.json`

Tests to add:

- Golden-file comparison for the minimal fixture scan.
- Place VPCs under Regions, AZs under VPCs, and subnets under AZs.
- Place multi-AZ/VPC-level network resources at the correct parent.
- Produce byte-equivalent normalized JSON from shuffled collector input.
- Reject duplicate IDs and dangling parent/edge references at the schema
  boundary.

Acceptance:

- Same collector data in any input order produces the same graph JSON.
- Any golden update is called out in the task summary.

### 9. Local scan cache

#### [x] Task 9.1 — Write scans atomically and retain the last five (55 min)

Implement an injected cache root with one directory per account and an
unambiguous region-set key. Validate before writing, use an atomic temporary
file/rename sequence, and prune only that account/region set to its newest five
successful scans. Serialize writes with a single-process in-memory lock per
account-plus-region-set key. Never serialize credential-provider inputs or
values.

Files to create:

- `backend/src/cache/scanCache.ts`
- `backend/src/cache/scanCache.test.ts`

Tests to add:

- Round-trip a validated scan in a temporary directory.
- Keep exactly the newest five scans in deterministic timestamp order.
- Separate accounts and distinct region sets.
- Serialize overlapping writes for the same account/region-set key while
  allowing different keys to proceed independently.
- Leave the previous cache intact after an interrupted/invalid write.
- Recursively assert cached JSON lacks access keys, secret keys, session tokens,
  external IDs, and credential objects.

Acceptance:

- Tests never write to `~/.aws-diagrammer`; production defaults there only at
  runtime.

#### [x] Task 9.2 — Read the latest cached scan through the API (45 min)

Expose authenticated metadata and latest-scan reads for the frontend, validating
cached JSON before returning it and quarantining/reporting corrupt entries as a
warning without deleting them.

Files to create:

- `backend/src/server/routes/scans.ts`
- `backend/src/server/routes/scans.test.ts`

Files to update:

- `backend/src/server/app.ts`

Tests to add:

- Return the latest scan for an account and normalized region set.
- Return a cache miss without treating it as a server failure.
- Reject invalid path/query input.
- Do not return corrupt or credential-shaped cached content.
- Require token and Host/Origin checks.

Acceptance:

- A valid cache can be read with AWS/network access disabled.

#### [x] Task 9.3 — Orchestrate and expose a Milestone 1 scan (55 min)

Compose identity confirmation, bounded parallel regional EC2 collection,
containment graph building, and cache writing as an in-memory job. Authenticated
`POST /api/scans` returns a `jobId`. Authenticated
`GET /api/scans/:jobId` returns status, per-region progress, and accumulated
warnings. Milestone 1 has no cancellation. A duplicate active scan for the same
account/region-set target returns HTTP 409 with the existing `jobId`.

Files to create:

- `backend/src/scan/runScan.ts`
- `backend/src/scan/runScan.test.ts`
- `backend/src/server/routes/runScan.ts`
- `backend/src/server/routes/runScan.test.ts`

Files to update:

- `backend/src/server/app.ts`

Tests to add:

- Run two fixture regions through mocked collectors with the configured
  concurrency cap and adaptive-retry client configuration.
- Return and cache a usable partial graph when one region fails.
- Reject an account mismatch after identity confirmation.
- Verify POST returns a `jobId` and GET reports queued/running/completed or
  failed status with per-region progress and warnings.
- Return 409 plus the existing `jobId` for a duplicate concurrent target.
- Expose no cancellation route or state transition.
- Require token and Host/Origin checks and validate every request field.
- Prove no credential/provider input appears in the response, warning, log, or
  cached scan.

Acceptance:

- The integration test uses only mocked SDK clients and a temporary cache.
- Completed jobs write through the per-key cache lock from Task 9.1.

### 10. Calcite frontend shell

#### [x] Task 10.1 — Build the offline Calcite application shell (55 min)

Replace the frontend placeholder with a Calcite shell, header, navigation/action
areas, loading/error surfaces, and light/dark token styling. Configure Calcite's
asset path to a local built directory and add a deterministic asset-copy step.

Files to create:

- `frontend/src/App.tsx`
- `frontend/src/App.test.tsx`
- `frontend/src/styles.css`
- `frontend/src/calcite.ts`
- `frontend/scripts/copy-calcite-assets.mjs`

Files to update:

- `frontend/src/main.tsx`
- `frontend/package.json`

Tests to add:

- Render the shell with Calcite mocked at the component boundary.
- Verify accessible application/header landmarks and labels.
- Verify the configured asset path is local and contains no HTTP(S) URL.
- Verify generated HTML/styles contain no remote asset references.

Acceptance:

- All UI chrome uses Calcite components/tokens.
- Fonts, Calcite assets, Calcite icons, and any initial AWS icons are bundled;
  there is no runtime download.

Dependency justification to report: Calcite React/components and its local
assets provide the required UI system without a CDN.

#### [x] Task 10.2 — Add profile/account controls and identity confirmation (55 min)

Add a saved-target picker backed by `targets.json`, accessible profile and
target-account inputs, optional role ARN/external ID fields, and the confirm
flow backed by `/api/identity`. Saved targets contain only label, profile, and
optional role ARN. External ID is entered anew for each scan. When credential
environment variables are active, display `Using environment credentials` and
disable the profile picker. Keep external ID and all credential material out of
browser persistence and rendered error text.

Files to create:

- `frontend/src/api/client.ts`
- `frontend/src/api/client.test.ts`
- `frontend/src/features/account/AccountForm.tsx`
- `frontend/src/features/account/AccountForm.test.tsx`
- `frontend/src/features/account/IdentityConfirm.tsx`
- `frontend/src/features/account/IdentityConfirm.test.tsx`

Files to update:

- `frontend/src/App.tsx`

Tests to add:

- Submit default-chain and named-profile selections.
- Prefer environment credentials and disable the profile picker when the API
  reports that they are active.
- Load/save target label, profile, and optional role ARN.
- Submit optional assume-role settings while proving external ID is never sent
  to the saved-target endpoint or browser storage.
- Display account ID, optional alias, principal ARN, and partition for
  confirmation; tolerate an omitted alias.
- Handle sanitized identity errors accessibly.
- Verify keyboard labels and focus movement into the confirmation dialog.

Acceptance:

- No credential value is written to local/session storage.

#### [x] Task 10.3 — Add region selection, scan action, and scan-age header (55 min)

Add an accessible multi-select populated from SDK partition metadata plus local
endpoint-override regions and initialized from the profile region. Add a scan
button that starts a job and polls status/per-region progress/warnings, plus a
header that derives scan age from the cached scan timestamp. Persist only the
chosen region set per confirmed account.

Files to create:

- `frontend/src/features/scan/ScanControls.tsx`
- `frontend/src/features/scan/ScanControls.test.tsx`
- `frontend/src/features/scan/ScanAge.tsx`
- `frontend/src/features/scan/ScanAge.test.tsx`
- `frontend/src/features/scan/regionPreferences.ts`
- `frontend/src/features/scan/regionPreferences.test.ts`

Files to update:

- `frontend/src/App.tsx`
- `frontend/src/api/client.ts`

Tests to add:

- Default to the resolved profile region and allow multiple regions.
- Include a region present only in the endpoint override and make no discovery
  API request.
- Persist/reload regions by account ID only, never by credentials/principal
  secret material.
- Disable scan until identity is confirmed and at least one region is selected.
- Start a job, poll by `jobId`, and render per-region progress and warnings.
- Handle duplicate-scan HTTP 409 by following the returned existing `jobId`.
- Render fresh, aged, and missing-cache header states using a fixed clock.
- Render scan warnings without hiding a usable partial graph.

Acceptance:

- The scan-age display is deterministic in tests and updates after cache load.

### 11. Nested canvas and deterministic ELK layout

#### [x] Task 11.1 — Add the deterministic ELK layout adapter (55 min)

Translate the shared containment graph into an ELK hierarchy with fixed options,
stable input sorting, explicit dimensions, and rounded output coordinates.
Keep the adapter pure apart from the injected ELK layout call.

Files to create:

- `frontend/src/diagram/layout.ts`
- `frontend/src/diagram/layout.test.ts`
- `fixtures/golden/minimal-network-layout.json`

Tests to add:

- Golden-file layout for the minimal network graph.
- Preserve Region > VPC > AZ > subnet nesting.
- Produce identical coordinates from shuffled node/edge input.
- Produce finite, non-overlapping container bounds.

Acceptance:

- Layout contains no random seed, clock, viewport, or iteration-order input.
- Any golden update is called out in the task summary.

Dependency justification to report: ELK.js supplies the required deterministic
hierarchical layout engine.

#### [x] Task 11.2 — Render React Flow nested groups with canvas controls (55 min)

Render ELK output as nested React Flow group/resource nodes with local AWS icon
assets, directed edges, pan/zoom, accessible keyboard navigation, and a
fit-to-screen control. Bundle only the Milestone 1 network icons from the
official AWS Architecture Icons package release `07312026` (supersedes
`Icon-package_04302026`; see decision B2), copied by a script from
`vendor/aws-icons/` and never read from the vendor folder at runtime. Load a cached graph
when AWS/network access is disabled.

Files to create:

- `frontend/src/diagram/ArchitectureCanvas.tsx`
- `frontend/src/diagram/ArchitectureCanvas.test.tsx`
- `frontend/src/diagram/nodes/ContainerNode.tsx`
- `frontend/src/diagram/nodes/ResourceNode.tsx`
- `frontend/src/diagram/awsIcons.ts`
- `frontend/public/assets/aws/.gitkeep`

Files to update:

- `frontend/src/App.tsx`
- `frontend/src/styles.css`

Tests to add:

- Render nested Region, VPC, AZ, and subnet groups from the golden graph.
- Map parent IDs and deterministic positions into React Flow nodes.
- Expose pan/zoom and fit-to-screen controls and invoke fit view.
- Navigate/focus canvas nodes by keyboard with accessible names.
- Resolve every Milestone 1 resource type to a bundled icon from the recorded
  package version and never a remote URL.
- Render from cached data while fetches to non-local origins are blocked.

Acceptance:

- The Milestone 1 fixture graph renders entirely from local cache and bundled
  assets with network access disabled.

Dependency justification to report: React Flow supplies nested group rendering
and canvas interactions required by the spec.

## Milestone 1 completion gate

After Task 11.2, but not as a separate feature change:

- `npm run typecheck`, `npm run lint`, and `npm test` pass offline.
- `npm start` builds if needed, binds only to `127.0.0.1` on a random port, and
  serves the frontend from that origin.
- A scrubbed GovCloud fixture scan loads from disk and renders Region > VPC > AZ
  > subnet nesting with route infrastructure and deterministic placement while
  external network access is disabled.
- Host, Origin, and token rejection tests pass.
- A repository scan confirms there are no runtime CDN/telemetry/update URLs,
  no credential-shaped fixture/cache output, and no disallowed collector SDK
  imports.
- The twelve previously flagged Milestone 1 ambiguities are resolved in
  `docs/DECISIONS.md`; this plan incorporates those decisions directly.
