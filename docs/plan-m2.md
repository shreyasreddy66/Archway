# Milestone 2 Plan — Full v1 inventory

Date: 2026-10-20

## Goal and boundaries

Extend the Milestone 1 skeleton to the full v1 inventory: every collector named
in the spec's least-privilege scope, the remaining network edges, multi-AZ
placement, Auto Scaling and EKS node-group grouping, a side panel with
security-group reachability, search with a minimap, and the coverage banner.
Milestone 2 is done when a full ArcGIS Enterprise fixture account draws with
every resource placed and any scan gaps shown.

This plan excludes sub-system views and `ConnectsTo` resolution (Milestone 3),
tag compliance and the Unassigned view (Milestone 4), exports and markings
(Milestone 5), and layout pinning, the fixture recorder, and Playwright
(Milestone 6). Each numbered task below is one change, is scoped to less than
one hour, and must stop after its own definition of done.

## Rules for every task

- Read `AGENTS.md` and `docs/SPEC.md` before starting the task.
- Do only the named task; do not begin the next task in the same change.
- Use strict TypeScript and no `any`.
- Do not contact AWS or read the developer's AWS configuration in tests.
- Add an AWS command to `backend/src/aws/allowedCommands.ts` and the
  least-privilege policy in the same change as the collector that first uses
  it; it must be a read-only `Describe*`, `List*`, or `Get*` call that never
  reads S3 objects or secrets.
- Every collector lives in `backend/src/collectors/<service>.ts`, declares its
  service, region scope, and IAM actions, and returns `{ nodes, edges,
  warnings }`. AccessDenied, throttling exhaustion, and region failure become
  sanitized warnings.
- Use scrubbed fixtures under `fixtures/aws/<service>/` that pass the
  scrubbing audit from Task 7.1 (synthetic IDs, documentation-range IPs, no
  credential-shaped keys).
- Graph-model fields are added in `shared` first and consumed from there.
- Run `npm run typecheck`, `npm run lint`, and `npm test` before finishing.
- Record any spec deviation or new product decision in `docs/DECISIONS.md` in
  the same change.
- In the task summary, give a one-line justification for every newly added npm
  package and state which files and tests changed.

## Decisions to settle before Task 1.1

These were left open by Milestone 1 or are not fixed by the spec. Resolve each
in `docs/DECISIONS.md` (they may be confirmed as-is) before implementation:

1. Review the Milestone 1 provisional decisions B1a and B3–B13.
2. Collector registry shape: one registry module that lists every collector
   definition and drives both scan orchestration and least-privilege policy
   generation.
3. Global S3 listing: which region issues `ListBuckets`, and how each bucket's
   region is read (`GetBucketLocation`) and attributed. (DynamoDB tables are
   regional and need no special handling.)
4. Regional-service band: which types sit in the Region container outside any
   VPC (S3, DynamoDB, Lambda without VPC config) and how ELK places them.
5. Security-group reachability model: which rule shapes are evaluated (CIDR,
   prefix list, referenced security group, self), how ports and protocols are
   summarized, and the panel's empty/unknown states.
6. ASG and EKS node-group collapse: default collapsed or expanded, and how
   edges to collapsed members are drawn.
7. Coverage banner wording and grouping (per service, per region, per code).

## Build plan

### 1. Collector framework and tags

#### Task 1.1 — Add the collector registry and run all collectors per region (50 min)

Introduce a typed collector definition (service, region scope `regional` or
`global`, IAM actions, `collect(context)`) and a registry listing the EC2
collector. Refactor `runScan` to run every registered collector per region
within the concurrency cap and merge results before graph building. Global
collectors run once.

Files to create:

- `backend/src/collectors/registry.ts`
- `backend/src/collectors/registry.test.ts`

Files to update:

- `backend/src/collectors/ec2.ts`
- `backend/src/scan/runScan.ts`
- `backend/src/scan/runScan.test.ts`

Tests to add:

- The registry lists the EC2 collector with its declared actions.
- Regional collectors run once per selected region; global collectors run once.
- A collector that throws is isolated as a warning without affecting others.
- The concurrency cap applies across collectors and regions.

Acceptance:

- Milestone 1 scan behavior and goldens are unchanged.

#### Task 1.2 — Generate the least-privilege policy from collector declarations (35 min)

Generate `backend/policies/least-privilege.json` from the registry plus the
identity actions, and make the allowlist test compare against the generated
document.

Files to create:

- `backend/scripts/generate-policy.ts`
- `backend/src/aws/policy.ts`
- `backend/src/aws/policy.test.ts`

Files to update:

- `backend/policies/least-privilege.json`
- `backend/src/aws/allowedCommands.test.ts`
- `backend/package.json`

Tests to add:

- The generated policy equals the checked-in file byte for byte.
- Every declared action is allowlisted and read-only; no `s3:GetObject`,
  `secretsmanager:GetSecretValue`, or decrypting `ssm:GetParameter`.
- The policy contains `sts:GetCallerIdentity` and `tag:GetResources` once any
  collector declares tag reads.

Acceptance:

- A collector cannot ship an action that is missing from the policy.

#### Task 1.3 — Read tags from the Resource Groups Tagging API (55 min)

Add the global-per-region tagging collector that pages `tag:GetResources` and a
pure merge that applies tags to nodes by ARN, marking nodes absent from the
response or in a denied region as `unknown` unless a per-service fallback
already supplied tags.

Files to create:

- `backend/src/collectors/tagging.ts`
- `backend/src/collectors/tagging.test.ts`
- `backend/src/graph/mergeTags.ts`
- `backend/src/graph/mergeTags.test.ts`
- `fixtures/aws/tagging/us-gov-west-1/get-resources.json`

Files to update:

- `backend/src/collectors/registry.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Paginated tag pages merge onto nodes by ARN.
- Tagging API tags win over inline tags; fallback tags survive when the API
  omits the resource.
- AccessDenied leaves tags `unknown` (not empty) and emits a warning.
- No tag key is hard-coded; the merge is prefix-agnostic.

Acceptance:

- Tag-read state is `known` only when a source actually returned tags.

Dependency justification to report: `@aws-sdk/client-resource-groups-tagging-api`
provides the tagging API required by the spec.

### 2. Compute and containers

#### Task 2.1 — Collect EC2 instances and security groups (55 min)

Extend the EC2 collector with instances (subnet placement, private IPs,
instance profile ARN, security-group IDs) and security groups (rules as node
attributes). Replace instance external stubs from Milestone 1 with real nodes
when the instance is collected.

Files to create:

- `backend/src/collectors/ec2Instances.ts`
- `backend/src/collectors/ec2Instances.test.ts`
- `backend/src/collectors/ec2SecurityGroups.ts`
- `backend/src/collectors/ec2SecurityGroups.test.ts`
- `fixtures/aws/ec2/us-gov-west-1/instances.json`
- `fixtures/aws/ec2/us-gov-west-1/security-groups.json`

Files to update:

- `backend/src/collectors/ec2.ts`
- `backend/src/collectors/ec2Routes.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Instances sit in their subnet with AZ, name fallback, and attributes.
- Route targets that are collected instances become edges to the real node,
  not stubs.
- Security groups are attributes/side-panel data only and produce no edges.
- Terminated instances are omitted.

Acceptance:

- No security-group edge or stub appears on the canvas.

#### Task 2.2 — Collect Auto Scaling groups and group their instances (50 min)

Add the Auto Scaling collector and set `groupId` on member instances.

Files to create:

- `backend/src/collectors/autoscaling.ts`
- `backend/src/collectors/autoscaling.test.ts`
- `fixtures/aws/autoscaling/us-gov-west-1/groups.json`

Files to update:

- `backend/src/collectors/registry.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- ASG nodes carry desired/min/max and instance count.
- Member instances get `groupId`; non-members do not.
- Groups spanning subnets sit at VPC level with attachment edges.

Acceptance:

- Graph validation rejects a `groupId` that references no node.

Dependency justification to report: `@aws-sdk/client-auto-scaling` provides
the required read-only Auto Scaling API.

#### Task 2.3 — Collect EKS clusters and node groups (50 min)

Add the EKS collector for clusters and managed node groups, linking node-group
instances by `groupId` through their Auto Scaling group.

Files to create:

- `backend/src/collectors/eks.ts`
- `backend/src/collectors/eks.test.ts`
- `fixtures/aws/eks/us-gov-west-1/clusters.json`

Files to update:

- `backend/src/collectors/registry.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Clusters with control-plane subnets sit at VPC level with attachments.
- Node groups collapse their instances via `groupId`.
- Denied `DescribeCluster` for one cluster warns without dropping others.

Dependency justification to report: `@aws-sdk/client-eks`.

#### Task 2.4 — Collect ECS clusters and services (45 min)

Add the ECS collector for clusters, services, and their awsvpc subnet
placement.

Files to create:

- `backend/src/collectors/ecs.ts`
- `backend/src/collectors/ecs.test.ts`
- `fixtures/aws/ecs/us-gov-west-1/clusters.json`

Files to update:

- `backend/src/collectors/registry.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Services with awsvpc networking attach to their subnets.
- Clusters without services still appear.
- Pagination across `ListServices` and batched `DescribeServices`.

Dependency justification to report: `@aws-sdk/client-ecs`.

#### Task 2.5 — Collect Lambda functions (40 min)

Add the Lambda collector. VPC-attached functions sit at VPC level with
attachment edges; others sit in the Region's regional-service band.

Files to create:

- `backend/src/collectors/lambda.ts`
- `backend/src/collectors/lambda.test.ts`
- `fixtures/aws/lambda/us-gov-west-1/functions.json`

Files to update:

- `backend/src/collectors/registry.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- VPC and non-VPC placement.
- Environment variables are never read or stored.

Acceptance:

- No function code, environment values, or layer content is fetched.

Dependency justification to report: `@aws-sdk/client-lambda`.

### 3. Load balancing

#### Task 3.1 — Collect load balancers, target groups, and targets (55 min)

Add the Elastic Load Balancing v2 collector for ALBs/NLBs, listeners (ports as
attributes), target groups, and registered targets, emitting `lb-target` edges
from load balancer to target in traffic direction.

Files to create:

- `backend/src/collectors/elb.ts`
- `backend/src/collectors/elb.test.ts`
- `fixtures/aws/elb/us-gov-west-1/load-balancers.json`

Files to update:

- `backend/src/collectors/registry.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Multi-AZ load balancers sit at VPC level with attachment edges.
- Instance, IP, and Lambda targets produce `lb-target` edges labelled with the
  target port; unknown IP targets become external stubs.
- Denied target health/registration reads warn without dropping the LB.

Dependency justification to report: `@aws-sdk/client-elastic-load-balancing-v2`.

### 4. Data stores

#### Task 4.1 — Collect RDS instances, clusters, and subnet groups (55 min)

Add the RDS collector. Single-AZ instances sit in their subnet; Multi-AZ
instances and clusters sit at VPC level with attachment edges from their DB
subnet group. Use `rds:ListTagsForResource` as the tag fallback.

Files to create:

- `backend/src/collectors/rds.ts`
- `backend/src/collectors/rds.test.ts`
- `fixtures/aws/rds/us-gov-west-1/instances.json`

Files to update:

- `backend/src/collectors/registry.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Single-AZ versus Multi-AZ placement.
- Engine, version, and instance class as attributes; no credentials or
  connection strings stored.
- Fallback tags when the tagging API omits the resource.

Dependency justification to report: `@aws-sdk/client-rds`.

#### Task 4.2 — Collect S3 buckets (bucket-level only) (45 min)

Add the global S3 collector for bucket names, regions, and tag fallback via
`GetBucketTagging`. S3 sits in the regional-service band of its bucket's
region and attaches to a gateway endpoint when one exists.

Files to create:

- `backend/src/collectors/s3.ts`
- `backend/src/collectors/s3.test.ts`
- `fixtures/aws/s3/buckets.json`

Files to update:

- `backend/src/collectors/registry.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Buckets outside the selected regions are omitted with a coverage note.
- `NoSuchTagSet` means known-empty tags; AccessDenied means unknown.
- The allowlist test proves `GetObject`, `ListObjects*`, and `HeadObject` are
  absent.

Dependency justification to report: `@aws-sdk/client-s3` (bucket-level calls
only).

#### Task 4.3 — Collect DynamoDB, EFS, ElastiCache, and OpenSearch (55 min; split if over)

Add one collector per service for tables (regional band, gateway-endpoint
attachment), file systems (mount targets as subnet attachments), cache
clusters/replication groups (subnet groups), and OpenSearch domains (VPC
subnets), with per-service tag fallbacks.

Files to create:

- `backend/src/collectors/dynamodb.ts`
- `backend/src/collectors/dynamodb.test.ts`
- `backend/src/collectors/efs.ts`
- `backend/src/collectors/efs.test.ts`
- `backend/src/collectors/elasticache.ts`
- `backend/src/collectors/elasticache.test.ts`
- `backend/src/collectors/opensearch.ts`
- `backend/src/collectors/opensearch.test.ts`
- `fixtures/aws/{dynamodb,efs,elasticache,opensearch}/us-gov-west-1/*.json`

Files to update:

- `backend/src/collectors/registry.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Multi-subnet resources sit at VPC level with attachment edges.
- Each service's AccessDenied path produces a warning.

Dependency justification to report: the four matching `@aws-sdk/client-*`
packages.

### 5. Network edges

#### Task 5.1 — Add VPC peering and transit gateway attachments (50 min)

Collect peering connections and transit gateway attachments, emitting
`peering` and `tgw-attachment` edges, and replace Milestone 1 stubs with real
transit gateway and peering nodes when collected.

Files to create:

- `backend/src/collectors/ec2Transit.ts`
- `backend/src/collectors/ec2Transit.test.ts`
- `fixtures/aws/ec2/us-gov-west-1/transit.json`

Files to update:

- `backend/src/collectors/ec2.ts`
- `backend/src/collectors/ec2Routes.ts`
- `backend/src/aws/allowedCommands.ts`

Tests to add:

- Cross-account peers become external stubs outside the account boundary.
- Routes to collected TGWs and peerings target real nodes.

#### Task 5.2 — Attach S3 and DynamoDB to gateway endpoints (35 min)

Add a pure graph pass that connects S3 buckets and DynamoDB tables to gateway
endpoints for their service in the same region.

Files to create:

- `backend/src/graph/gatewayEndpointEdges.ts`
- `backend/src/graph/gatewayEndpointEdges.test.ts`

Files to update:

- `backend/src/graph/buildNetworkGraph.ts`

Tests to add:

- Edges appear only when an endpoint for the matching service exists.
- Service matching uses the endpoint's service name suffix without hard-coding
  a partition domain.

### 6. Graph and layout

#### Task 6.1 — Place multi-AZ and regional resources (45 min)

Generalize the containment builder for VPC-level multi-AZ resources, the
regional-service band, and group (ASG/node group) membership, keeping output
deterministic.

Files to update:

- `backend/src/graph/buildNetworkGraph.ts`
- `backend/src/graph/buildNetworkGraph.test.ts`
- `shared/src/schema/scan.ts`
- `fixtures/golden/full-inventory-graph.json` (new)

Tests to add:

- Golden graph for the full-inventory fixture scan.
- Shuffled collector input yields byte-identical output.
- Dangling `groupId` and attachment references are rejected.

Acceptance:

- The new golden is called out in the task summary.

#### Task 6.2 — Lay out bands and collapsed groups (50 min)

Extend the ELK adapter with the regional-service band and collapsed group
nodes, preserving deterministic coordinates.

Files to update:

- `frontend/src/diagram/layout.ts`
- `frontend/src/diagram/layout.test.ts`
- `fixtures/golden/full-inventory-layout.json` (new)

Tests to add:

- Band nodes sit inside the Region but outside every VPC.
- Collapsed groups occupy one node; expanding re-lays out deterministically.
- Golden layout for the full-inventory graph.

### 7. Security-group reachability

#### Task 7.1 — Compute security-group reachability (55 min)

Add a pure function that, for each resource, summarizes allowed sources and
destinations with ports from its security groups' rules, resolving
referenced groups to the resources that carry them.

Files to create:

- `backend/src/graph/reachability.ts`
- `backend/src/graph/reachability.test.ts`

Files to update:

- `shared/src/schema/node.ts` (typed reachability attribute)
- `backend/src/graph/buildNetworkGraph.ts`

Tests to add:

- CIDR, prefix-list, referenced-group, and self rules.
- Port ranges, all-traffic, and protocol summaries.
- Unknown when security groups could not be read.

Acceptance:

- Reachability never produces canvas edges.

### 8. Frontend

#### Task 8.1 — Render all v1 resource types with bundled icons (45 min)

Extend the icon manifest and copy script with the Milestone 2 service and
resource icons from release 07312026 and map every new type.

Files to update:

- `frontend/scripts/copy-aws-icons.mjs`
- `frontend/public/assets/aws/*`
- `frontend/src/diagram/awsIcons.ts`
- `frontend/src/diagram/ArchitectureCanvas.test.tsx`

Tests to add:

- Every Milestone 2 node type resolves to a bundled, local icon from the
  recorded release.

#### Task 8.2 — Collapsible group nodes (45 min)

Render ASG and node-group nodes collapsed with an instance count and allow
keyboard-accessible expand/collapse.

Files to create:

- `frontend/src/diagram/nodes/GroupNode.tsx`
- `frontend/src/diagram/nodes/GroupNode.test.tsx`

Files to update:

- `frontend/src/diagram/flowModel.ts`
- `frontend/src/diagram/ArchitectureCanvas.tsx`

Tests to add:

- Collapsed by default with the member count in the accessible name.
- Enter/Space toggles expansion; edges to members reroute to the group when
  collapsed.

#### Task 8.3 — Side panel with attributes, tags, and reachability (55 min)

Add a Calcite side panel that opens when a node is selected (click or
keyboard) and shows attributes, tags with read state, and security-group
reachability.

Files to create:

- `frontend/src/features/details/SidePanel.tsx`
- `frontend/src/features/details/SidePanel.test.tsx`

Files to update:

- `frontend/src/App.tsx`
- `frontend/src/diagram/ArchitectureCanvas.tsx`

Tests to add:

- Opens from click and from keyboard selection; Escape closes and restores
  focus.
- Shows "Tags unknown" distinctly from no tags.
- Lists blackhole routes for route tables and reachability rows with ports.

#### Task 8.4 — Search, highlight, and minimap (50 min)

Add search by name, ID, or tag value that centers and highlights the match,
plus a minimap shown when zoomed in.

Files to create:

- `frontend/src/features/search/SearchBox.tsx`
- `frontend/src/features/search/SearchBox.test.tsx`
- `frontend/src/features/search/searchIndex.ts`
- `frontend/src/features/search/searchIndex.test.ts`

Files to update:

- `frontend/src/diagram/ArchitectureCanvas.tsx`

Tests to add:

- Deterministic ranking for exact ID, name, and tag matches.
- Selecting a result centers and highlights the node.
- Minimap visibility toggles with zoom level.

#### Task 8.5 — Coverage banner (40 min)

Add a canvas banner that names the services and regions that failed and why,
built by a shared pure function so later exports reuse the same text.

Files to create:

- `shared/src/coverage.ts`
- `shared/src/coverage.test.ts`
- `frontend/src/features/coverage/CoverageBanner.tsx`
- `frontend/src/features/coverage/CoverageBanner.test.tsx`

Files to update:

- `shared/src/index.ts`
- `frontend/src/App.tsx`

Tests to add:

- Groups warnings by service and region with fixed, sanitized wording.
- Hidden when the scan has no warnings; announced politely when present.

Acceptance:

- The coverage text comes from one shared function that exports will reuse.

#### Task 8.6 — Edge-kind legend toggles (35 min)

Add a legend that toggles edge kinds on and off without re-running layout.

Files to create:

- `frontend/src/diagram/EdgeLegend.tsx`
- `frontend/src/diagram/EdgeLegend.test.tsx`

Files to update:

- `frontend/src/diagram/ArchitectureCanvas.tsx`

Tests to add:

- Each edge kind present in the graph has a labelled toggle.
- Hiding a kind removes only those edges and keeps node positions.

### 9. End-to-end fixture account

#### Task 9.1 — Assemble the full ArcGIS Enterprise fixture account (50 min)

Combine the per-service fixtures into a scrubbed ArcGIS Enterprise-shaped
account (ALB, web, Portal, Server, Notebook, data store, RDS PostgreSQL, S3
buckets, EFS) and an integration test that runs a mocked scan through every
collector, caches it, and renders it.

Files to create:

- `fixtures/aws/accounts/arcgis-enterprise/README.md`
- `backend/src/scan/fullInventory.test.ts`
- `frontend/src/diagram/fullInventory.test.tsx`

Tests to add:

- Every fixture resource appears in the graph with a valid parent.
- A denied service yields a coverage banner naming it.
- The rendered canvas places every resource and shows no remote requests.

Acceptance:

- Milestone 2 completion gate below passes offline.

## Milestone 2 completion gate

After Task 9.1, but not as a separate feature change:

- `npm run typecheck`, `npm run lint`, and `npm test` pass offline.
- The full ArcGIS Enterprise fixture account renders with every resource
  placed, multi-AZ resources at VPC level, groups collapsed, and the coverage
  banner listing any denied service.
- The generated least-privilege policy matches the collectors' declared
  actions and contains no write or object/secret read action.
- No security-group edges are drawn; reachability appears only in the side
  panel.
- All new decisions are recorded in `docs/DECISIONS.md`.
