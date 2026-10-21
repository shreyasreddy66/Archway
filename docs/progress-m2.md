# Milestone 2 Progress

NEXT: Milestone 3 Task 1.1 (docs/plan-m3.md)

## Run summary

Milestone 2 is complete: every task and the completion gate are done, and docs/plan-m3.md is written.

- **Completed:** all plan tasks 1.1–10.1 (tagging; the 12 collectors; LB,
  transit, peering, and gateway-endpoint edges; multi-AZ placement and the
  regional band; groups; SG reachability; side panel, search, and minimap;
  icons; coverage banner; ArcGIS Enterprise end-to-end golden).
- **Blocked:** none.
- **Provisional decisions (DECISIONS.md, "PROVISIONAL – review"):** C1–C18,
  C2a, C5a, C6a, C12a.
- **Commands added to the allowlist:**
  - tag:GetResources
  - ec2: DescribeInstances, DescribeTransitGateways,
    DescribeTransitGatewayAttachments, DescribeVpcPeeringConnections,
    DescribeSecurityGroups
  - autoscaling: DescribeAutoScalingGroups
  - elasticloadbalancing: DescribeLoadBalancers, DescribeListeners,
    DescribeTargetGroups, DescribeTargetHealth
  - eks: ListClusters, DescribeCluster, ListNodegroups, DescribeNodegroup
  - ecs: ListClusters, DescribeClusters, ListServices, DescribeServices
  - lambda: ListFunctions
  - rds: DescribeDBInstances, DescribeDBClusters, DescribeDBSubnetGroups
  - dynamodb: ListTables, DescribeTable
  - s3: ListAllMyBuckets, GetBucketLocation, GetBucketTagging
  - elasticfilesystem: DescribeFileSystems, DescribeMountTargets,
    DescribeMountTargetSecurityGroups
  - elasticache: DescribeCacheClusters, DescribeCacheSubnetGroups,
    DescribeReplicationGroups
  - es: ListDomainNames, DescribeDomains
- **Completion gate (2026-10-21):**
  - `npm run typecheck`, `npm run lint`, `npm test` (543 backend, 99
    frontend, 50 shared), and `npm run build` pass.
  - The built app loaded the ArcGIS fixture graph from cache (stub server, no
    AWS):
    - all 28 nodes rendered;
    - the banner showed "es: us-gov-west-1 (access denied)";
    - no console errors and no non-local requests.
  - The least-privilege policy equals the declared actions plus the identity
    actions: 45 actions, all Describe/List/Get except `sts:AssumeRole` for
    identity. No write, object-read, or secret-read action.
  - No security-group edges are drawn.
  - Added `.gitattributes` (`fixtures/** text eol=lf`), because
    `core.autocrlf` would otherwise break the byte-for-byte golden tests on a
    fresh clone.
- **Remaining:**
  - Decisions C1–C18 (with C2a, C5a, C6a, C12a) were confirmed on
    2026-10-21. D1–D10 were reviewed; D7 was amended to flag untagged
    dependencies.
  - Milestone 3 is planned in `docs/plan-m3.md`, with D1–D10 in
    DECISIONS.md.
- **Review first:**
  1. The new golden `fixtures/golden/arcgis-enterprise-graph.json` and the
     ArcGIS fixture account. Its Server ConnectsTo value is written as
     `…:rds:egis-pg-rds:…`, which only parses as intended under D3.
  2. The S3 implicit-global-region parse of the SDK partitions file.
  3. The C2a tagging-covered types.
  4. Endpoint placement duplication (C6a).
  5. Regional band position (C5a).
  6. Reachability semantics.
  7. The UI checks used a stub server only; nothing ran against real AWS.

## Task log

### Task 1.1 — Tagging API collector and shared tag helper

- Summary: Added the regional tagging collector (`taggingCollector`,
  `collectTaggingRegion`) that pages `GetResources` by `PaginationToken` into
  an ARN → tags map; any failure marks the region's tags unavailable with a
  sanitized `tagging` warning. Added the shared `applyTags` helper: Tagging
  API tags win, per-service tags are the fallback, untagged resources of
  covered types become known-empty (decision C2a), and everything else stays
  unknown. Added a generic fixture harness (`replayPages`,
  `isolatedClientConfig`, `loadFixturePages`, token-aware `pageForToken`) and
  moved the scrubbing audit to `fixtureAudit.ts`, extended with the real ID
  shapes Milestone 2 needs (pcx, tgw-attach, fs, fsmt, lt, and others). The
  EC2 mock now delegates to the harness.
- Files: `backend/src/collectors/tagging.ts` (+ test),
  `backend/src/collectors/common/tags.ts` (+ test),
  `backend/src/collectors/test/fixtureHarness.ts` (+ test),
  `backend/src/collectors/test/fixtureAudit.ts` (+ test),
  `backend/src/collectors/test/ec2Mock.ts`, `fixtures/aws/tagging/**`,
  `backend/src/aws/allowedCommands.ts` (+ test expectation),
  `backend/policies/least-privilege.json`, `docs/DECISIONS.md`,
  `backend/package.json`, lockfile.
- Tests: tag precedence, fallback, known-empty for covered types, unknown for
  uncovered types and denied/missing regions, exact-ARN matching, unchanged
  containers/stubs, prefix-agnostic keys; collector paging, empty region,
  denied/throttled/failed/malformed responses, unknown region, reordered
  pages, declared action; harness replay, deep copies, unmocked command,
  unknown region, no network/default credentials; audit over every AWS
  fixture plus real-shape and synthetic cases. Milestone 1 EC2 tests pass
  unchanged. 449 tests pass.
- Commands added to the allowlist: `tag:GetResources` (`GetResourcesCommand`).
- New dependencies: `@aws-sdk/client-resource-groups-tagging-api@3.1153.0`
  supplies the Tagging API the spec names as the primary tag source.
- Golden files: none.

### Task 1.2 — Shared collector helpers

- Summary: Added `backend/src/collectors/common/collect.ts` with the shared
  `RegionContext`, `resourceArn` (partition from identity), `tagsSchema` and
  `readTags`, `nameFrom`, `definedAttrs`, `compareText`, `warningFor(service,
  …)`, `collectPages`, and a single-call `collectCall`. The EC2 collector
  (`ec2.ts`, `ec2Common.ts`) and the tagging collector now delegate to these;
  behavior is unchanged.
- Files: `backend/src/collectors/common/collect.ts` (+ test), `ec2.ts`,
  `ec2Common.ts`, `tagging.ts`.
- Tests: warning mapping for every error family and service with no raw
  message; non-Error rejections; paging order, stop at the first failing page,
  malformed page; single-call wrapper; ARN building for an isolated partition
  and S3's empty-region form; inline tag reading; name fallback and attribute
  filtering. All Milestone 1 collector tests and goldens pass unchanged.
  466 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 1.3 — Collector registry and scan wiring

- Summary: Added `collectors/registry.ts`, a typed list of collector
  definitions (declaration plus `collect(environment)`) holding EC2 and
  tagging, with `declaredActions()` (registry plus identity actions),
  `collectorUnits()` (regional collectors once per region, global collectors
  once), and the production `registryCollectorUnits()`, which resolves
  credentials once per job and builds partition-aware, adaptive-retry client
  configs per unit. `runScan` now schedules (collector, region) units under one
  concurrency cap (decision C15), tracks per-region progress across units,
  turns a thrown unit into a `region-failed` warning for that service, and
  applies Tagging API tags with `applyTags` before graph building. The
  Milestone 1 `createRegionCollector` form still works, so existing scan tests
  are unchanged. The launcher uses the registry.
- Files: `backend/src/collectors/registry.ts` (+ test),
  `backend/src/scan/runScan.ts`, `backend/src/server/start.ts`.
- Tests: registry contents; policy equals declared plus identity actions, all
  allowlisted; unit expansion for regional and global collectors; cap of 2
  across 4 units proven with explicit start/release barriers (3 consecutive
  green runs); a throwing collector isolated as warnings while another
  collector's nodes are cached; end-to-end registry scan with mocked EC2 and
  tagging clients puts API tags on EC2 nodes, fills a subnet's missing inline
  tags, and marks an untagged VPC known-empty. 471 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 2.1 — EC2 instances

- Summary: The EC2 collector now pages `DescribeInstances` (pure
  `ec2Instances.ts`). Instances sit in their subnet (falling back to the VPC),
  carry type, state, private IP, instance-profile ARN, security-group IDs, and
  ENI IDs, are sorted by ID, and drop terminated/shutting-down states. Routes
  whose target is a collected instance or an ENI owned by one now point at
  the instance node instead of an external stub; blackhole routes still emit
  no edge.
- Files: `backend/src/collectors/ec2Instances.ts` (+ test), `ec2.ts`,
  `ec2Routes.ts`, `test/ec2Mock.ts` (+ test covers the new operation),
  `ec2Endpoints.test.ts` (expected type list now includes `ec2:instance`),
  `fixtures/aws/ec2/us-gov-west-1/instances.json`,
  `fixtures/aws/ec2/us-gov-east-1/empty.json`, `allowedCommands.ts` (+ test
  expectation), `least-privilege.json`.
- Tests: standard collector tests (paginated normalization, empty region,
  denied/throttled/failed/malformed, reversed pages, declared and allowlisted
  action) plus terminated omitted and stopped kept, ENI-target route resolved
  to the instance, no edge for blackhole routes to a collected instance,
  orphaned instance reported, no user-data/console/password action
  allowlisted. 483 tests pass.
- Commands added to the allowlist: `ec2:DescribeInstances`
  (`DescribeInstancesCommand`).
- New dependencies: none.
- Golden files: none.

### Task 2.2 — Auto Scaling groups

- Summary: Added the Auto Scaling collector (`autoscaling:group` nodes with
  capacity, launch template, sorted subnet IDs, member instance IDs, and
  instance count; inline tags known). Member linking happens after merge in
  a new graph pass `assignGroupMembers` (wired into `buildNetworkGraph`): it
  sets `groupId` on member instances, records `memberCount`, lets EKS node
  groups win over their backing groups (decision C8), and warns
  `missing-member` for listed instances that were not collected. Group
  subnets stay attributes until the Task 4.1 placement pass. Added
  `standardCollectorSuite.ts` so every collector ships the same standard
  tests.
- Files: `backend/src/collectors/autoscaling.ts` (+ test),
  `backend/src/graph/groups.ts` (+ test), `buildNetworkGraph.ts`,
  `collectors/registry.ts` (+ test: registry list, mocked-collector subset
  for the end-to-end case), `collectors/test/standardCollectorSuite.ts`,
  `fixtures/aws/autoscaling/**`, `allowedCommands.ts` (+ test expectation),
  `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite; group details; known-empty tags; member
  assignment, missing-member warning, node-group precedence, malformed lists,
  pass wired into graph building. 498 tests pass.
- Commands added to the allowlist: `autoscaling:DescribeAutoScalingGroups`.
- New dependencies: `@aws-sdk/client-auto-scaling@3.1153.0` (read-only Auto
  Scaling API required by the spec).
- Golden files: none.

### Task 2.3 — Elastic Load Balancing v2

- Summary: Added the ELB v2 collector. ALBs and NLBs become
  `elb:load-balancer` nodes (type, scheme, state, sorted subnet and
  security-group IDs, listeners, and `listenerTargets` linking each listener
  port to its target groups, including forward configs). Target groups become
  `elb:target-group` nodes (protocol, port, target type, VPC, load balancers,
  and registered targets with health state from `DescribeTargetHealth`).
  Gateway Load Balancers are skipped (decision C18). Denied listener or health
  reads keep the resource, mark `targetsKnown: false`, and warn. Tags come
  from the Tagging API (inline state unknown). Placement waits for Task 4.1,
  edges for Task 3.1.
- Files: `backend/src/collectors/elb.ts` (+ test), `registry.ts` (+ test),
  `fixtures/aws/elb/**`, `allowedCommands.ts` (+ test expectation),
  `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite (Marker/NextMarker paging); gateway LB
  skipped; listener and listener-target attributes; target group details and
  target states; denied listener/health reads; target groups survive a denied
  LB listing. 510 tests pass.
- Commands added to the allowlist: `elasticloadbalancing:DescribeLoadBalancers`,
  `DescribeListeners`, `DescribeTargetGroups`, `DescribeTargetHealth`.
- New dependencies: `@aws-sdk/client-elastic-load-balancing-v2@3.1153.0`
  (read-only ELB v2 API required by the spec).
- Golden files: none.

### Task 2.4 — EKS clusters and managed node groups

- Summary: Added the EKS collector (`ListClusters` → `DescribeCluster`,
  `ListNodegroups` → `DescribeNodegroup`; no Kubernetes API, decision C9).
  Clusters record version, status, VPC, control-plane subnets, and security
  groups; node groups record scaling config, instance types, subnets, and
  backing Auto Scaling group names. EKS tag maps are read as known tags. The
  graph group pass now folds an Auto Scaling group that backs a node group
  into the node group (instance IDs, count, ASG ARNs) and removes it from the
  graph, so node-group membership wins (decision C8). This replaces the plan's
  "autoscaling.ts defers to node groups" step with a graph-level fold, so the
  two collectors stay independent.
- Files: `backend/src/collectors/eks.ts` (+ test), `backend/src/graph/groups.ts`,
  `registry.ts` (+ test), `fixtures/aws/eks/**`, `allowedCommands.ts` (+ test
  expectation), `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite (`nextToken` paging); cluster and node
  group details and tag maps; one denied `DescribeNodegroup` keeps the rest;
  no Fargate/add-on/Kubernetes actions; backing ASG folded and node-group
  membership assigned. 522 tests pass.
- Commands added to the allowlist: `eks:ListClusters`, `eks:DescribeCluster`,
  `eks:ListNodegroups`, `eks:DescribeNodegroup`.
- New dependencies: `@aws-sdk/client-eks@3.1153.0` (read-only EKS API).
- Golden files: none.

### Task 2.5 — ECS clusters and services

- Summary: Added the ECS collector: `ListClusters` → `DescribeClusters`
  (with tags), then per cluster `ListServices` → `DescribeServices` in batches
  of 10 (with tags). Services record launch type, desired/running counts, and,
  for awsvpc networking only, subnets and security groups. ECS's lowercase
  `key`/`value` tags are read as known. Tasks are never listed (decision C10).
- Files: `backend/src/collectors/ecs.ts` (+ test), `registry.ts` (+ test),
  `fixtures/aws/ecs/**`, `allowedCommands.ts` (+ test expectation),
  `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite; batching 12 services as 10 + 2 (the mock
  rejects batches over 10); awsvpc vs non-awsvpc services and tags; clusters
  kept when service listing is denied; no task actions. 534 tests pass.
- Commands added to the allowlist: `ecs:ListClusters`, `ecs:DescribeClusters`,
  `ecs:ListServices`, `ecs:DescribeServices`.
- New dependencies: `@aws-sdk/client-ecs@3.1153.0` (read-only ECS API).
- Golden files: none.

### Task 2.6 — Lambda functions

- Summary: Added the Lambda collector (`ListFunctions` with Marker paging).
  Functions record runtime, package type, architectures, and, when
  VPC-attached, VPC, subnets, and security groups; non-VPC functions carry no
  subnets, so the placement pass puts them in the regional band (decision C5).
  The response schema parses only these fields, so environment variables are
  discarded and never stored. Tags come from the Tagging API.
- Files: `backend/src/collectors/lambda.ts` (+ test), `registry.ts` (+ test),
  `fixtures/aws/lambda/**` (one fixture carries a synthetic environment
  variable to prove it is dropped), `allowedCommands.ts` (+ test expectation),
  `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite; VPC vs non-VPC attributes; environment
  values absent from output; only `ListFunctions` declared. 545 tests pass.
- Commands added to the allowlist: `lambda:ListFunctions`.
- New dependencies: `@aws-sdk/client-lambda@3.1153.0` (read-only Lambda API).
- Golden files: none.

### Task 2.7 — RDS instances and Aurora clusters

- Summary: Added the RDS collector (`DescribeDBSubnetGroups`,
  `DescribeDBClusters`, `DescribeDBInstances`, Marker paging, in parallel).
  It records placement inputs per decision C6:
  - Multi-AZ standalone instances and Aurora clusters list every subnet in
    their DB subnet group.
  - Single-AZ and Aurora member instances list the one subnet-group subnet in
    their AZ.
  - When that subnet is ambiguous, only the AZ is kept.

  Engine, version, class, status, endpoint, security groups, and cluster
  membership are attributes. Master usernames and credentials are never
  parsed. Tags come from the inline `TagList` (known). A separate
  `ListTagsForResource` fallback was not needed, because RDS describes return
  tags inline.
- Files: `backend/src/collectors/rds.ts` (+ test), `registry.ts` (+ test),
  `fixtures/aws/rds/**`, `allowedCommands.ts` (+ test expectation),
  `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite; Multi-AZ and cluster subnet spans;
  single-AZ and member subnet resolution; ambiguous AZ; master username never
  stored; denied subnet-group read keeps instances. 558 tests pass.
- Commands added to the allowlist: `rds:DescribeDBInstances`,
  `rds:DescribeDBClusters`, `rds:DescribeDBSubnetGroups`.
- New dependencies: `@aws-sdk/client-rds@3.1153.0` (read-only RDS API).
- Golden files: none.

### Task 2.8 — DynamoDB tables

- Summary: Added the DynamoDB collector (`ListTables` with
  `ExclusiveStartTableName`/`LastEvaluatedTableName` paging, then
  `DescribeTable` per table). Tables record status, billing mode, and replica
  regions; item counts and item data are never kept or read. Tables carry no
  subnets, so placement puts them in the regional band. Tags come from the
  Tagging API.
- Files: `backend/src/collectors/dynamodb.ts` (+ test), `registry.ts`
  (+ test), `fixtures/aws/dynamodb/**`, `allowedCommands.ts` (+ test
  expectation), `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite; table attributes without item counts; one
  failed `DescribeTable` keeps the others; no item-reading action
  allowlisted. 569 tests pass.
- Commands added to the allowlist: `dynamodb:ListTables`,
  `dynamodb:DescribeTable`.
- New dependencies: `@aws-sdk/client-dynamodb@3.1153.0` (read-only DynamoDB
  table metadata).
- Golden files: none.

### Task 2.9 — S3 buckets with per-bucket region

- Summary: Added the global S3 collector (decision C4). `ListBuckets` runs
  once through the first selected region (ContinuationToken paging). Each
  bucket's region comes from `BucketRegion`, else `GetBucketLocation`, and an
  empty constraint maps to the partition's implicit global region, read from
  the SDK partition table by the new `loadImplicitGlobalRegion` (no
  hard-coded region). Buckets in unselected regions are omitted and counted
  in an `outside-regions` warning. Bucket tags come from `GetBucketTagging`
  through a client in the bucket's own region:
  - a tag set means known tags;
  - `NoSuchTagSet` means known-empty;
  - any other failure means unknown, with one `access-denied` warning.

  Bucket ARNs carry the confirmed partition. The registry's `clientConfig`
  now accepts an optional region. The standard test suite maps commands to
  IAM actions through the allowlist (`ListBuckets` → `s3:ListAllMyBuckets`).
- Files: `backend/src/collectors/s3.ts` (+ test), `backend/src/aws/regions.ts`
  (+ test), `registry.ts` (+ test), `test/standardCollectorSuite.ts`,
  `fixtures/aws/s3/**`, `allowedCommands.ts` (+ test expectation),
  `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite; region resolution order including the
  implicit region; out-of-scope omission and inclusion when selected; tag
  states; per-bucket-region tagging clients; implicit regions for all four
  partitions; no object-level command importable or allowlisted. The import
  guard correctly rejected a test that imported `GetObjectCommand`; the test
  now checks it by name. 584 tests pass.
- Commands added to the allowlist: `s3:ListAllMyBuckets` (`ListBucketsCommand`),
  `s3:GetBucketLocation`, `s3:GetBucketTagging`.
- New dependencies: `@aws-sdk/client-s3@3.1153.0` (bucket-level calls only).
- Golden files: none.

### Task 2.10 — EFS file systems and mount targets

- Summary: Added the EFS collector: `DescribeFileSystems` (Marker paging),
  then per file system `DescribeMountTargets` and, per mount target,
  `DescribeMountTargetSecurityGroups`. Each file system is one node with
  state, performance/throughput mode, encryption, VPC, one subnet per mount
  target (placement input), merged security groups, and a mount-target
  attribute list. Names come from `Name`, then the Name tag, then the ID.
  A denied mount-target read keeps the file system with
  `mountTargetsKnown: false`.
- Files: `backend/src/collectors/efs.ts` (+ test), `registry.ts` (+ test),
  `fixtures/aws/efs/**`, `allowedCommands.ts` (+ test expectation),
  `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite; multi-AZ mount targets produce one file
  system with sorted subnets and security groups; ID name fallback and
  known-empty tags; denied mount-target read. 595 tests pass.
- Commands added to the allowlist: `elasticfilesystem:DescribeFileSystems`,
  `elasticfilesystem:DescribeMountTargets`,
  `elasticfilesystem:DescribeMountTargetSecurityGroups`.
- New dependencies: `@aws-sdk/client-efs@3.1153.0` (read-only EFS API).
- Golden files: none.

### Task 2.11 — ElastiCache clusters and replication groups

- Summary: Added the ElastiCache collector (`DescribeCacheSubnetGroups`,
  `DescribeCacheClusters`, `DescribeReplicationGroups`, in parallel, Marker
  paging):
  - **Replication groups** absorb their member clusters (never drawn
    separately). They record engine, node type, Multi-AZ, encryption flags,
    sorted member IDs, the subnet group's VPC and subnets (VPC-level
    placement), and member security groups.
  - **Standalone clusters** list the subnet-group subnet in their AZ when
    unambiguous.

  Auth tokens are never parsed.
- Files: `backend/src/collectors/elasticache.ts` (+ test), `registry.ts`
  (+ test), `fixtures/aws/elasticache/**`, `allowedCommands.ts` (+ test
  expectation), `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite; member folding and group attributes;
  standalone AZ subnet; no auth-token data. 606 tests pass.
- Commands added to the allowlist: `elasticache:DescribeCacheClusters`,
  `elasticache:DescribeCacheSubnetGroups`,
  `elasticache:DescribeReplicationGroups`.
- New dependencies: `@aws-sdk/client-elasticache@3.1153.0` (read-only
  ElastiCache API).
- Golden files: none.

### Task 2.12 — OpenSearch domains

- Summary: Added the OpenSearch collector (`ListDomainNames`, then
  `DescribeDomains` in batches of five; IAM prefix `es`, decision C16).
  Domains record engine version (OpenSearch or legacy Elasticsearch), cluster
  size, zone awareness, and, for VPC domains, VPC, subnets, and security
  groups. Public domains carry no subnets, so they go to the regional band.
  Deleted domains are skipped. Access policies are never parsed.
- Files: `backend/src/collectors/opensearch.ts` (+ test), `registry.ts`
  (+ test), `fixtures/aws/opensearch/**`, `allowedCommands.ts` (+ test
  expectation), `least-privilege.json`, `backend/package.json`, lockfile.
- Tests: standard collector suite (reordering via reversed domain-name
  order, since the listing is unpaginated); VPC/public/deleted handling;
  batches of five (the mock rejects larger batches); access policies absent.
  617 tests pass.
- Commands added to the allowlist: `es:ListDomainNames`, `es:DescribeDomains`.
- New dependencies: `@aws-sdk/client-opensearch@3.1153.0` (read-only
  OpenSearch API).
- Golden files: none.

### Task 3.1 — Load balancer → target group → target edges

- Summary: Added the pure graph pass `loadBalancerEdges`, wired into
  `buildNetworkGraph`. It emits `lb-target` edges in traffic direction
  (decision C7):
  - load balancer → target group, labelled with each listener's protocol and
    port (one edge per listener);
  - target group → registered target, labelled with the target port, plus the
    state when it is not healthy.

  Targets resolve as follows:
  - instance targets to the collected instance;
  - Lambda targets to the function node;
  - IP targets to the instance with that private IP;
  - anything else to an `external:<kind>` stub (partition and region taken
    from the target group ARN), so no edge dangles.

  Listeners pointing at uncollected target groups emit nothing.
- Files: `backend/src/graph/loadBalancerEdges.ts` (+ test),
  `backend/src/graph/buildNetworkGraph.ts`.
- Tests: two-hop edges and labels; draining/unavailable targets kept as
  labelled stubs; valid graph with no dangling references; identical output
  from shuffled input. 621 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 3.2 — Transit gateway attachments and VPC peering

- Summary: The EC2 collector now also pages `DescribeTransitGateways`,
  `DescribeTransitGatewayAttachments`, and `DescribeVpcPeeringConnections`
  (pure `ec2Transit.ts`):
  - **Nodes:** transit gateways become `ec2:transit-gateway` (Region-level)
    and active peerings become `ec2:vpc-peering-connection`. Deleted,
    rejected, failed, and expired ones are skipped.
  - **Edges:** VPC attachments become `tgw-attachment` edges (VPC → transit
    gateway, labelled with the attachment ID). Peerings become `peering`
    edges (requester VPC → accepter VPC, labelled with the peering ID).
  - **Stubs:** gateways and VPCs in other accounts or regions are stubs that
    record the owner account, a cross-account flag, and the remote region.
  - **Routes:** routes to collected transit gateways and peerings now target
    those nodes instead of stubs (generic `extraTargets` route input).
- Files: `backend/src/collectors/ec2Transit.ts` (+ test), `ec2.ts`,
  `ec2Routes.ts`, `test/ec2Mock.ts` (+ test), fixtures
  `transit-gateways.json`, `transit-gateway-attachments.json`,
  `vpc-peering-connections.json`, `route-tables.json` (two routes added to
  the main table: to the peering and to the hub gateway), `us-gov-east-1/empty.json`,
  `allowedCommands.ts` (+ test expectation), `least-privilege.json`.
  Four existing tests were narrowed to what they check, without loosening
  them:
  - `ec2Endpoints.test.ts`: the expected type list gains the two new types.
  - `ec2Routes.test.ts`: the stub test now selects its three route stubs.
  - `ec2Routes.test.ts` and `ec2.test.ts`: the "no edges after a partial
    failure" checks now look at route and endpoint edges only, because
    transit and peering edges do not depend on the failed calls.
- Tests: node normalization and skipped states; attachment edges (non-VPC
  skipped); cross-account stubs and peering edges; routes target real nodes;
  denied reads warn and fall back to stubs; valid graph; declared actions.
  627 tests pass.
- Commands added to the allowlist: `ec2:DescribeTransitGateways`,
  `ec2:DescribeTransitGatewayAttachments`, `ec2:DescribeVpcPeeringConnections`.
- New dependencies: none.
- Golden files: none.

### Task 3.3 — S3 and DynamoDB to gateway endpoints

- Summary: Added the pure graph pass `gatewayEndpointEdges`, wired into
  `buildNetworkGraph`. Each gateway VPC endpoint whose service-name last
  segment is `s3` or `dynamodb` gets an `endpoint` edge to every bucket or
  table in the same region (endpoint → data store, traffic direction).
  Interface endpoints and other regions are ignored; no partition domain is
  assumed.
- Files: `backend/src/graph/gatewayEndpointEdges.ts` (+ test),
  `backend/src/graph/buildNetworkGraph.ts`.
- Tests: same-region matching for both services; no edges without a gateway
  endpoint or from interface endpoints; service parsing independent of the
  partition domain; pass wired into graph building. 631 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 4.1 — Multi-AZ placement pass

- Summary: Added the pure pass `placeResources`, wired into
  `buildNetworkGraph` after grouping and load-balancer edges. It places every
  resource that collectors describe by `subnetIds`, `vpcId`, and `az`
  (decision C6):
  - one subnet puts the resource in that subnet (taking its AZ);
  - several subnets in one VPC put it at VPC level, with sorted
    `attachments` and resource → subnet `subnet-attachment` edges, and drop
    any single AZ;
  - no resolvable subnet falls back to the AZ container, if one exists, then
    the VPC;
  - subnets in two VPCs produce a `placement-conflict` warning and
    Region-level placement.

  Already-placed nodes and resources without network attributes are
  untouched. Interface endpoints keep their collector placement (decision
  C6a, provisional).
- Files: `backend/src/graph/placement.ts` (+ test),
  `backend/src/graph/buildNetworkGraph.ts`, `docs/DECISIONS.md`.
- Tests: ALB, Multi-AZ RDS, EFS, and interface endpoint across subnets;
  separate single-AZ instances; AZ-container and VPC fallbacks;
  two-VPC conflict; untouched nodes; equivalence with the EC2 endpoint
  placement; valid graph. Milestone 1 goldens unchanged. 641 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none changed.

### Task 4.2 — Regional-service band

- Summary: After placement, unplaced S3 buckets, DynamoDB tables, non-VPC
  Lambda functions, and public OpenSearch domains move into a per-region
  `container:regional-services` band (`band:<partition>:<region>`, named
  "Regional services") inside the Region container. Other unplaced resources
  stay directly in the Region. The ELK adapter activates partitioning on
  Region containers and puts the band in the last partition, so it never
  overlaps a VPC. Without edges it lands below the VPCs; with edges it may sit
  beside them (decision C5a, provisional; this differs from C5's
  bottom-edge recommendation). The frontend treats the band as an
  icon-less dotted container.
- Files: `backend/src/graph/placement.ts` (+ test),
  `backend/src/graph/buildNetworkGraph.ts`, `frontend/src/diagram/layout.ts`
  (+ test), `frontend/src/diagram/flowModel.ts`, `awsIcons.ts`,
  `frontend/src/styles.css`, `docs/DECISIONS.md`.
- Tests: band assignment for the four types, VPC Lambda and transit gateway
  untouched, no band when unneeded, valid graph; ELK partition options,
  band and child parents, identical layout from shuffled input, no overlap
  with the VPC using the real ELK engine. Minimal layout golden unchanged.
  644 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none changed.

### Task 5.1 — Group nodes in the graph

- Summary: `groupNodeTypes` (EKS node group, then Auto Scaling group) now
  lives in `shared`, and `graphSchema` rejects a `groupId` that is dangling or
  points at a non-group node. The backend group pass uses the shared list.
  Member counts (`memberCount`) were already recorded by the Task 2.2 pass and
  match the members present.
- Files: `shared/src/schema/node.ts`, `shared/src/schema/scan.ts` (+ test),
  `shared/src/index.ts`, `backend/src/graph/groups.ts`.
- Tests: valid group membership accepted; dangling and non-group `groupId`
  rejected; existing member-count tests unchanged. 645 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 5.2 — Collapsible group nodes on the canvas

- Summary: Added the pure `collapseGroups`, which hides members of collapsed
  groups and redraws their edges to the group (deduplicated, no self-loops).
  Layout runs on the visible graph, so positions stay deterministic for each
  collapse state. Also added `memberCountOf` and `GroupNode` (icon, name,
  "Auto Scaling group · N instances", and a toggle button with `aria-expanded`
  whose name includes the count). The canvas holds the set of expanded groups
  (collapsed by default, decision C8). The React Flow node type is
  `resourceGroup`, because `group` is a built-in type with its own frame
  styling; the built-app check caught that frame.
- Files: `frontend/src/diagram/groups.ts`, `nodes/GroupNode.tsx` (+ test),
  `flowModel.ts`, `ArchitectureCanvas.tsx`, `frontend/src/styles.css`.
- Tests: collapse hides members and reroutes, dedupes, and drops self-loops;
  expanded groups unchanged; member count fallback; collapsed by default with
  the count in the accessible name; focusable toggle expands and collapses.
  Built-app check: a stubbed local server (no AWS) served a cached scan with
  an Auto Scaling group; the group rendered collapsed with "2 instances",
  expanded to show both members, and logged no console errors. 650 tests
  pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 6.1 — Collect security groups

- Summary: The EC2 collector now pages `DescribeSecurityGroups` (pure
  `ec2SecurityGroups.ts`). Groups are normalized into a new shared
  `securityGroupSchema`: ID, name, region, VPC, and ingress/egress rules with
  protocol, ports, IPv4/IPv6 CIDRs, prefix lists, and referenced groups, all
  sorted. Rules with no recognizable source are dropped with an
  `unknown-rule` warning. The table travels as an optional `securityGroups`
  field on `CollectorResult` and `Scan` (optional, so scans cached before
  Milestone 2 stay valid). It is merged and sorted by `buildNetworkGraph` and
  written by `runScan`. Security groups are never canvas nodes or edges.
- Files: `shared/src/schema/securityGroup.ts`, `shared/src/schema/scan.ts`,
  `shared/src/index.ts`, `backend/src/collectors/ec2SecurityGroups.ts`
  (+ test), `ec2.ts`, `test/ec2Mock.ts` (+ test),
  `backend/src/graph/buildNetworkGraph.ts`, `backend/src/scan/runScan.ts`,
  `fixtures/aws/ec2/us-gov-west-1/security-groups.json`, `us-gov-east-1/empty.json`,
  `allowedCommands.ts` (+ test expectation), `least-privilege.json`.
- Tests: paging into a sorted, schema-valid table; CIDR, IPv6, prefix-list,
  referenced-group, and self rules; unknown-shape rule reported; no canvas
  nodes/edges; denied read; scan valid with and without the table. 656 tests
  pass.
- Commands added to the allowlist: `ec2:DescribeSecurityGroups`.
- New dependencies: none.
- Golden files: none.

### Task 6.2 — Compute per-resource reachability

- Summary: Added a shared `reachabilitySchema` and the pure
  `computeReachability`, wired into `buildNetworkGraph` after placement.
  Every resource with `securityGroupIds` gets a `reachability` attribute:
  inbound sources and outbound destinations with protocol and port text
  (`all`, single port, or range), deduplicated and sorted (decision C11).
  Peers are classified as follows:
  - CIDRs, IPv6 ranges, and prefix lists are listed as-is;
  - referenced groups expand to the resources carrying them (with names);
  - a group nothing carries stays a security-group peer;
  - a group referencing itself is "self".

  The state is "unknown" when any of the resource's groups were not read.
  No edges are created.
- Files: `shared/src/schema/reachability.ts`, `shared/src/index.ts`,
  `backend/src/graph/reachability.ts` (+ test),
  `backend/src/graph/buildNetworkGraph.ts`.
- Tests: CIDR/IPv6/all-traffic entries; referenced-group expansion,
  prefix lists, self, and an uncarried group; unknown when groups are missing;
  untouched resources without groups; port formatting; identical edge set with
  and without reachability. 662 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 7.1 — Side panel

- Summary: Added `SidePanel` (an `aside` named "Resource details" in the
  shell's end panel). It shows the name, type, ID, region, and AZ, every
  attribute in compact text, tags with "Tags unknown" distinct from "No
  tags", and Inbound/Outbound reachability tables (peer, protocol, ports, via
  group) or "Reachability unknown". For route tables it also lists blackhole
  routes. The canvas selects a node on click or on Enter when the node
  itself is focused. The panel focuses its heading on open; Escape or "Close
  details" closes it and returns focus to the node.
- Files: `frontend/src/features/details/SidePanel.tsx` (+ test),
  `frontend/src/diagram/ArchitectureCanvas.tsx`, `frontend/src/App.tsx`,
  `frontend/src/styles.css`.
- Tests: attributes, tags, and reachability tables with ports; unknown vs no
  tags; unknown reachability and blackhole routes; heading focus, Escape and
  button close; compact attribute text; canvas selection by click and by
  Enter. Built-app check with a stubbed local server (no AWS): Enter on an
  expanded group member opened the panel with attributes, tags, and
  reachability; Escape closed it and focus returned to the node; no console
  errors. 668 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 7.2 — Search

- Summary: Added `searchNodes` (decision C12): case-insensitive over name,
  resource ID, ARN, and tag values. `key=value` matches one tag. Ranking is
  exact ID/ARN/resource ID, then exact name, then prefix, then tag value, with
  ties broken by node ID. Region/AZ/band containers are excluded, and results
  are limited to 10. `SearchBox` (Calcite input, labelled result buttons, and
  a "No matching resources" status) sits in the canvas toolbar. Choosing a
  result:
  - expands the result's collapsed group if needed;
  - highlights and selects the node, which opens the side panel;
  - centers the viewport on it once it is laid out.
- Files: `frontend/src/features/search/searchIndex.ts` (+ test),
  `SearchBox.tsx` (+ test), `frontend/src/diagram/ArchitectureCanvas.tsx`,
  `frontend/src/styles.css`.
- Tests: ranking order and reasons, ID/ARN/resource-ID matches, key=value
  tags, deterministic ties, container exclusion, blank/unmatched/limit;
  result list, no-match status, selection clears the query; on the canvas, a
  match hidden in a collapsed group is expanded, highlighted, selected, and
  centered. 675 tests pass. The browser check for this task is combined with
  Task 7.3.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 7.3 — Minimap

- Summary: Added `ZoomMinimap`, which shows the React Flow minimap ("Diagram
  overview", pannable and zoomable) only while the zoom exceeds 1.5× the
  fit-to-screen zoom (decision C13), computed from node bounds and viewport
  size. The show/hide rule is the pure `shouldShowMinimap`. The browser
  check also found two issues in Task 7.2, fixed here:
  - **Substring search:** "web-02" found nothing for "fixture-web-02", so
    search gained a lowest-ranked "contains" tier for names and IDs
    (decision C12a, provisional).
  - **Centering:** expanding a group re-laid out by remounting the canvas,
    whose initial fit-to-screen overrode the search centering. The canvas now
    stays mounted across re-layouts of the same graph; a new graph still
    resets layout, expansion, and highlight.
- Files: `frontend/src/diagram/ZoomMinimap.tsx` (+ test),
  `frontend/src/diagram/ArchitectureCanvas.tsx`,
  `frontend/src/features/search/searchIndex.ts` (+ test), `docs/DECISIONS.md`.
- Tests: threshold rule; hidden at fit, shown after zooming in, hidden after
  fit-to-screen; substring tier after all other tiers. Built-app check with a
  stubbed local server (no AWS): searching "web-02" expanded the group,
  highlighted the node, opened its details, and centered it at zoom 1.2; the
  minimap appeared at zoom 2 and hid after fit-to-screen; no console errors.
  679 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 8.1 — Icon mapping for every new resource type

- Summary: The copy script's manifest now includes 17 more icons from
  release 07312026 (32 bundled in total, decision C17):
  - **Group icon:** Auto Scaling group, also used for EKS node groups.
  - **Resource icons:** EC2 instance, ALB, NLB, ECS service, Lambda function,
    RDS instance, DynamoDB table, ElastiCache for Redis, ElastiCache for
    Memcached, and the ElastiCache node.
  - **Service icons:** Elastic Load Balancing (for target groups), EKS, ECS,
    Aurora (for DB clusters), S3, EFS, and OpenSearch.

  Load balancers pick ALB or NLB by `loadBalancerType`; ElastiCache picks
  Redis, Memcached, or node by engine. Every Milestone 2 node type also has a
  readable type label (for example "EC2 instance", "Target group"). The
  vendor folder is still read only by the copy script. Two tests that named
  nodes by the old raw type label were updated, including one "hidden
  member" check that would otherwise have passed trivially; it now also
  asserts the member appears after expanding.
- Files: `frontend/scripts/copy-aws-icons.mjs`,
  `frontend/public/assets/aws/*` (17 new SVGs, manifest),
  `frontend/src/diagram/awsIcons.ts`, `flowModel.ts`,
  `ArchitectureCanvas.test.tsx`, `nodes/GroupNode.test.tsx`,
  `features/details/SidePanel.test.tsx`.
- Tests: every Milestones 1–2 node type resolves to a bundled, local icon in
  the 07312026 manifest that exists on disk (no generic fallback for Milestone 2
  types); ALB/NLB and ElastiCache engine variants; the band has no icon;
  bundled SVGs carry only XML namespace URIs. 679 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 9.1 — Coverage banner

- Summary: Added shared `coverage.ts` (decision C14) with `coverageCodes`,
  `coverageGaps` (grouped by service, then region, with deduplicated fixed
  reasons), `coverageLines`, and `coverageNote`. The note is the one string
  Milestone 5 exports will stamp. Only coverage codes count (access denied,
  throttled, failed, unexpected response); findings such as
  `route-blackhole`, `outside-regions`, and `missing-member` do not. Raw
  warning messages are never used. Added `CoverageBanner`, a Calcite warning
  notice, announced politely and hidden when there are no gaps, above the
  canvas.
- Files: `shared/src/coverage.ts` (+ test), `shared/src/index.ts`,
  `frontend/src/features/coverage/CoverageBanner.tsx` (+ test),
  `frontend/src/App.tsx`, `frontend/src/styles.css`.
- Tests: grouping, sorting, and reason dedup; findings ignored; shared note
  text; no raw messages; banner content, polite live region, and hidden
  state. Built-app check (stub server, no AWS): the banner showed "rds:
  us-gov-west-1 (access denied)" above the canvas, and the Auto Scaling group
  icon rendered; no console errors. 685 tests pass.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: none.

### Task 10.1 — ArcGIS Enterprise fixture account golden

- Summary: Added a scrubbed, synthetic GovCloud fixture account (generated
  with a script) under `fixtures/aws/accounts/arcgis-enterprise/`. It covers:
  - an ALB, a target group, and two web hosts;
  - Portal, Server, Notebook, and Data Store hosts across 2 AZs;
  - a Multi-AZ RDS PostgreSQL instance;
  - two S3 buckets, an EFS file system, and an S3 gateway endpoint;
  - `EGIS.ConnectsTo` tags;
  - OpenSearch (`es`) denied.

  The end-to-end test runs `createScanJobs` with the full
  `registryCollectorUnits` registry against strict `aws-sdk-client-mock`
  stubs for all 13 clients, so there is no network access. A guard fails the
  test if a collector without a mock is ever registered.
- Files: `backend/src/scan/arcgisEnterprise.test.ts`,
  `fixtures/aws/accounts/arcgis-enterprise/**` (with README),
  `fixtures/golden/arcgis-enterprise-graph.json`.
- Tests:
  - the golden matches byte for byte;
  - every node's parent exists;
  - ALB, RDS, and EFS sit at VPC level with 2 subnet-attachment edges each,
    and the web hosts stay in their subnets;
  - edges run ALB → target group → both web hosts;
  - ConnectsTo tags are recorded with no connects-to or security-group edges;
  - the coverage note names `es` and hides raw messages;
  - shuffled pages and arrays produce an identical graph.

  All tests pass: 543 backend, 99 frontend, 50 shared.
- Commands added to the allowlist: none.
- New dependencies: none.
- Golden files: **new** `fixtures/golden/arcgis-enterprise-graph.json`
  (34 nodes, 21 edges). Regenerate it only for an intended change with
  `WRITE_GOLDEN=1 npm test -w backend -- arcgisEnterprise`.
- Not done: the completion-gate browser load of this fixture graph.
