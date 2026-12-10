# Decisions Log

## 2026-10-20 — Milestone 1 skeleton details

### A1 — Best-effort account alias lookup

**Decision:** Add the read-only `iam:ListAccountAliases` action to
`backend/src/aws/allowedCommands.ts` and the least-privilege IAM policy. After
`sts:GetCallerIdentity`, attempt alias lookup. If it fails or is denied, omit
the alias silently and never block identity confirmation.

**Reason:** `GetCallerIdentity` does not return an alias, while the confirmation
screen should show one when the principal is permitted to read it. Alias access
must not become a prerequisite for scanning.

### A2 — One-time bootstrap URL and session cookie

**Decision:** The launcher opens a one-time bootstrap URL. The server exchanges
its token for an `HttpOnly`, `SameSite=Strict` session cookie and immediately
invalidates the URL token. No token is stored in localStorage or sessionStorage,
and bootstrap/session tokens are never logged.

**Reason:** This delivers the per-session secret to the launched browser without
leaving the reusable credential in browser-managed script storage or logs.

### A3 — Host, Origin, and Fetch Metadata policy

**Decision:** Static and SPA `GET` requests require a valid Host only. Every
`/api/*` request requires the session cookie and either an exact matching Origin
or `Sec-Fetch-Site: same-origin`; reject the request if neither is present.

**Reason:** Top-level navigation commonly omits Origin, while protected API
requests need an additional same-origin signal to prevent DNS rebinding and
cross-site use.

### A4 — Endpoint override file and precedence

**Decision:** Endpoint overrides live at
`~/.aws-diagrammer/endpoints.yaml`, with an injectable path for tests. The YAML
shape is `partition -> service -> region -> https URL`. A matching override wins
over SDK endpoint resolution and `AWS_USE_FIPS_ENDPOINT` for that service and
region. An absent file means no overrides.

**Reason:** A fixed, validated hierarchy keeps isolated/custom endpoints
deterministic and makes override precedence explicit.

### A5 — Credential-source precedence

**Decision:** If AWS credential environment variables are present, they win;
the UI displays `Using environment credentials` and disables profile selection.
Otherwise, use the selected profile, or the SDK default chain when no profile
is selected.

**Reason:** This preserves the spec's environment-first behavior while avoiding
a UI selection that would misleadingly appear to override active environment
credentials.

### A6 — Saved account targets

**Decision:** The account picker uses saved targets containing a label, profile,
and optional role ARN. Persist them in
`~/.aws-diagrammer/targets.json`. Never persist the external ID; request it anew
for each scan.

**Reason:** Reusable non-secret target metadata improves account selection while
keeping the external ID out of local storage.

### A7 — Region catalog source

**Decision:** Build the region picker from AWS SDK partition metadata plus any
regions named in `endpoints.yaml`. Do not call a region-discovery API.

**Reason:** This works offline, covers endpoint overrides and isolated
partitions, and avoids another AWS permission/call.

### A8 — EC2 collector module boundary

**Decision:** Use one public `backend/src/collectors/ec2.ts` collector with
small pure normalization modules for VPCs, subnets, routes, gateways, and
endpoints.

**Reason:** VPC networking is exposed through one collector per AWS service, as
required by the repository architecture rules, while pure modules keep each
unit small and testable.

### A9 — Route normalization

**Decision:** Omit `local` routes. Do not draw blackhole routes as edges; retain
them for the side panel and emit warnings. Include propagated routes. Label
prefix-list destinations with the prefix-list ID. Represent ENI, virtual private
gateway, and instance targets outside the collected inventory as external stub
nodes.

**Reason:** The graph stays focused on actionable traffic paths without hiding
broken or unsupported targets from review.

### A10 — Cache retention and locking

**Decision:** Keep the last five scans per account-plus-region-set. Use a
single-process in-memory lock per key and write atomically through a temporary
file followed by rename.

**Reason:** Region selections are distinct scan scopes; per-key serialization
prevents races while allowing unrelated scans to write concurrently.

### A11 — Job-style scan API

**Decision:** `POST /api/scans` returns a `jobId`.
`GET /api/scans/:jobId` returns status, per-region progress, and warnings.
Milestone 1 has no cancellation. A duplicate active scan for the same target
returns HTTP 409 with the existing `jobId`.

**Reason:** Regional progress and partial warnings need polling-friendly state,
and reusing an active job prevents duplicate AWS work.

### A12 — AWS Architecture Icons release and subset

**Decision:** Use AWS Architecture Icons package `Icon-package_04302026`, dated
April 30, 2026—the current package linked by the official AWS Architecture Icons
page when verified on 2026-10-20. Bundle only the network icons required by
Milestone 1.

**Reason:** Pinning the source package makes visual assets reproducible, while a
minimal checked-in subset supports fully offline runtime without unnecessary
files. AWS publishes icon packages quarterly and advises using the current set:
<https://aws.amazon.com/architecture/icons/>.

## 2026-10-20 — Autonomous run follow-ups

### B1 — Node 22 baseline (Node 20 is end-of-life)

**Decision:** Every workspace `package.json` declares `"engines": { "node": ">=22" }`.
This supersedes the "Node 20" baseline in `docs/SPEC.md` (stack table and
platform row); the spec is unchanged and should be updated by its owner.

**Reason:** Node 20 is end-of-life.

### B1a — Keep the `light-my-request@6.6.0` test pin (confirmed 2026-10-21)

**Decision:** The backend dev-dependency pin `light-my-request@6.6.0` stays.

**Reason:** Removing it was attempted. Newer releases depend on the ESM-only
`cookie@2`, and Jest 29's module runtime refuses to `require()` an ESM package
from Fastify's CommonJS `inject()` path ("Must use import to load ES Module")
on every Node version, including 22 and 25. The pin is therefore a Jest
limitation, not a Node 20 workaround. Jest 30 only supports `require(esm)` on
Node 24.9+, so upgrading Jest would not fix it on the Node 22 baseline either.
Revisit when the baseline reaches Node 24.9+ (then upgrade to Jest 30 and drop
the pin).

### B2 — AWS Architecture Icons 07312026

**Decision:** Use AWS Architecture Icons release 07312026, supplied locally in
`vendor/aws-icons/Icon-package_07312026.*`. Containers (Region, VPC, AZ,
subnets) use `Architecture-Group-Icons`, network resources (route table,
internet gateway, NAT gateway, endpoints) use `Resource-Icons`, and services use
`Architecture-Service-Icons`. Only the icons Milestone 1 needs are copied into
frontend assets by a script; the vendor folder is not read at runtime and is not
committed (it is git-ignored). Supersedes the package named in A12.

**Reason:** This is the release the project owner supplied; a copied subset
keeps the runtime offline and the repository small.

### B3 — Identity request shape (confirmed 2026-10-21)

**Decision:** `GET /api/identity` takes `region`, optional `profile`, and
optional `roleArn` as query parameters; the per-scan external ID travels only in
the `X-AWS-External-Id` request header. Unknown query fields are rejected.

**Reason:** The plan fixes the method as `GET`. Keeping the external ID out of
the URL keeps it out of browser history and any access log.

### B4 — Endpoint override lookup before the partition is known

**Decision:** Before `GetCallerIdentity`, the STS client's endpoint override is
found by service and region across all partitions in `endpoints.yaml` (region
names are unique across partitions). After identity, lookups use the partition
derived from the caller ARN.

**Reason:** The partition is read from the caller ARN (spec), so it cannot be
used to pick the STS endpoint that returns that ARN; no region-name heuristic is
introduced.

### B5 — Profile, region, and target API shapes (confirmed 2026-10-21)

**Decision:** `GET /api/profiles` returns `{ usingEnvironmentCredentials,
profileSelectionEnabled, profiles }`; with credential environment variables
active the list is empty and selection is disabled. `GET /api/regions` requires
`?partition=` and returns `{ regions }`. `GET /api/targets` returns `{ targets }`
and `PUT /api/targets` replaces the whole list with a strict `{ targets }` body.
SDK region metadata is read from the partition table bundled in
`@aws-sdk/core` (the SDK exports no listing API) and validated with Zod.

**Reason:** Simplest shapes that satisfy Task 6.2; whole-list replacement
matches the existing atomic target-store write.

### B6 — EC2 inline tags and collector warning codes (confirmed 2026-10-21)

**Decision:** Until the Resource Groups Tagging API collector exists, EC2
Describe responses are the per-service tag source. A present `Tags` array marks
tags `known`; an absent `Tags` field (EC2 omits it for untagged resources) marks
them `unknown`. Collector failures map to fixed, sanitized warnings with codes
`access-denied`, `throttled`, `invalid-response`, `region-failed`, and
`missing-parent`; raw SDK messages are never kept. If `DescribeVpcs` fails, the
region's subnets are skipped because they have no VPC to be drawn in.

**Reason:** Unreadable tags must be unknown, not empty, and warnings feed the
coverage banner without leaking ARNs or request details.

### B7 — External route-target stubs (confirmed 2026-10-21)

**Decision:** Route targets outside the collected inventory (ENIs, instances,
virtual private gateways, transit gateways, peering connections, egress-only,
carrier, and local gateways, and IGW/NAT gateways whose discovery failed) become
one stub node per target ID with ID `external:<partition>:<region>:<target-id>`,
type `external:<kind>`, unknown tag state, and no parent, so the graph builder
places them in the Region container. Routes whose target is a VPC endpoint are
left to the endpoint slice (Task 7.4).

**Reason:** A stub may be shared by several VPCs (a transit gateway), so the
Region is the only parent that is always correct; IDs stay deterministic.

### B8 — VPC endpoint placement and edge direction (confirmed 2026-10-21)

**Decision:** Gateway endpoints sit in their VPC and receive `endpoint` edges
from each subnet whose governing route table is listed on the endpoint or routes
to it (labelled with the prefix-list ID). Interface endpoints with one subnet sit
in that subnet; with several they sit at VPC level, list the subnets in
`attachments`, and emit `subnet-attachment` edges from the endpoint to each
subnet. When endpoint discovery fails, endpoint routes target
`external:vpc-endpoint` stubs.

**Reason:** Matches the spec's multi-AZ placement rule and its traffic-direction
rule for routed paths.

### B9 — Cache read API and quarantine (confirmed 2026-10-21)

**Decision:** `GET /api/scans/latest?accountId=&regions=a,b` returns
`{ status: "hit", scan, warnings }` or `{ status: "miss", warnings }` (HTTP 200
either way). `GET /api/scans?accountId=&regions=` lists `{ scanId, scannedAt }`
newest first, derived from file names. A cached file that fails schema
validation or contains credential-shaped fields is renamed with a `.corrupt`
suffix (never deleted), reported as a `cache-corrupt` warning, and the next
newest valid scan is returned.

**Reason:** Simplest shape for the scan-age header and offline load; quarantine
preserves evidence while keeping bad data out of the UI.

### B10 — Scan job API shape (confirmed 2026-10-21)

**Decision:** `POST /api/scans` takes a strict body `{ accountId, regions,
profile?, roleArn? }` plus the optional `X-AWS-External-Id` header and returns
`202 { jobId }` (or `409 { jobId }` for an active job on the same account and
normalized region set). `GET /api/scans/:jobId` returns `{ jobId, status,
accountId, regions, regionProgress[], warnings[], scanId?, error? }` with
status `queued | running | completed | failed`. The job re-confirms identity
(STS in the first sorted region) and fails with a fixed message if the account
differs from `accountId`. A region that throws is marked `failed`, adds a
`region-failed` warning, and the partial graph is still cached. Jobs live in
memory only.

**Reason:** Implements decision A11 with the smallest request surface; the
account check prevents scanning the wrong account after credentials change.

### B11 — Account form details (confirmed 2026-10-21)

**Decision:** The account form asks for a "Region for identity check"
(prefilled from the chosen profile's region) because STS needs a region before
region selection exists. The optional target account ID, when entered, must match
the confirmed identity or the confirm action is disabled. The external ID input
is a password-type field held only in component state.

**Reason:** Simplest flow that satisfies Task 10.2 without guessing a region.

### B12 — Region picker, polling, and scan age (confirmed 2026-10-21)

**Decision:** Regions are an accessible group of Calcite checkboxes listing
`/api/regions` for the confirmed partition. The initial selection is the saved
preference for the account (`localStorage` key
`aws-diagrammer.regions.<accountId>`, region names only), else the identity-check
region. Jobs are polled once per second. The header shows "No cached scan" or
"Scanned N minutes/hours/days ago"; a scan is "aged" from 24 hours.

**Reason:** Simplest accessible multi-select with Calcite components; 24 hours
matches a daily rescan habit and can be tuned later.

### B13 — Canvas rendering details (confirmed 2026-10-21)

**Decision:** The canvas uses React Flow 12 (`@xyflow/react`) with ELK
positions from Task 11.1, nodes placed relative to their parent container,
dragging disabled until layout pinning (later milestone), every node focusable
with an accessible name "<type> <name>", and a Calcite "Fit to screen" button
plus React Flow zoom controls. Subnets use the public subnet group icon when
`mapPublicIpOnLaunch` is true, otherwise the private one. Availability Zones are
dashed groups without an icon (the package has none). Route tables use the
"Route Table" resource icon. Unknown external target kinds fall back to the VPC
router icon. Jest loads React Flow's `.mjs` builds because its browser `.js`
build is ESM without `"type": "module"`.

**Reason:** Matches AWS reference-diagram conventions with the icons available
in release 07312026 and keeps the canvas keyboard accessible.

## 2026-10-21 — Milestone 2 open questions (recommended answers)

Confirmed by the project owner on 2026-10-21, after Milestone 2 was built,
together with the follow-ups C2a, C5a, C6a, and C12a.

### C1 — Collector framework (confirmed 2026-10-21)

**Decision:** Shared collector helpers (`collectPages`, `warningFor(service,
…)`, ARN builder, `applyTags`) live in `backend/src/collectors/common/`. A
typed registry lists every collector declaration and drives scan orchestration.
Each collector task still edits `allowedCommands.ts` and
`least-privilege.json` by hand; a test asserts the policy equals the
registry's declared actions plus the identity actions.

**Reason:** The spec keeps one collector per service. Hand-editing the policy
in the same task keeps each change reviewable, and the equality test stops
drift without a generator.

### C2 — Tag source precedence (confirmed 2026-10-21)

**Decision:** Tags from `tag:GetResources` win. A service's own tags (inline
Describe tags or calls such as `rds:ListTagsForResource` and
`s3:GetBucketTagging`) are used only when the Tagging API omits the resource or
is denied. A resource with no source is `unknown`. Matching is by exact ARN.
This replaces decision B6's interim rule that EC2 inline tags are
authoritative.

**Reason:** The spec names the Tagging API first with per-service fallback,
and unreadable tags must be unknown, not empty.

### C3 — Tagging API scope (confirmed 2026-10-21)

**Decision:** Call `GetResources` once per selected region with no
resource-type filter, and page fully. Results whose ARN matches no collected
node are ignored (they are resource types not inventoried in v1).

**Reason:** One unfiltered pass is cheaper than per-type calls and stays
correct as collectors are added.

### C4 — S3 bucket region (confirmed 2026-10-21)

**Decision:** S3 is a global collector. `ListBuckets` is called once through
the first selected region. Each bucket's region comes from `BucketRegion`,
falling back to `GetBucketLocation`; an empty `LocationConstraint` maps to the
partition's implicit global region read from SDK partition metadata (never
hard-coded). Buckets in unselected regions are omitted and counted in an
informational warning.

**Reason:** It honors per-bucket region without assuming the commercial
partition, and keeps a region-limited scan consistent.

### C5 — Regional-service band (confirmed 2026-10-21)

**Decision:** Resources not attached to a VPC (S3 buckets, DynamoDB tables,
non-VPC Lambda functions, public OpenSearch domains) are placed in a band
inside their Region container, outside every VPC, laid out by ELK along the
Region's bottom edge.

**Reason:** The spec places regional services "in a band along the region's
edge" without fixing the side; bottom keeps VPCs first in reading order.

### C6 — Multi-AZ placement (confirmed 2026-10-21)

**Decision:** Collectors report a resource's subnets as `attachments`; one
graph pass decides placement. Two or more subnets put the resource at VPC level
with `subnet-attachment` edges from the resource to each subnet. One subnet
puts it inside that subnet. Separate resources (EC2 instances, Aurora member
instances) always stay in their own subnets. An RDS instance with no reported
subnet resolves to the DB subnet group's subnet in its AZ; if that is
ambiguous, it goes to the AZ container. Subnets from two VPCs produce a
`placement-conflict` warning and Region-level placement. Interface endpoints
(decision B8) move onto this pass.

**Reason:** One rule for every service keeps the spec's multi-AZ placement
consistent and testable.

### C7 — Load balancer targets (confirmed 2026-10-21)

**Decision:** Target groups are nodes. `lb-target` edges run load balancer →
target group (labelled with listener port/protocol) → registered target
(labelled with target port). Instance and Lambda targets resolve to their
nodes. IP targets resolve to the collected resource owning that ENI/IP,
otherwise to an external stub. Unhealthy or draining targets keep their edge,
with the state in the label.

**Reason:** The spec draws "LB → target group → registered targets".

### C8 — Group nodes (confirmed 2026-10-21)

**Decision:** Auto Scaling groups and EKS managed node groups are group nodes
with member counts. Members carry `groupId`. A node group's backing Auto
Scaling group is not drawn separately; it is an attribute of the node group.
Groups render collapsed by default, and edges to members attach to the group
while collapsed.

**Reason:** It avoids double-drawing EKS capacity and matches "one
collapsible node with an instance count".

### C9 — EKS scope (confirmed 2026-10-21)

**Decision:** Collect clusters and managed node groups only. Do not call the
Kubernetes API, and do not draw pods, services, or Fargate profiles.
Self-managed nodes appear through their Auto Scaling groups.

**Reason:** Milestone 2 limits EKS to clusters and node groups, and the
Kubernetes API is not an AWS read-only endpoint.

### C10 — ECS scope (confirmed 2026-10-21)

**Decision:** Draw clusters and services, with desired and running counts and
awsvpc subnets as attachments. Tasks are not drawn; EC2-backed container
instances appear as ordinary EC2 instances.

**Reason:** Tasks churn between scans and would clutter the diagram;
services are the stable unit.

### C11 — Security-group reachability (confirmed 2026-10-21)

**Decision:** For each resource with security groups, list inbound sources
and outbound destinations with protocol and port range. Sources are CIDR
(IPv4/IPv6), prefix-list ID, referenced security group (expanded to the
resources carrying it), and "self". Protocol `-1` shows as "all traffic".
When the groups could not be read, the state is `unknown`. Network ACLs are
not evaluated in v1. No canvas edges are created.

**Reason:** The spec asks for allowed sources and destinations with ports in
the side panel only.

### C12 — Search matching (confirmed 2026-10-21)

**Decision:** Search is case-insensitive over name, resource ID, ARN, and tag
values; `key=value` matches a specific tag. Ranking: exact ID or ARN, then
exact name, then prefix, then tag-value matches, with ties broken by node ID.

**Reason:** The spec says "by name, ID, or tag"; deterministic ranking keeps
results testable.

### C13 — Minimap visibility (confirmed 2026-10-21)

**Decision:** Show the minimap when the zoom exceeds 1.5× the fit-to-screen
zoom; hide it at or below that.

**Reason:** The spec says the minimap "appears when zoomed in" without a
threshold.

### C14 — Coverage banner scope (confirmed 2026-10-21)

**Decision:** The banner counts only coverage warnings (`access-denied`,
`throttled`, `region-failed`, `invalid-response`), grouped by service then
region. Findings such as `route-blackhole`, `missing-parent`,
`missing-member`, and `placement-conflict` go to the side panel, not the
banner.

**Reason:** The banner tells you what was not scanned; findings about scanned
resources are a different kind of message.

### C15 — Scan concurrency across collectors (confirmed 2026-10-21)

**Decision:** The concurrency cap (default 8) applies to (collector, region)
units across all collectors. Global collectors (S3) run once. The tagging
collector runs per region alongside the others, and tags are merged after all
units finish.

**Reason:** One cap bounds API pressure regardless of how many collectors
exist.

### C16 — OpenSearch naming (confirmed 2026-10-21)

**Decision:** Use `@aws-sdk/client-opensearch`, IAM actions under the `es`
prefix (as the spec lists), and node type `opensearch:domain`. Legacy
Elasticsearch domains are returned by the same API and drawn the same way.

**Reason:** The spec lists `es`; the OpenSearch API covers both engines.

### C17 — Icon choice for Milestone 2 types (confirmed 2026-10-21)

**Decision:** Use the Group icon where AWS defines one (Auto Scaling group),
the Resource icon where one exists (ALB, NLB, EC2 instance, RDS instance,
EFS file system, and similar), and otherwise the Service icon (for example
EKS, ECS, Lambda, DynamoDB, ElastiCache, OpenSearch), all from release
07312026. Target groups use the Elastic Load Balancing Service icon unless the
release has a target-group Resource icon.

**Reason:** It follows the release's three icon families, as for Milestone 1.

### C18 — Deferred from Milestone 2 (confirmed 2026-10-21)

**Decision:** Edge-kind legend toggles (spec, "Diagram rendering") move to
Milestone 3, where `connects-to` edges make filtering necessary. Classic Load
Balancers, Gateway Load Balancers, and Lambda function URLs are not collected
in v1.

**Reason:** They are not in the Milestone 2 definition and add little before
sub-system views.

### C2a — Tagging API omissions (confirmed 2026-10-21)

**Decision:** `GetResources` returns only resources that have tags. For node
types the Tagging API covers (EC2 network and instance types, ELB, EKS, ECS,
Lambda, RDS, DynamoDB, S3, EFS, ElastiCache, OpenSearch; the list is
`taggingApiCoveredTypes`), a resource missing from a successful response is
recorded as known with no tags. Other types (for example Auto Scaling groups,
which the Tagging API does not cover) keep their per-service fallback state.
Containers and external stubs are never changed.

**Reason:** Without this, every untagged EC2 resource would stay "unknown"
and later be excluded from Orphaned and compliance results.

### C6a — Interface endpoints keep their collector placement (confirmed 2026-10-21)

**Decision:** The Task 4.1 placement pass places every resource that
collectors describe by `subnetIds`/`vpcId`/`az`. VPC endpoints keep the
placement the EC2 collector already applies (decision B8), which follows the
same rule; a test proves both give the same parent, attachments, and edges.
The plan's "migrate interface endpoints onto the pass" step was not done.

**Reason:** Migrating would rewrite passing Milestone 1 endpoint tests for no
behavior change. Revisit if the two rules ever need to differ.

### C5a — Regional band position (confirmed 2026-10-21)

**Decision:** The regional-services band is a `container:regional-services`
node inside each Region (ID `band:<partition>:<region>`), holding unplaced S3
buckets, DynamoDB tables, non-VPC Lambda functions, and public OpenSearch
domains. ELK partitioning lays it out after the Region's other children, so
it never overlaps a VPC. With no edges into the band, ELK stacks it below the
VPCs (the bottom edge recommended in C5); with edges it may sit beside them.
Other unplaced resources (for example transit gateways) stay directly in the
Region.

**Reason:** Partitioning is the deterministic ELK mechanism available
without custom post-layout moves; the spec only requires "a band along the
region's edge". Pinning it to one edge needs a post-layout step (Milestone 6
layout work).

### C12a — Substring search tier (confirmed 2026-10-21)

**Decision:** After the C12 tiers (exact ID/ARN, exact name, prefix, tag
value), search also matches names and IDs that merely contain the query,
ranked last with the reason "contains".

**Reason:** The Milestone 2 browser check showed that "web-02" found nothing
for "fixture-web-02"; people expect substring matches for names.

## 2026-10-21 — Milestone 3 open questions (recommended answers)

Reviewed by the project owner on 2026-10-21. D7 was amended; the others were
confirmed as proposed.

### D1 — One rules file in Milestone 3 (confirmed 2026-10-21)

**Decision:** Milestone 3 reads `~/.aws-diagrammer/tag-rules.yaml` when it
exists, and otherwise the bundled `config/tag-rules.example.yaml`. The app
shows a notice when the example is in use. Choosing a rules file per account
and reloading it without a page refresh are Milestone 4.

**Reason:** The spec's milestone order puts configurable rules files in
Milestone 4, but sub-system views need the tag keys now, and tag keys must
never be hard-coded. Loading only the `system` block is the smallest step
that satisfies both.

### D2 — Declared edges and views are computed at view time (confirmed 2026-10-21)

**Decision:** `ConnectsTo` resolution, external stubs, and sub-system views
are pure functions in `shared`, applied to the cached scan plus the rules
file. They are never stored in the cache. Exporters (Milestone 5) call the
same functions.

**Reason:** The spec requires that changing the prefix re-evaluates the
cached scan without a rescan. Keeping one implementation in `shared` follows
the graph-model rule.

### D3 — Type prefixes with a `:` delimiter (confirmed 2026-10-21)

**Decision:** When the ConnectsTo delimiter is `:`, a part exactly equal to a
known type prefix (`ec2`, `rds`, `s3`, `efs`, `elb`) binds to the following
part. `egis-datastore-01:rds:egis-pg-rds` is therefore two references, the
second typed `rds`. A lone trailing prefix is reported as malformed. A
resource literally named `rds` must be written with its prefix (`rds:rds`).

**Reason:** The spec's own examples use `rds:` inside a colon-delimited
value, so a plain split would break them.

### D4 — Ambiguous references draw no edge (confirmed 2026-10-21)

**Decision:** A bare reference that matches resources of more than one type
is flagged as ambiguous in the side panel and draws no edge until a type
prefix is added.

**Reason:** The spec says such references are flagged. Drawing a guessed
edge would make a wrong diagram look authoritative.

### D5 — External stub placement and identity (confirmed 2026-10-21)

**Decision:** Each distinct unresolved reference becomes one stub node, with
ID `external:declared:<reference>`, in a top-level container "Outside this
account" placed beside the Region containers. All callers of that reference
share the stub.

**Reason:** The spec draws unresolved targets outside the account boundary.
Sharing the stub keeps a typo visible as one node with several callers.

### D6 — Unassigned waits for Milestone 4 (confirmed 2026-10-21)

**Decision:** The Milestone 3 picker lists "All resources" and the
sub-system values with counts. The built-in Unassigned entry, with its
Orphaned and Untagged filters, is added in Milestone 4.

**Reason:** The spec's milestones put Unassigned with tag compliance in
Milestone 4.

### D7 — Untagged dependencies join the sub-system, flagged (confirmed 2026-10-21, amended)

**Decision:** While following dependencies (`lb-target` and `connects-to`
edges, outbound) from members, an untagged resource, or one with unknown
tags, joins as a member, and traversal continues through it. It is drawn with
a "needs a sub-system tag" badge (for unknown tags: "tags unreadable"), and
the side panel says the same. Only a resource tagged with a different
sub-system value stops traversal and is drawn as shared.

**Reason:** The spec says to follow dependencies "freely within the
sub-system" and to stop only at another sub-system, so untagged target groups
and data stores must not cut the chain. The owner chose to flag them so
missing tags are visible in the view, ahead of the Milestone 4 Untagged
filter.

### D8 — A target group and its load balancers are one inbound caller (confirmed 2026-10-21)

**Decision:** The one-hop inbound rule treats a target group and the load
balancers that forward to it as a single caller. Both are included, styled as
shared.

**Reason:** The spec's example includes "the ALB whose target group holds
the sub-system's web servers", which is two edges away from the web servers.

### D9 — Edge kinds that count as dependencies (confirmed 2026-10-21)

**Decision:** Only `lb-target` and `connects-to` edges are dependencies for
traversal and inbound callers. `route`, `endpoint`, `subnet-attachment`,
`tgw-attachment`, and `peering` edges are context only, and are shown when
both of their ends are visible.

**Reason:** Context infrastructure is the routing path only. Following
routing edges would pull whole VPCs into every view.

### D10 — Sub-system values are matched exactly (confirmed 2026-10-21)

**Decision:** Sub-system tag values are compared after trimming whitespace,
and are case-sensitive. `Maritime` and `maritime` are different values, and
both appear in the picker.

**Reason:** Showing both makes inconsistent tagging visible, which is what
the Milestone 4 compliance work then flags.

## 2026-10-21 — Milestone 3 autonomous run

### D3a — ARNs in a colon-delimited ConnectsTo value (confirmed 2026-10-21)

**Decision:** When the delimiter is `:`, a part equal to `arn` starts an ARN
that takes in the following fields: partition, service, region, account, and
the resource. The resource is one field, except that RDS, Lambda, and
ElastiCache resources take two (`db:name`) and Auto Scaling resources take
three. S3's empty region and account fields are kept. An ARN cut short is
reported as malformed. Lambda qualifiers (`function:name:alias`) are not
supported in this form.

**Reason:** The spec allows ARNs in a colon-delimited value, and ARNs
themselves contain colons. Counting fields per service is the only
deterministic way to rejoin them. A delimiter other than `:` avoids the
question entirely.

### D4a — Resolution details beyond the spec's tiers (confirmed 2026-10-21)

**Decision:**
- The first tier, exact ID or ARN, also matches a resource ID (the ARN's
  last segment, such as `i-…` or `fs-…`), except for RDS and S3, whose last
  segment is matched by their own tiers.
- After the spec's tiers (Name tag, RDS identifier, bucket name), a fifth
  tier matches the node's display name, so load balancers, target groups,
  and file systems can be named.
- A reference is ambiguous when its matches across all tiers span more than
  one node type, as the owner chose for D4. Otherwise the first tier with
  matches wins.
- Containers, external stubs, and group nodes (Auto Scaling groups, node
  groups) are never targets, so an Auto Scaling group sharing its members'
  Name fans out to the members instead of being ambiguous.
- A reference that matches only the caller is ignored.

**Reason:** Without these rules, instance IDs would not resolve, ELB names
could not be referenced, and every Auto Scaling group whose members share its
name would be flagged as ambiguous.

### D11 — Route tables in a view's context (amended 2026-10-21)

**Decision:** Milestone 4 records each subnet's route table, which the EC2
collector already receives in `DescribeRouteTables` associations. Explicit
associations are used, falling back to the VPC's main table. The table is
stored as a subnet attribute `routeTableId`, so a sub-system view's context
includes only the route tables of visible subnets.

Until then (Milestone 3 as built), the view includes every route table of
each visible VPC. Unchanged from the Milestone 3 rule:
- the subnets a multi-AZ resource attaches to;
- the routing path is followed from visible subnets and VPCs only;
- a group node takes the strongest role among its visible members.

**Reason:** The spec lists route tables as context, and showing every table
of a VPC is noisy. The owner chose to fix the data model in Milestone 4,
accepting one intended change to the network golden files.

## 2026-10-21 — Milestone 4 open questions (recommended answers)

Confirmed by the project owner on 2026-10-21, as proposed.

### E1 — Where rules files live (confirmed 2026-10-21)

**Decision:** Rules files are `*.yaml` files in `~/.aws-diagrammer/rules/`,
plus the legacy `~/.aws-diagrammer/tag-rules.yaml` and the bundled example.
The API identifies them by file name only, never by path.

**Reason:** "One file per system" needs a place to find several files. File
names keep paths and user names out of the browser.

### E2 — Reload is an explicit action (confirmed 2026-10-21)

**Decision:** "Reload rules" re-reads the active file on demand, and the file
is also re-read on every page load. There is no file watcher.

**Reason:** The spec asks for reload without a rescan, not live watching. A
watcher adds platform-specific behavior (Windows file locks, editors'
atomic saves) for little gain.

### E3 — Unknown tags are not violations (confirmed 2026-10-21)

**Decision:** A resource whose tags could not be read has compliance state
`unknown`. It is counted separately and never reported as missing keys.

**Reason:** The spec marks unreadable tags unknown, not empty. Calling them
violations would blame owners for a permission gap.

### E4 — The chip counts the current view (confirmed 2026-10-21)

**Decision:** The summary chip counts non-compliant resources in the drawn
view ("All resources", a sub-system, or Unassigned). Clicking it turns on
the tag overlay.

**Reason:** Owners of a sub-system care about their own resources. The
whole-account count is one click away on "All resources".

### E5 — Unassigned categories (confirmed 2026-10-21)

**Decision:** A resource is Untagged when a resource with a sub-system
reaches it through an `lb-target` or `connects-to` edge, discovered or
declared. Otherwise it is Orphaned. Resources with unreadable tags are
listed apart as "tags unreadable". Context types and `exempt.types` are
excluded.

**Reason:** The same dependency kinds as views (D9) keep "depends on"
consistent across the app.

### E6 — Created dates (confirmed 2026-10-21)

**Decision:** Collectors record `createdAt` only from fields already in the
responses they fetch (EC2 launch time, RDS create time, S3 creation date, and
similar). Lambda functions have no created date and show "unknown". No new
AWS commands.

**Reason:** The spec's Unassigned list has a created-date column, and the
least-privilege policy must not grow for it. EC2 `LaunchTime` is the last
start for stopped and restarted instances; the column says so in a tooltip.

### E7 — CSV safety and format (confirmed 2026-10-21)

**Decision:** The CSV follows RFC 4180 with CRLF line ends and UTF-8 without
a BOM. Cells starting with `=`, `+`, `-`, or `@` are prefixed with `'`.
Markings are the first and last lines, and the coverage note is the second
line when the scan was partial.

**Reason:** Inventory CSVs are opened in spreadsheets, where formula
injection through tag values is a known risk.

### E8 — CSV scope (confirmed 2026-10-21)

**Decision:** "Export CSV" exports the current view's claimable resources:
the whole account on "All resources", a sub-system's members and shared
resources, or the Unassigned list.

**Reason:** It matches what the user sees, and the account-wide export stays
available from "All resources".

### E9 — Tags column format (confirmed 2026-10-21)

**Decision:** Tags are written as `key=value` pairs joined by `; `, with keys
sorted and any `;` or `=` inside values escaped with a backslash. Unknown
tags are written as `unknown`.

**Reason:** It gives one column, as the spec lists, that is stable for
golden diffs and readable in a spreadsheet.

### E10 — Unassigned list sorting (confirmed 2026-10-21)

**Decision:** The default sort is category, then type, then name. Unknown
created dates sort last in both directions. Ties break by node ID.

**Reason:** Deterministic order keeps the CSV export and tests stable.

## 2026-10-21 — Milestone 4 autonomous run

### E1a — Rules file IDs and name collisions (PROVISIONAL – review)

**Decision:**
- A rules file's ID is its file name, matching
  `^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.ya?ml$`. Other names in the rules
  directory are skipped, including hidden files and names with spaces.
- When names collide, a file in `~/.aws-diagrammer/rules/` wins over the
  legacy `~/.aws-diagrammer/tag-rules.yaml`, which wins over the bundled
  `tag-rules.example.yaml`.
- Files that cannot be read are listed as invalid with the fixed reason "The
  file could not be read". Missing files are left out.

**Reason:** IDs that can never contain a path separator make path traversal
impossible by construction, and file names stay unique within one listing.

### E3a — Compliance scope details (PROVISIONAL – review)

**Decision:**
- Compliance applies to claimable resources only. That excludes context
  infrastructure (VPCs, subnets, route tables, gateways, endpoints),
  containers, external stubs, and `exempt.types`, which accept `*`
  wildcards.
- An allowed-values rule is checked only when its key is present; a missing
  key is a violation only when some rule requires it.
- `{prefix}` is expanded in both required keys and allowed-value keys.
- Unresolved ConnectsTo references are listed as `review` notes on the
  calling resource and never change its state. Ambiguous and malformed
  references stay in the side panel's ConnectsTo section and are not
  repeated here.

**Reason:** This follows the spec's own example file, which exempts route
tables and network ACLs, and its rule that external stubs are not compliance
errors. The run brief asks for unresolved references to be flagged for
review.

### E5a — "Depends on" for Untagged is outbound and transitive (PROVISIONAL – review)

**Decision:**
- A resource without a sub-system tag is Untagged when a homed resource
  reaches it by following `lb-target` or `connects-to` edges outbound,
  possibly through other resources without a home (including ones with
  unreadable tags). Example: homed ALB → untagged target group → untagged
  web host makes both the group and the host Untagged.
- A resource that only *calls* a homed resource is still Orphaned.
- Unreadable-tag resources are listed apart and never counted as Orphaned or
  Untagged.

**Reason:** This matches how sub-system views traverse (D7, D9). The spec's
"a homed resource depends on it" points from the homed resource toward the
untagged one. A caller with no home is exactly the kind of resource someone
should claim.

## 2026-10-21 — Milestone 5 open questions (recommended answers)

All entries below are PROVISIONAL – review. Confirm or amend before Milestone 5
Task 1.1.

### F1 — Exports show the view as drawn (PROVISIONAL – review)

**Decision:** Exports contain the current view exactly as drawn: the same
nodes, roles, collapsed or expanded groups, and visible edge kinds (the
legend applies). The tag overlay is exported only when it is on.

**Reason:** The spec exports "the current view". What-you-see-is-what-you-
export avoids a second layout and surprises.

### F2 — Icons are inlined (PROVISIONAL – review)

**Decision:** SVG, PNG, and PowerPoint exports inline the bundled AWS icons
as data URIs. They never link to local or remote files.

**Reason:** Exports must stand alone and stay offline. A file link breaks as
soon as the file leaves the machine.

### F3 — draw.io uses its built-in AWS 4 shapes (PROVISIONAL – review)

**Decision:** Vertices use draw.io's built-in `mxgraph.aws4.*` styles, and
Region, VPC, AZ, and subnet use the AWS 4 group shapes. Types without a
match, such as external stubs, use a plain rounded rectangle with the type
in the label.

**Reason:** The spec requires draw.io's built-in AWS library so the diagram
stays editable. Built-in shapes need no embedded images.

### F4 — Marking banner placement and contrast (PROVISIONAL – review)

**Decision:** On the canvas and in SVG, PNG, PowerPoint, and draw.io, the
marking is a full-width row above and below the diagram, filled with the
configured color. The text is black or white, whichever reaches at least
4.5:1 contrast.

**Reason:** The spec says markings appear at the top and bottom. A
configured color must stay readable.

### F5 — No webfonts in exports (PROVISIONAL – review)

**Decision:** SVG names the Calcite font stack and falls back to system sans
fonts. PNG renders with whatever font the browser has. No font is embedded
or fetched.

**Reason:** This keeps the app offline and exports small. Label metrics may
vary slightly between machines.

### F6 — PowerPoint diagram as an image (PROVISIONAL – review)

**Decision:** The diagram is placed as an SVG image with a PNG fallback;
editable shapes are phase 2, per the spec. Per-sub-system slides are
optional and off by default.

**Reason:** This follows the spec's PowerPoint row.

### F7 — Export file names (PROVISIONAL – review)

**Decision:** `<accountId>-<view>-<YYYYMMDD-HHmm>.<ext>`, where the view is
`all`, the sub-system value (with unsafe characters replaced by `-`), or
`unassigned`. The time is the scan time, not the export time.

**Reason:** Names sort by account and scan, and the same scan always gives
the same name.

### F8 — Coverage note placement (PROVISIONAL – review)

**Decision:** In the SVG, PNG, draw.io, and PowerPoint exports, the coverage
note is one line directly below the top marking. In CSV it is the second
line (E7).

**Reason:** A partial diagram must never look complete, and the note sits
next to the classification the reader sees first.

### F9 — Stable draw.io cell IDs (PROVISIONAL – review)

**Decision:** draw.io cell IDs are derived from node IDs (a stable hash),
and edge IDs from source, target, kind, and label.

**Reason:** Re-exporting the same view gives diffable files, and the golden
tests stay byte-exact.

### F10 — One shared stamp, tested per exporter (PROVISIONAL – review)

**Decision:** Every exporter takes `ExportStamp` from `exportStamp(rules,
warnings)` and never reads the rules or warnings itself. Each exporter's
tests assert the stamp's exact text appears, and nothing when the stamp is
empty.

**Reason:** AGENTS.md requires one shared function for markings and the
coverage note across all exports.

### F11 — Where exporters run (PROVISIONAL – review)

**Decision:** Every exporter is a pure function in `shared` (CSV, SVG,
draw.io) or a frontend module (PNG rasterizing and the PowerPoint
assembly, which need browser APIs and pptxgenjs). All of them run in the
browser on the drawn view, using the ELK geometry the canvas already
computed. The backend never exports: it has no layout, and exports must
match what the user sees (F1). Golden tests run in the frontend Jest suite,
with the real bundled ELK on the fixture graph.

**Reason:** Layout lives in the frontend, and moving ELK to the backend
would duplicate it. Pure exporters in `shared` keep them testable and
reusable by a future CLI.

### F12 — Golden strategy for binary formats (PROVISIONAL – review)

**Decision:** PowerPoint goldens compare the slide XML extracted from the
zip, not the zip bytes, because the zip and `docProps` carry creation
timestamps. PNG output is checked by its signature and pixel dimensions, not
by bytes, because rasterization depends on the browser's fonts and
antialiasing. SVG and draw.io goldens are byte-exact with LF line ends; CSV
goldens are byte-exact with CRLF (`-text`).

**Reason:** Byte goldens must be deterministic on every machine. Comparing
the parts that carry meaning still catches regressions in markings, the
coverage note, and structure.

## 2026-10-21 — Milestone 5 autonomous run

### F3a — AWS 4 shape names are unverified until opened in draw.io (PROVISIONAL – review)

**Decision:** The draw.io style table (`shared/src/export/drawioShapes.ts`)
uses AWS 4 library shape names as they appear in draw.io's sidebar, for
example `instance2`, `application_load_balancer`, `resourceIcon` with
`resIcon=eks`, and `group_vpc2`. The agent could not open draw.io, so
shapes the library does not have would show as blank boxes, but would still
be editable and still labelled. External route stubs reuse the nearest AWS 4
shape (a carrier gateway is drawn as an internet gateway, and local gateways
as a router). Declared stubs use the plain fallback box.

**Reason:** The spec requires draw.io's built-in AWS library, and nothing
may load from the network. A wrong shape name degrades only the icon. The
completion gate's manual draw.io check verifies the names.

### F6a — pptxgenjs 4.0.1 and how it is kept offline (PROVISIONAL – review)

**Decision:**
- `pptxgenjs@4.0.1` (MIT, exact pin) is a frontend dependency.
- Its only network code is the browser `XMLHttpRequest` path that loads
  images given by `path`. The exporter passes every image as a `data:` URI,
  and a test replaces `XMLHttpRequest` and `fetch` with throwing stubs while
  generating decks.
- `jszip@3.10.2`, already installed by pptxgenjs, is declared as a frontend
  dev dependency for tests that unpack decks.
- Jest maps `pptxgenjs` to its CommonJS build, as for React Flow, because
  its ESM build uses `.js` without `"type": "module"`.
- Slides use the 16:9 wide layout with the diagram as a PNG (F6).

**Reason:** The spec names pptxgenjs. Data-URI images keep exports offline
and standalone. The 4.x line is current and needs no native modules.

### F1a — Exports use default group and legend state (PROVISIONAL – review)

**Decision:** An export contains the current view's nodes and roles (the
whole account, a sub-system, or Unassigned), but with Auto Scaling and EKS
groups collapsed and every edge kind shown. The canvas's own expand and
legend toggles are not carried over. This narrows F1 ("as drawn").

**Reason:** Those toggles are transient canvas state. Carrying them would
mean lifting them out of the canvas, and would make the same view export
differently depending on clicks. Collapsed groups and all edges are the
canvas defaults, so a fresh view exports exactly as first drawn.

## 2026-10-21 — Milestone 6 open questions (recommended answers)

All entries below are PROVISIONAL – review. Confirm or amend before Milestone 6
Task 1.1.

### G1 — Where pins live (PROVISIONAL – review)

**Decision:** Pins are stored in `~/.aws-diagrammer/pins.json`, keyed by
account and view (`all`, the sub-system value, or `unassigned`). They are
served by the backend, which is the only process with file access.

**Reason:** The spec pins per account and view. The browser has no file
access, and `localStorage` would not survive a different port or profile.

### G2 — Pin mechanism (PROVISIONAL – review)

**Decision:** First try ELK's interactive layout with fixed positions for
pinned nodes. If that cannot keep both determinism and nesting, fall back to
a post-layout overlay that places pinned nodes and shifts overlapping new
nodes.

**Reason:** ELK-native pinning keeps edges routed around fixed nodes, and
the fallback keeps the milestone unblocked.

### G3 — What can be dragged (PROVISIONAL – review)

**Decision:** Only resources and group nodes are draggable, inside their
container. Regions, VPCs, AZs, and subnets are not. Keyboard users move a
focused node with the arrow keys plus Alt.

**Reason:** Dragging containers would fight the nested layout. Arrow-key
moves meet the accessibility rule.

### G4 — Scrubbing names and tags (PROVISIONAL – review)

**Decision:** Names and tag values are replaced with stable synthetic
values, such as `name-0042`. Tag keys are kept, and sub-system values map to
synthetic values consistently, so views still work. `ConnectsTo` values are
rewritten with the same name mapping.

**Reason:** Names and tags can be sensitive, and relationships must survive
for the fixture to be useful.

### G5 — The recorder is owner-run only (PROVISIONAL – review)

**Decision:** The recorder ships and is tested with mocks. The agent never
runs it, and recorded output is committed only after the built-in audit
passes.

**Reason:** This follows AGENTS.md hard rules 2 and 5.

### G6 — Playwright browser download (PROVISIONAL – review)

**Decision:** `@playwright/test` is a dev dependency only. Its Chromium
download happens at install time from the npm registry's postinstall (or a
pre-seeded cache), never at test time, and it is not part of the release
bundle.

**Reason:** The spec includes Playwright end-to-end tests, and the app
itself must stay offline. Development machines install from the registry.

### G7 — Visual snapshot tolerance (PROVISIONAL – review)

**Decision:** Snapshots allow a 1% pixel difference with a 0.2 color
threshold and are stored per platform.

**Reason:** Font rendering differs between machines, while layout
regressions still exceed the threshold.

### G8 — Release bundle format (PROVISIONAL – review)

**Decision:** The release is a folder (and a zip of it) holding the built
workspaces, production `node_modules`, `config/`, and `start.mjs`. The
`start` script skips the build step when `dist/` exists, and nothing is
fetched.

**Reason:** The spec has Node preinstalled, dependencies bundled, and
`npm start` as the entry point.

### G9 — Per-sub-system slides are opt-in (PROVISIONAL – review)

**Decision:** "One slide per sub-system" is a separate PowerPoint option,
off by default.

**Reason:** This follows F6 and the spec's "if chosen".

### G10 — Scan-time target check (PROVISIONAL – review)

**Decision:** The "500 resources, one region, under 60 s" target is checked
with a mocked-latency benchmark (fixtures replayed with a delay that
simulates the API), not against a real account.

**Reason:** The agent may not use real AWS. A mocked benchmark still guards
concurrency and pagination regressions.

## 2026-11-09 — Systems engineer feedback: scope changes

Source: systems engineer feedback on the prototype. Decided by the project
owner on 2026-11-09. `docs/SPEC.md` is not edited by agents, so these entries record
the deviation until the owner updates the spec.

### H1 — SQS, SNS, and EventBridge move into v1

**Decision:** SQS queues, SNS topics, and EventBridge (event buses and rules)
are in v1 scope, not phase 2. They are collected and drawn when in use.
"In use" still needs a definition from the owner (see US-3.2); route tables
do not reference these services, so the link has to come from another source,
such as tags, resource policies, or targets.

**Reason:** The systems engineer asked for messaging paths on the diagram.

**Deviation from spec:** the "Scope" table lists these as phase 2. Each new
collector needs its read-only commands added to `allowedCommands.ts`, its IAM
actions declared, and `backend/policies/least-privilege.json` regenerated.

### H2 — Kubernetes/EKS flows stay in phase 2

**Decision:** EKS clusters and node groups stay drawn as a single box, as in
v1. Ingress, web-tier, and namespace-level flows need the Kubernetes API and
remain phase 2.

**Reason:** Matches the spec. The systems engineer needs this as the
migration progresses, not now.

### H3 — Subnet public/private cue and instance ID on EC2 boxes (PROVISIONAL – review)
**Decision:** Subnet containers carry a text cue, "Public" or "Private", on the canvas
(a badge in the header) and in every export (SVG, PNG and PowerPoint through the
SVG, and draw.io, as "name · Public" in the container label). The existing
green/teal color and fill stay as a second cue. EC2 instance boxes show the Name
tag (or the instance ID when untagged) on line one and the instance ID on line two.
When the name already is the instance ID, line two keeps the type label instead
of repeating the ID. For instances, the ID takes the place of the type label.
The rule that classifies a subnet is the one the canvas and exports already used
(public when `mapPublicIpOnLaunch` is true); it now lives once in
`shared/src/nodeLabels.ts` (`subnetAccess`). It does not read route tables, so a
subnet with an Internet-gateway route but no auto-assign public IP shows as Private.
**CSV:** unchanged. The `id` column is the instance ARN, which ends in the instance
ID, and `name` is the Name tag. A separate subnet public/private column would
add a column beyond the spec's list (spec, "Caching and exports"), and subnets are
not inventory rows, so none was added. Owner to decide if a column is wanted.
**Reason:** Systems engineer story: tell public from private placement and find
the instance in the console. The cue is text, so it does not rely on color alone.
**Layout change (owner approved):** the first browser check showed instances covering the subnet header, hiding the name and the cue. Subnet containers now get `elk.padding` top=36, left/right/bottom=12 in `frontend/src/diagram/layout.ts` (`layoutOptionsFor`). Subnets are taller and boxes below them shift; layout stays deterministic. `WRITE_GOLDEN=1` regenerated `arcgis-enterprise-maritime.svg`, `.drawio` and `.pptx-slide1.xml`; the only differences beyond the label changes are shifted coordinates and sizes.
**Deviation from spec:** none. The node box stays 168x72.

### H4 — Subnet CIDR on labels (PROVISIONAL – review)
**Decision:** Each subnet label shows its IPv4 CIDR block after the Public/Private cue: a small text span in the canvas header (truncated with an ellipsis, full value in a tooltip) and "name · Public · 10.0.1.0/24" in the SVG, draw.io, PNG and PowerPoint exports (PNG and PPTX derive from the SVG). The screen-reader label reads "Subnet name, private, 10.0.1.0/24". A subnet with no CIDR shows no CIDR text and no separator. The value comes from `attrs.cidr` (already collected from DescribeSubnets); the rule lives once in `shared/src/nodeLabels.ts` (subnetCidr, subnetLabel, subnetAriaCue). No collector, fixture, allowed-command or IAM policy change.
**Layout change:** subnet containers get a minimum width from the one-line label length (about 40 px plus 7.5 px per character) in `frontend/src/diagram/layout.ts`, so the longer export label stays inside the box. The 36px top padding (H3) is unchanged. Subnets with one instance are wider, and boxes beside them shift; layout stays deterministic. WRITE_GOLDEN=1 regenerated `arcgis-enterprise-maritime.svg`, `.drawio` and `.pptx-slide1.xml`. The canvas header name is now single-line with an ellipsis so a narrow header cannot wrap.
**CSV:** unchanged. The inventory header is `type,id,name,region,az,vpc,subnet,tags,compliance`; subnet is the ID of the subnet a resource sits in, and there is no CIDR column. A new column would change every row and golden beyond the spec's list.
**IPv6:** not collected (the collector reads only CidrBlock), so only IPv4 is shown.
**Deviation from spec:** none.

### H5 — VPC ID and CIDR on labels (PROVISIONAL – review)

**Decision:** Each VPC container shows its name, VPC ID and IPv4 CIDR on the canvas header (two small spans after the name, each truncated with an ellipsis and a tooltip with the full value) and as "egis-vpc · vpc-0abc123 · 10.0.0.0/16" in the SVG, draw.io, PNG and PowerPoint exports (PNG and PPTX derive from the SVG). The screen-reader label reads "VPC egis-vpc, vpc-0abc123, 10.0.0.0/16". The ID is left out when the name already is the ID (a VPC with no Name tag is named by its ID), so it is never printed twice. A VPC with no CIDR shows no CIDR text and no separator. The rule lives once in `shared/src/nodeLabels.ts` (`vpcId`, `vpcCidr`, `vpcLabel`, `vpcAriaCue`, and `containerLabel`, which the SVG and draw.io exporters now call for every container). Values come from `attrs.resourceId` and `attrs.cidr`, which the EC2 collector already sets from DescribeVpcs. No collector, fixture, allowed-command or IAM policy change.
**Side panel:** unchanged. It already lists every node attribute, so a selected VPC shows `resourceId` and `cidr`; a test was added.
**CSV:** unchanged. The `vpc` column already holds the plain VPC ID for every resource inside a VPC. VPCs are not inventory rows and there is no CIDR column; a new column would change every row and golden beyond the spec's list.
**Layout:** unchanged (no minimum width for VPCs). A VPC's width is set by its availability zones and subnets and is far wider than the label. The canvas spans truncate with an ellipsis if a header is ever narrow.
**IPv6 and secondary CIDRs:** not collected (the collector reads only CidrBlock), so only the primary IPv4 CIDR is shown.
**Goldens:** `WRITE_GOLDEN=1` regenerated `arcgis-enterprise-maritime.svg` and `.drawio`; the only difference is the VPC label text. The PPTX slide XML golden does not contain container text (the diagram is an image) and did not change.
**Deviation from spec:** none.

### H6 — Name tag only on the diagram (PROVISIONAL – review)
**Decision:** The diagram shows only the `Name` tag. A node's `name` is the trimmed `Name` tag, else the resource ID (`nameFrom` in `backend/src/collectors/common/collect.ts`), and every renderer (canvas nodes, screen-reader labels, SVG, PNG, PPTX, draw.io) draws `node.name` and never `node.tags`. The label rules stay in `shared/src/nodeLabels.ts`.
**Audit result:** no leak was found, so there is no source change. The full tag set remains only in the side panel (`frontend/src/features/details`) and the CSV inventory tags column; both are unchanged. Search matches tag values but shows only the word "tag" as the match reason, never a tag key or value.
**Documented exceptions that stay:** the sub-system label on shared nodes, the "Needs a sub-system tag" and "Tags unreadable" flag text, the Public/Private cue, the instance ID, the VPC ID, and the CIDR.
**Guard tests:** a node with 45 sentinel tags (`SENTINEL-KEY-n` / `SENTINEL-VALUE-n`) plus a `Name` tag, and one with sentinel tags and no `Name`, are checked in the canvas flow model (data and aria label, plus one rendered canvas), `toSvg`, and `toDrawio`. Each output must contain the Name (or the resource ID as fallback) and no sentinel key or value.
**Goldens:** none changed.
**Deviation from spec:** none.
