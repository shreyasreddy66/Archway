# Milestone 2 Plan — Full v1 inventory

Date: 2026-10-21

## Goal and boundaries

Extend the Milestone 1 skeleton to the full v1 inventory: tags from the
Resource Groups Tagging API, every remaining collector in the spec's
least-privilege scope, load-balancer, transit-gateway, and peering edges,
multi-AZ placement, collapsible Auto Scaling and EKS node groups,
security-group reachability, a side panel, search, a minimap, and the coverage
banner. Milestone 2 is done when a fixture ArcGIS Enterprise account builds the
expected graph and draws with every resource placed and any scan gaps shown.

Out of scope: sub-system views and `ConnectsTo` resolution (Milestone 3), tag
compliance and the Unassigned view (Milestone 4), exports and markings
(Milestone 5), layout pinning, the fixture recorder, and Playwright
(Milestone 6). Each numbered task below is one change, is scoped to less than
one hour, and must stop after its own definition of done.

Open questions and their recommended answers are recorded in
`docs/DECISIONS.md` as C1–C18, marked "PROVISIONAL – review". Confirm or amend
them before Task 1.1.

## Rules for every task

- Read `AGENTS.md` and `docs/SPEC.md` before starting the task.
- Do only the named task; do not begin the next task in the same change.
- Use strict TypeScript and no `any`.
- Do not contact AWS or read the developer's AWS configuration in tests.
- Run `npm run typecheck`, `npm run lint`, and `npm test` before finishing.
- Record any spec deviation or new product decision in `docs/DECISIONS.md` in
  the same change.
- In the task summary, give a one-line justification for every newly added npm
  package and state which files and tests changed. New AWS SDK clients are
  pinned to the release already used by `@aws-sdk/client-ec2`.

### Collector pattern (applies to every collector task)

Every collector follows the Milestone 1 EC2 collector exactly:

- One module `backend/src/collectors/<service>.ts` exporting a declaration
  `<service>Collector = { service, regionScope, iamActions }`
  (`regionScope` is `regional` or `global`), a region entry point
  `collect<Service>Region(client, context)`, and small pure `normalize*`
  functions. Larger services split pure helpers into
  `<service><Part>.ts` files, as `ec2Routes.ts` and `ec2Endpoints.ts` do.
- Every SDK page is validated with a Zod schema at the boundary and paginated
  through the SDK paginator via the shared `collectPages` helper.
- Node IDs are ARNs from the response when present, otherwise built by the
  shared ARN helper from the confirmed partition and account; partitions and
  domains are never hard-coded.
- Inline tags pass through the shared tag helper from Task 1.1, so a
  resource's tags are `known` only when some source returned them.
- AccessDenied, throttling exhaustion, malformed responses, and region failures
  become sanitized warnings via the shared `warningFor` helper (codes from
  decision B6). One failing operation keeps what the others returned.
- The same task adds every new command to
  `backend/src/aws/allowedCommands.ts` and its action to
  `backend/policies/least-privilege.json`, and registers the collector in the
  registry from Task 1.3. Commands are read-only `Describe*`, `List*`, or
  `Get*`. Never `s3:GetObject`, object listing, `secretsmanager:GetSecretValue`,
  or decrypting `ssm:GetParameter`.
- Fixtures live in `fixtures/aws/<service>/<region>/<operation>.json` as
  `{ "pages": [...] }` with at least one multi-page operation, plus an
  `empty.json` region. They are replayed through the generic harness from
  Task 1.1.

Standard collector tests (every collector task ships these plus its own):

- Normalize paginated fixture pages into stable IDs, parents or attachments,
  names (Name tag, else resource ID), and attributes.
- An empty region returns an empty result.
- AccessDenied, throttling exhaustion, a malformed page, and a failed region
  each become one sanitized warning, with no raw SDK message in it.
- The declared IAM actions equal the actions actually invoked, are
  allowlisted, and are in the least-privilege policy.
- Output is identical when fixture pages arrive in a different order.
- Every new fixture file passes the scrubbing audit.

### Lessons carried from Milestone 1 (hard rules)

- Tests assert on response payloads and normalized output, never on SDK
  `$metadata`. Strip it before comparing raw pages.
- Concurrency and ordering tests synchronize with explicit deferred
  promises or barriers in injected hooks, never with timers, sleeps, or
  "by now it should have run" checkpoints.
- The fixture scrubbing audit flags only real AWS identifier shapes (known
  prefix plus 8 or 17 hex characters, 12-digit account IDs outside the
  synthetic set, non-RFC 5737 IPv4 addresses, access-key values, and
  credential-shaped keys). Synthetic IDs such as `i-fixture-web-01` must pass;
  extend the prefix list for new real shapes rather than widening the regex.
- Integration tests listen on `127.0.0.1:0` and inject an explicit Host and
  Origin that include the bound port.
- Lint failures (unused bindings, needless assertions) are fixed before the
  full check, not counted as attempts.
- Browser-only behavior (custom-element registration, asset paths, bundling)
  is verified by building and loading the app once per frontend task, because
  the Jest mocks cannot catch it.

## Build plan

### 1. Tags and collector framework

#### [x] Task 1.1 — Tagging API collector and shared tag helper (55 min)

Add the regional tagging collector that pages `tag:GetResources`, and a
shared pure helper `applyTags` that every collector and the scan pipeline use:
Tagging API tags win; per-service tags are the fallback for resources missing
from the API response or when the API is denied; resources with neither are
`unknown`, never empty (decision C2). Generalize the Milestone 1 fixture
harness so any SDK v3 client can replay `{ pages }` fixtures by token, and
move the scrubbing audit to its own module.

Files to create:

- `backend/src/collectors/tagging.ts`
- `backend/src/collectors/tagging.test.ts`
- `backend/src/collectors/common/tags.ts`
- `backend/src/collectors/common/tags.test.ts`
- `backend/src/collectors/test/fixtureHarness.ts`
- `backend/src/collectors/test/fixtureHarness.test.ts`
- `backend/src/collectors/test/fixtureAudit.ts`
- `backend/src/collectors/test/fixtureAudit.test.ts`
- `fixtures/aws/tagging/us-gov-west-1/get-resources.json`
- `fixtures/aws/tagging/us-gov-east-1/empty.json`

Files to update:

- `backend/src/collectors/test/ec2Mock.ts` (delegates to the generic harness)
- `backend/src/aws/allowedCommands.ts`
- `backend/policies/least-privilege.json`

Tests to add:

- Standard collector tests for `GetResources` (including `PaginationToken`
  paging).
- `applyTags`: API tags win over inline tags; fallback tags survive when the
  API omits the resource; a denied API leaves untagged resources `unknown`;
  matching is by exact ARN; no tag key is hard-coded.
- The harness replays pages for a non-EC2 client, rejects unmocked commands,
  and cannot reach the network or default credentials.
- The audit accepts every Milestone 1 fixture and flags each real ID shape.

Acceptance:

- Milestone 1 EC2 tests pass unchanged through the generic harness.

Dependency justification to report:
`@aws-sdk/client-resource-groups-tagging-api` supplies the Tagging API that
the spec names as the primary tag source.

#### [x] Task 1.2 — Shared collector helpers (40 min)

Move `collectPages`, `warningFor` (now taking the service name), the ARN
builder, `nameFrom`, and `definedAttrs` from the EC2 modules into
`backend/src/collectors/common/`, and refactor the EC2 collector onto them
with no behavior change.

Files to create:

- `backend/src/collectors/common/collect.ts`
- `backend/src/collectors/common/collect.test.ts`

Files to update:

- `backend/src/collectors/ec2.ts`
- `backend/src/collectors/ec2Common.ts`
- `backend/src/collectors/ec2Routes.ts`
- `backend/src/collectors/ec2Endpoints.ts`

Tests to add:

- `warningFor` maps each error family to its code for any service and never
  includes the raw message.
- `collectPages` returns items or a single warning and stops on the first
  failing page.

Acceptance:

- All Milestone 1 collector tests and goldens pass unchanged.

#### [x] Task 1.3 — Collector registry and scan wiring (50 min)

Add a typed registry of collector definitions (declaration plus
`collect(clientFactory, context)`). `runScan` runs every regional collector per
selected region and every global collector once, within one concurrency cap
across all (collector, region) units (decision C15). It then merges results,
applies tags from the tagging collector with `applyTags`, and builds the graph.

Files to create:

- `backend/src/collectors/registry.ts`
- `backend/src/collectors/registry.test.ts`

Files to update:

- `backend/src/scan/runScan.ts`
- `backend/src/scan/runScan.test.ts`

Tests to add:

- The registry lists EC2 and tagging; the union of declared actions plus the
  identity actions equals the least-privilege policy exactly.
- Regional collectors run once per region and global collectors once.
- The cap is never exceeded, shown with explicit barriers in an injected
  collector.
- A collector that throws becomes a warning and other collectors still finish.
- Tags from the tagging fixture appear on EC2 nodes in the cached scan.

Acceptance:

- Milestone 1 scan, cache, and route tests pass unchanged.

### 2. Collectors (one per service)

Each task follows the collector pattern and ships the standard collector tests.

#### [x] Task 2.1 — EC2 instances (50 min)

Extend the EC2 collector with `DescribeInstances`: instances sit in their
subnet with AZ, instance type, private IPs, instance-profile ARN,
security-group IDs, and ENI IDs as attributes. Route targets and later
load-balancer targets that are collected instances resolve to the real node
instead of an external stub.

Files to create:

- `backend/src/collectors/ec2Instances.ts`
- `backend/src/collectors/ec2Instances.test.ts`
- `fixtures/aws/ec2/us-gov-west-1/instances.json`

Files to update:

- `backend/src/collectors/ec2.ts`
- `backend/src/collectors/ec2Routes.ts`
- `backend/src/aws/allowedCommands.ts`
- `backend/policies/least-privilege.json`

Tests to add:

- Terminated instances are omitted; stopped ones are kept with their state.
- A route to a collected instance targets the instance node and creates no
  stub.
- User data, console output, and key material are never requested.

#### [x] Task 2.2 — Auto Scaling groups (45 min)

Add `autoscaling.ts` for groups (desired, min, max, launch template name,
subnet IDs) and set `groupId` on member instances (decision C8).

Files to create:

- `backend/src/collectors/autoscaling.ts`
- `backend/src/collectors/autoscaling.test.ts`
- `fixtures/aws/autoscaling/us-gov-west-1/describe-auto-scaling-groups.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`.

Tests to add:

- Members get `groupId`; non-members do not; the instance count is recorded.
- A group whose instances were not collected keeps its count and warns
  `missing-member`.

Dependency justification to report: `@aws-sdk/client-auto-scaling`.

#### [x] Task 2.3 — Elastic Load Balancing v2 (55 min)

Add `elb.ts` for ALBs and NLBs (scheme, type, subnets, security groups),
listeners (port/protocol as attributes), target groups as their own nodes
(decision C7), and target registrations from `DescribeTargetHealth`. Edges are
added in Task 3.1.

Files to create:

- `backend/src/collectors/elb.ts`
- `backend/src/collectors/elb.test.ts`
- `fixtures/aws/elb/us-gov-west-1/*.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`.

Tests to add:

- LBs list their subnets as attachments for Task 4.1 placement.
- Target groups record type (instance, IP, Lambda), port, and registered
  targets.
- Denied target-health reads keep the LB and target group and warn.

Dependency justification to report: `@aws-sdk/client-elastic-load-balancing-v2`.

#### [x] Task 2.4 — EKS clusters and managed node groups (45 min)

Add `eks.ts` for clusters (version, control-plane subnets) and managed node
groups (scaling config, backing Auto Scaling group name) only; no Kubernetes
API objects (decision C9). Node-group instances get `groupId` = the node group,
and the backing Auto Scaling group is recorded as an attribute rather than
drawn twice.

Files to create:

- `backend/src/collectors/eks.ts`
- `backend/src/collectors/eks.test.ts`
- `fixtures/aws/eks/us-gov-west-1/*.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`,
`autoscaling.ts` (defers to node groups).

Tests to add:

- Clusters list control-plane subnets as attachments.
- Node-group membership wins over plain Auto Scaling membership.
- One denied `DescribeNodegroup` keeps the cluster and other node groups.

Dependency justification to report: `@aws-sdk/client-eks`.

#### [x] Task 2.5 — ECS clusters and services (45 min)

Add `ecs.ts` for clusters and services (launch type, desired/running counts,
awsvpc subnets and security groups); tasks are not drawn (decision C10).

Files to create:

- `backend/src/collectors/ecs.ts`
- `backend/src/collectors/ecs.test.ts`
- `fixtures/aws/ecs/us-gov-west-1/*.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`.

Tests to add:

- `ListServices` paging plus batched `DescribeServices` (10 per call).
- Services without awsvpc networking carry no subnets.

Dependency justification to report: `@aws-sdk/client-ecs`.

#### [x] Task 2.6 — Lambda functions (40 min)

Add `lambda.ts` for functions (runtime, VPC subnets and security groups when
VPC-attached). Non-VPC functions go to the regional band (decision C5).

Files to create:

- `backend/src/collectors/lambda.ts`
- `backend/src/collectors/lambda.test.ts`
- `fixtures/aws/lambda/us-gov-west-1/list-functions.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`.

Tests to add:

- Environment variables present in the response are dropped and never stored.
- Code, layer content, and policies are never requested.

Dependency justification to report: `@aws-sdk/client-lambda`.

#### [x] Task 2.7 — RDS instances and Aurora clusters (55 min)

Add `rds.ts` for DB instances, Aurora clusters, and DB subnet groups, with
`ListTagsForResource` as the tag fallback. Placement follows decision C6.

Files to create:

- `backend/src/collectors/rds.ts`
- `backend/src/collectors/rds.test.ts`
- `fixtures/aws/rds/us-gov-west-1/*.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`.

Tests to add:

- Multi-AZ instances and Aurora clusters list subnet-group subnets as
  attachments.
- Aurora member instances resolve to the subnet-group subnet in their AZ.
- Endpoints, engine, version, and class are kept; master usernames and
  credentials are never stored.

Dependency justification to report: `@aws-sdk/client-rds`.

#### [x] Task 2.8 — DynamoDB tables (35 min)

Add `dynamodb.ts` for tables (billing mode, global-table replicas as
attributes). Tables go to the regional band.

Files to create:

- `backend/src/collectors/dynamodb.ts`
- `backend/src/collectors/dynamodb.test.ts`
- `fixtures/aws/dynamodb/us-gov-west-1/*.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`.

Tests to add:

- `ListTables` paging plus `DescribeTable` per table.
- Item data is never read (no `Scan`, `Query`, or `GetItem` in the
  allowlist).

Dependency justification to report: `@aws-sdk/client-dynamodb`.

#### [x] Task 2.9 — S3 buckets with per-bucket region (50 min)

Add the global `s3.ts`: `ListBuckets` once, the bucket region from
`BucketRegion`, falling back to `GetBucketLocation`, and tags from
`GetBucketTagging` as the fallback (decision C4). Buckets outside the selected
regions are omitted and counted in an informational warning.

Files to create:

- `backend/src/collectors/s3.ts`
- `backend/src/collectors/s3.test.ts`
- `fixtures/aws/s3/list-buckets.json`
- `fixtures/aws/s3/bucket-details.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`.

Tests to add:

- An empty `LocationConstraint` resolves to the partition's implicit global
  region from SDK partition metadata, not a hard-coded region.
- `NoSuchTagSet` means known-empty tags; AccessDenied means unknown.
- The allowlist test proves no object-level command is importable.

Dependency justification to report: `@aws-sdk/client-s3` (bucket-level calls
only).

#### [x] Task 2.10 — EFS file systems and mount targets (40 min)

Add `efs.ts` for file systems and mount targets. Mount-target subnets become
attachments, and mount-target security groups are recorded.

Files to create:

- `backend/src/collectors/efs.ts`
- `backend/src/collectors/efs.test.ts`
- `fixtures/aws/efs/us-gov-west-1/*.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`.

Tests to add:

- Mount targets in several AZs yield one file system with one attachment per
  subnet.

Dependency justification to report: `@aws-sdk/client-efs`.

#### [x] Task 2.11 — ElastiCache clusters and replication groups (45 min)

Add `elasticache.ts` for replication groups and standalone cache clusters,
with subnets from cache subnet groups and members of a replication group
folded into it.

Files to create:

- `backend/src/collectors/elasticache.ts`
- `backend/src/collectors/elasticache.test.ts`
- `fixtures/aws/elasticache/us-gov-west-1/*.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`.

Tests to add:

- Replication-group members are not drawn as separate nodes.
- Auth tokens and configuration endpoints' credentials are never stored.

Dependency justification to report: `@aws-sdk/client-elasticache`.

#### [x] Task 2.12 — OpenSearch domains (40 min)

Add `opensearch.ts` for domains (engine version, VPC subnets and security
groups, or public). The IAM prefix is `es` (decision C16).

Files to create:

- `backend/src/collectors/opensearch.ts`
- `backend/src/collectors/opensearch.test.ts`
- `fixtures/aws/opensearch/us-gov-west-1/*.json`

Files to update: `registry.ts`, `allowedCommands.ts`, `least-privilege.json`.

Tests to add:

- VPC domains list subnets; public domains go to the regional band.
- Access policies are never stored.

Dependency justification to report: `@aws-sdk/client-opensearch`.

### 3. Network edges

#### [x] Task 3.1 — Load balancer → target group → target edges (45 min)

Add a pure graph pass that emits `lb-target` edges from each load balancer to
its target groups (label: listener port/protocol) and from each target group
to its registered targets (label: target port). Instance and Lambda targets
resolve to their nodes; IP targets resolve to the collected resource that owns
the ENI or IP, otherwise to an external stub (decision C7).

Files to create:

- `backend/src/graph/loadBalancerEdges.ts`
- `backend/src/graph/loadBalancerEdges.test.ts`

Files to update:

- `backend/src/graph/buildNetworkGraph.ts`

Tests to add:

- Two-hop edges in traffic direction with labels.
- Unregistered and draining targets are labelled by state, not dropped.
- No edge points to a missing node; shuffled input gives identical output.

#### [x] Task 3.2 — Transit gateway attachments and VPC peering (50 min)

Extend the EC2 collector with `DescribeTransitGateways`,
`DescribeTransitGatewayAttachments`, and `DescribeVpcPeeringConnections`.
Emit `tgw-attachment` edges (VPC → TGW) and `peering` edges (requester →
accepter VPC), and replace Milestone 1 stubs with real nodes when collected.
Peers in other accounts become external stubs outside the account boundary.

Files to create:

- `backend/src/collectors/ec2Transit.ts`
- `backend/src/collectors/ec2Transit.test.ts`
- `fixtures/aws/ec2/us-gov-west-1/transit.json`

Files to update: `ec2.ts`, `ec2Routes.ts`, `allowedCommands.ts`,
`least-privilege.json`.

Tests to add:

- Routes to collected TGWs and peerings target real nodes.
- Cross-account peers and TGWs are stubs with the owner account recorded.

#### [x] Task 3.3 — S3 and DynamoDB to gateway endpoints (30 min)

Add a pure pass connecting S3 buckets and DynamoDB tables to the gateway
endpoint for their service in the same region (spec, "Data stores").

Files to create:

- `backend/src/graph/gatewayEndpointEdges.ts`
- `backend/src/graph/gatewayEndpointEdges.test.ts`

Files to update: `buildNetworkGraph.ts`.

Tests to add:

- Edges exist only when a matching gateway endpoint exists. Service matching
  uses the endpoint service name's last segment, never a partition domain.

### 4. Placement

#### [x] Task 4.1 — Multi-AZ placement pass (45 min)

Add one placement pass (decision C6). A single resource whose attachments
span two or more subnets sits at VPC level, keeps `attachments`, and gets
`subnet-attachment` edges from the resource to each subnet. A resource with
one subnet sits in that subnet. Separate instances always stay in their own
subnets. Migrate the Milestone 1 interface-endpoint placement onto this pass.

Files to create:

- `backend/src/graph/placement.ts`
- `backend/src/graph/placement.test.ts`

Files to update: `buildNetworkGraph.ts`, `ec2Endpoints.ts`.

Tests to add:

- ALB, Multi-AZ RDS, EFS, and an interface endpoint across subnets sit at VPC
  level with one attachment edge per subnet.
- Two instances in different AZs stay separate in their subnets.
- Subnets from two VPCs on one resource produce a `placement-conflict`
  warning and Region-level placement, not a crash.
- Milestone 1 goldens are unchanged, or any change is called out.

#### [x] Task 4.2 — Regional-service band (45 min)

Place resources outside any VPC (S3, DynamoDB, non-VPC Lambda, public
OpenSearch) in a band inside their Region container (decision C5), and
extend the ELK adapter to lay the band out along the Region's edge.

Files to update:

- `backend/src/graph/placement.ts` (+ test)
- `frontend/src/diagram/layout.ts` (+ test)

Tests to add:

- Band nodes are inside the Region and outside every VPC; coordinates are
  deterministic from shuffled input.

### 5. Group nodes

#### [x] Task 5.1 — Group nodes in the graph (35 min)

Model Auto Scaling groups and EKS node groups as group nodes carrying member
counts. `graphSchema` rejects a `groupId` that does not reference a group
node.

Files to update:

- `shared/src/schema/node.ts`, `shared/src/schema/scan.ts` (+ tests)
- `backend/src/graph/buildNetworkGraph.ts` (+ test)

Tests to add:

- Member counts match the members present; dangling `groupId` is rejected.

#### [x] Task 5.2 — Collapsible group nodes on the canvas (50 min)

Render group nodes collapsed by default with "N instances". Enter or Space
toggles expansion. While collapsed, edges to members are drawn to the group.
Layout stays deterministic in both states.

Files to create:

- `frontend/src/diagram/nodes/GroupNode.tsx`
- `frontend/src/diagram/nodes/GroupNode.test.tsx`

Files to update: `flowModel.ts`, `layout.ts`, `ArchitectureCanvas.tsx` (+
tests).

Tests to add:

- The accessible name includes the count; keyboard toggling works.
- Collapsed edges reroute to the group, and expanding restores member edges.
- Built-app check: the group renders in the browser.

### 6. Security-group reachability

#### [x] Task 6.1 — Collect security groups (40 min)

Extend the EC2 collector with `DescribeSecurityGroups` and keep rules as
structured attributes on security-group records. Security groups are not
drawn as canvas nodes.

Files to create:

- `backend/src/collectors/ec2SecurityGroups.ts`
- `backend/src/collectors/ec2SecurityGroups.test.ts`
- `fixtures/aws/ec2/us-gov-west-1/security-groups.json`

Files to update: `ec2.ts`, `allowedCommands.ts`, `least-privilege.json`,
`shared/src/schema/scan.ts` (scan-level security-group table).

Tests to add:

- Ingress and egress rules with CIDR, IPv6, prefix-list, and referenced-group
  sources parse; unknown rule shapes warn.

#### [x] Task 6.2 — Compute per-resource reachability (55 min)

Add a pure function that summarizes, for each resource with security groups,
allowed inbound sources and outbound destinations with protocol and ports
(decision C11). It resolves referenced groups to the resources that carry
them. The result is stored as a typed attribute for the side panel and never
creates edges.

Files to create:

- `backend/src/graph/reachability.ts`
- `backend/src/graph/reachability.test.ts`

Files to update: `shared/src/schema/node.ts`, `buildNetworkGraph.ts`.

Tests to add:

- CIDR, prefix-list, referenced-group, and self rules; port ranges and
  all-traffic.
- `unknown` when security groups could not be read.
- The edge count is unchanged by reachability.

### 7. Interaction

#### [x] Task 7.1 — Side panel (55 min)

Add a Calcite side panel that opens on node selection (click, or Enter on a
focused node). It shows attributes, tags with read state ("Tags unknown"
distinct from "No tags"), reachability rows, and blackhole routes for route
tables. Escape closes it and returns focus to the node.

Files to create:

- `frontend/src/features/details/SidePanel.tsx`
- `frontend/src/features/details/SidePanel.test.tsx`

Files to update: `App.tsx`, `ArchitectureCanvas.tsx`, `calciteComponents.ts`.

Tests to add: open/close by mouse and keyboard, focus return, unknown-tags
state, reachability table, built-app check.

#### [x] Task 7.2 — Search (45 min)

Add search by name, resource ID, ARN, or tag value (decision C12) that
centers and highlights the match and selects it.

Files to create:

- `frontend/src/features/search/searchIndex.ts` (+ test)
- `frontend/src/features/search/SearchBox.tsx` (+ test)

Files to update: `ArchitectureCanvas.tsx`, `calciteComponents.ts`.

Tests to add: deterministic ranking (exact ID, then name, then tag); no match
state; keyboard selection centers the node.

#### [x] Task 7.3 — Minimap (30 min)

Show the React Flow minimap when the user zooms in past the threshold in
decision C13; hide it otherwise.

Files to update: `ArchitectureCanvas.tsx` (+ test).

Tests to add: visibility follows zoom; the minimap has an accessible label.

### 8. Icons

#### [x] Task 8.1 — Icon mapping for every new resource type (45 min)

Extend the manifest in `frontend/scripts/copy-aws-icons.mjs` with the icons
for every Milestone 2 node type from release 07312026. Use Group icons for the
Auto Scaling group container, Resource icons where one exists (for example
Elastic Load Balancing ALB/NLB, EC2 instance, RDS), and Service icons
otherwise (decision C17). Re-run the script; the vendor folder is still never
read at runtime.

Files to update: `frontend/scripts/copy-aws-icons.mjs`,
`frontend/public/assets/aws/*`, `frontend/src/diagram/awsIcons.ts`,
`frontend/src/diagram/ArchitectureCanvas.test.tsx`.

Tests to add:

- Every Milestone 2 node type resolves to a bundled, local icon listed in the
  07312026 manifest and present on disk.
- Bundled SVGs reference no remote resources.

### 9. Coverage

#### [x] Task 9.1 — Coverage banner (40 min)

Add a shared pure function that turns scan warnings into coverage text,
grouped by service then region with fixed wording. Only coverage codes count
(decision C14); findings such as `route-blackhole` do not. Add a canvas
banner that uses it. Exports will reuse the same function in Milestone 5.

Files to create:

- `shared/src/coverage.ts` (+ test)
- `frontend/src/features/coverage/CoverageBanner.tsx` (+ test)

Files to update: `shared/src/index.ts`, `App.tsx`.

Tests to add: grouping and wording; hidden with no coverage warnings;
announced politely; built-app check.

### 10. End-to-end golden

#### [x] Task 10.1 — ArcGIS Enterprise fixture account golden (55 min)

Assemble a scrubbed fixture account across all collectors: an ALB with a
target group of web hosts, and EC2 hosts for Portal, Server, Notebook, and the
data store, in two AZs. Add RDS PostgreSQL (Multi-AZ), S3 content and
object-store buckets, EFS, a gateway S3 endpoint, `ConnectsTo` tags
(recorded only), and one denied service. Run a mocked scan end to end and
compare the graph with a golden file.

Files to create:

- `fixtures/aws/accounts/arcgis-enterprise/` (per-service fixtures and README)
- `fixtures/golden/arcgis-enterprise-graph.json`
- `backend/src/scan/arcgisEnterprise.test.ts`

Tests to add:

- The graph equals the golden byte for byte.
- Every resource has a valid parent; the ALB, RDS, and EFS sit at VPC level
  with attachment edges; web hosts stay in their subnets.
- ALB → target group → web host edges exist. `ConnectsTo` produces no edges
  yet (Milestone 3).
- The denied service appears in the coverage text.
- The same fixtures with shuffled pages produce the identical golden.

Acceptance:

- The new golden is called out in the task summary.

## Milestone 2 completion gate

After Task 10.1, but not as a separate feature change:

- `npm run typecheck`, `npm run lint`, and `npm test` pass offline.
- `npm run build` succeeds, and the built app loads the ArcGIS fixture graph
  from cache in a browser with no console errors and no non-local requests.
- The least-privilege policy equals the registry's declared actions plus the
  identity actions, with no write, object-read, or secret-read action.
- No security-group edges are drawn; reachability appears only in the side
  panel.
- Decisions C1–C18 are confirmed or amended in `docs/DECISIONS.md`.
