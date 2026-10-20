# AWS Architecture Diagrammer — v1 Spec

Oct 20, 2026 · @Randy

## Overview and goals

A local web app that scans one AWS account at a time, draws its architecture in AWS reference style, and lets you narrow the view to one tag-defined sub-system on a pannable, zoomable canvas.

Goals for v1:

1. **Whole-account view.** Every supported resource, nested Region > VPC > AZ > subnet, with network paths drawn between them.
2. **Sub-system view.** Pick a value of `<prefix>.Subsystem`; see those resources, their dependencies up to one hop into other sub-systems, their direct callers, and the network infrastructure they sit in as muted context.
3. **Declared dependencies.** `<prefix>.ConnectsTo` tags draw application connections the APIs cannot discover.
4. **Tag hygiene.** Highlight non-compliant resources and list resources with no home.
5. **Trustworthy exports.** draw.io, PNG, SVG, PowerPoint, and CSV, each carrying classification markings and a coverage note when the scan was partial.

Non-goals for v1: writing to AWS in any way, continuous monitoring, multi-account aggregation in one view, and Kubernetes internals.

## Scope

v1 covers three service groups in one account per scan; integration services, event flows, and EKS internals move to phase 2.

| Area | v1 | Phase 2 | Out of scope |
| --- | --- | --- | --- |
| Network | VPC, subnets, route tables, IGW, NAT GW, Transit Gateway attachments, VPC peering, VPC endpoints, security groups, NACLs | Direct Connect, VPN, Network Firewall |  |
| Compute + LB | EC2, Auto Scaling groups (collapsible), ALB/NLB + target groups, EKS clusters + node groups (as a box), ECS clusters/services, Lambda | Kubernetes namespaces, services, ingresses via the K8s API |  |
| Data | RDS/Aurora, DynamoDB, S3, EFS, ElastiCache, OpenSearch |  |  |
| Integration + edge |  | SQS, SNS, EventBridge, API Gateway, CloudFront, Route 53 |  |
| Edges drawn | Containment, routes, LB targets, peering, TGW, endpoints, declared `ConnectsTo`; security-group reachability in the side panel | Data/event flows; suggested edges from IAM policies | IAM access graph |
| Partitions | aws, aws-us-gov, aws-iso, aws-iso-b |  |  |
| Accounts | One account per scan; one or more regions; targets in other accounts as external stubs | Cross-account TGW and peering labeled by account ID | Aggregated org-wide view |
| Writes to AWS |  |  | Never; read-only by design |

Expected scale: under 500 resources per account. Layout and rendering are sized for that, not for thousands.

## Architecture and stack

A TypeScript monorepo with a Node backend bound to localhost and a React frontend served by it, launched with one command.

&#91;embedded content: local architecture · browser, backend, AWS account, disk\]

The browser never talks to AWS; only the backend's credential resolver and collectors do, and only with read calls. Everything the backend produces lands on local disk.

| Layer | Choice | Why |
| --- | --- | --- |
| Backend | Node 20, Fastify, AWS SDK v3 | One language end to end; SDK v3 has modular per-service clients and the default credential chain |
| Validation | Zod schemas shared by backend and frontend | One definition of Node, Edge, and Scan |
| Frontend | React + Vite |  |
| UI design system | Esri Calcite Design System via `@esri/calcite-components-react` | Shell, panels, action bar, combobox (tag picker), dialogs, and light/dark themes; Calcite tokens also style the canvas chrome |
| Canvas | React Flow with ELK.js layout | Nested group nodes, pan/zoom, minimap built in; ELK handles hierarchical layout |
| Icons | AWS Architecture Icons for resources; Calcite UI Icons for app controls; both bundled locally | No network fetch at runtime |
| Exports | pptxgenjs (PPTX), generated mxGraph XML (draw.io), SVG serializer |  |
| Testing | Jest (ts-jest, ESM config) with React Testing Library; Playwright for end-to-end | See testing strategy below |
| Repo and run | npm workspaces: `backend`, `frontend`, `shared`; started with `npm start` | Node is preinstalled on target machines |

**Testing strategy.**

- **Unit (Jest):** collectors against recorded fixtures via `aws-sdk-client-mock`; `ConnectsTo` resolution; sub-system selection rules; tag rule evaluation. Calcite and React Flow are mocked at the component boundary in jsdom.
- **Golden files:** a fixture scan in; graph JSON, draw.io XML, and CSV snapshots out. Changes show as reviewable diffs.
- **Fixture recorder:** a CLI that runs the collectors against a real account and saves responses with account IDs, IPs, ARNs, and names scrubbed.
- **End-to-end (Playwright):** scan from fixtures, pick a sub-system, export; visual snapshots of the canvas catch layout regressions.
- **CI:** no live AWS calls; the whole suite runs offline.

## Credentials and account selection

The backend uses the AWS SDK v3 default credential chain, so environment variables override everything else, with an optional assume-role into the target account.

Resolution order, per scan:

1. **Environment variables** (`AWS_ACCESS_KEY_ID`, `AWS_SESSION_TOKEN`, `AWS_PROFILE`) if present.
2. **Named profile (static keys, role\_arn, or credential\_process; IAM Identity Center is out of scope for v1)** selected in the UI from `~/.aws/config`.
3. **Instance or container role** when run on an EC2/WorkSpaces host.
4. **Optional assume-role**: a role ARN (and external ID) entered per account, assumed from whichever base credentials resolved above.

Before scanning, the app calls `sts:GetCallerIdentity` and shows the account ID, alias, and principal ARN so you confirm the target. The partition is read from that ARN.

**Partitions.** v1 supports commercial (aws), GovCloud (aws-us-gov), and isolated regions (aws-iso, aws-iso-b). Endpoints come from the SDK's partition metadata, with per-service overrides in a local `endpoints.yaml` for regions it does not know. The app honors `AWS_CA_BUNDLE` for private certificate authorities and `AWS_USE_FIPS_ENDPOINT` for FIPS endpoints.

Regions: default is the profile's region. A multi-select lets you add regions for the two accounts that span more than one; the selection is remembered per account.

Credentials are never written to the cache, logs, or exports.

## Discovery and data model

Each service has its own collector that calls Describe/List APIs and emits normalized nodes and edges into one graph per scan.

**Collector contract.** A collector declares the services and regions it covers and the IAM actions it needs, then returns `{ nodes, edges, warnings }`. Collectors run in parallel per region with a concurrency cap (default 8) and SDK adaptive retry for throttling. An `AccessDenied`, exhausted retries, or a failed region becomes a warning, not a failure; warnings drive the coverage banner.

**Tags.** Several services (S3, RDS, ElastiCache, EFS) do not return tags in their Describe calls. Tags are read first from the Resource Groups Tagging API (`tag:GetResources`, paged per region) and merged onto nodes by ARN. Where that API is unavailable or a resource is missing from it, the collector falls back to the service's own tag call (`s3:GetBucketTagging`, `rds:ListTagsForResource`). A resource whose tags could not be read is marked "tags unknown" and excluded from Orphaned and compliance results instead of being reported as untagged.

**Node**

| Field | Example |
| --- | --- |
| `id` (ARN or synthesized) | `arn:aws:ec2:us-east-1:123456789012:subnet/subnet-0abc` |
| `type` | `ec2:subnet` |
| `name` | Name tag, else resource ID |
| `region`, `az` | `us-east-1`, `us-east-1a`; no AZ for multi-AZ resources |
| `parentId` | container it is drawn inside: a subnet, or the VPC for multi-AZ resources |
| `attachments` | subnets a multi-AZ resource has interfaces in, drawn as thin edges |
| `groupId` | Auto Scaling group or EKS node group the instance collapses into |
| `tags` | key/value map |
| `attrs` | type-specific details for the side panel (CIDR, engine, instance type, security-group reachability) |

**Edge**

| Field | Values |
| --- | --- |
| `source`, `target` | node ids; edges point in the direction traffic flows |
| `kind` | `route`, `peering`, `tgw-attachment`, `lb-target`, `endpoint`, `subnet-attachment`, `connects-to` |
| `origin` | `discovered` or `declared` |
| `label` | ports, CIDR, or relationship text |

**How network edges are derived**

- Route tables: subnet → IGW, NAT GW, TGW, peering, or endpoint per route.
- Load balancers: LB → target group → registered EC2/IP/Lambda targets.
- Multi-AZ placement: a single resource with interfaces in several subnets (RDS Multi-AZ, ALB, EFS mount targets) sits at VPC level with attachment edges to each subnet. Separate instances in different AZs, such as a primary and standby Portal, are separate nodes in their own subnets.
- Data stores: placed in subnets via subnet groups; S3 and DynamoDB attach to gateway endpoints when one exists.
- Security groups: not drawn as edges. Allowed sources and destinations with ports are computed and listed in each resource's side panel.
- Auto Scaling groups and EKS node groups: one collapsible node with an instance count; expanding shows the instances.

The graph is stored as JSON and is the single source for the canvas, every export, and the CSV.

## Diagram rendering and sub-system views

The canvas draws nested containers in AWS reference style with official AWS Architecture Icons, and every view supports pan, zoom, and fit-to-screen.

**Layout.** Containers nest Region > VPC > AZ > subnet (public and private grouped). Regional services outside a VPC (S3, DynamoDB, Lambda not in a VPC) sit in a band along the region's edge. Layout is computed with ELK (layered, with hierarchy support) and is deterministic. Nodes you drag are pinned per account and view; after a rescan, pinned nodes keep their positions, removed nodes drop out, and new nodes are laid out around the pinned ones.

**Edges.** Orthogonal routing between containers; labels show ports or CIDRs. Edge kinds can be toggled on and off in a legend.

**Sub-system view.**

1. The picker lists values of the sub-system tag key, set in the rules file (default `EGIS.Subsystem`), e.g. `Maritime`, with resource counts.
2. Resources carrying that value are drawn normally.
3. Their dependencies, discovered and declared, are followed freely within the sub-system. When an edge reaches a resource in another sub-system (a shared Portal, a shared RDS), that resource is drawn as a shared dependency (full color, dashed border, labeled with its own sub-system) and the view stops there.
4. Direct callers one hop inbound, such as the ALB whose target group holds the sub-system's web servers, are included and styled as shared.
5. The containers and routing path they sit in (VPC, subnets, route tables, NAT, IGW, TGW, endpoints) are added as muted context, even when untagged.
6. Everything else is hidden.

Context infrastructure is the routing path only. Security-group reachability is not drawn; it appears in each resource's side panel.

**Resources without a home.** A built-in **Unassigned** entry sits at the top of the sub-system picker, with its count always visible. It has two levels:

| Filter | Rule | Typical cause |
| --- | --- | --- |
| Orphaned | No `<prefix>.Subsystem` tag, and nothing with a home connects to it (discovered or declared) | Forgotten test boxes, abandoned buckets |
| Untagged | No `<prefix>.Subsystem` tag, but a homed resource depends on it | Shared resource that needs a tag or is really part of one sub-system |

Shared network infrastructure drawn as context (VPCs, subnets, route tables, gateways, endpoints) and types listed under `exempt` in the rules file are excluded, so the list holds only resources someone should claim. Selecting Unassigned draws those resources in place on the canvas and opens a sortable list (type, name, region, created date) that exports to CSV.

**Declared dependencies (`EGIS.ConnectsTo`).** Some links are discoverable, like a load balancer's target group pointing at web servers. Application connections are not: web adaptor host to Portal, ArcGIS Server to its relational data store, RDS, and S3 object store. A tag on the *calling* resource lists the resources it connects to, so arrows run in the direction traffic flows.

- References are instance IDs, Name tags, RDS DB identifiers, S3 bucket names, or ARNs, colon-delimited.
- An optional type prefix removes ambiguity: `ec2:`, `rds:`, `s3:`, `efs:`, `elb:` (e.g. `rds:egis-pg-rds`). Bare references still work.
- Bare references resolve in order: exact ID or ARN, then Name tag, RDS identifier, bucket name. One that matches more than one type is flagged as ambiguous; a Name shared by several instances of one type (ASG members) draws an edge to each.
- Name tags are preferred because they survive instance replacement; instance IDs do not.
- A reference that resolves to nothing in the scanned account is drawn as an external stub outside the account boundary, not a compliance error. Typos look the same, so external stubs are also listed in the side panel for review.
- Tag values cap at 256 characters; more targets go in numbered keys (`<prefix>.ConnectsTo.2`, `.3`). Every key matching `<prefix>.ConnectsTo` or `<prefix>.ConnectsTo.<n>` is parsed.
- Software on a host (the Web Adaptor) is not drawn; the host is the node.

Example for an ArcGIS Enterprise deployment (names illustrative):

| Resource | `EGIS.ConnectsTo` | Edges drawn |
| --- | --- | --- |
| Application Load Balancer | none; discovered | ALB → web servers via target group |
| `egis-web-01` | `egis-portal-01:egis-server-01:egis-notebook-01` | Web → Portal, ArcGIS Server, Notebook Server |
| `egis-server-01` | `egis-datastore-01:egis-pg-rds:egis-server-objectstore` | Server → relational data store host, RDS PostgreSQL, S3 object store |
| `egis-portal-01` | `egis-portal-content` | Portal → S3 content store |

Phase 2: suggest edges automatically from instance-profile IAM policies (S3 buckets) and security-group rules (RDS), shown as unconfirmed until tagged.

**Interaction.** Click a node for a side panel with its attributes, tags, `ConnectsTo` references, and security-group reachability (allowed sources and destinations with ports). Search by name, ID, or tag to center and highlight a node. A minimap appears when zoomed in.

**Tag overlay.** A toggle outlines non-compliant resources in the warning color, on either view.

**Coverage banner.** When a scan has warnings, a banner on the canvas names the services and regions that failed and why. The same note is stamped into every export, so a partial diagram never looks complete.

**Classification markings.** Banner text and color come from the rules file and appear at the top and bottom of the canvas and every export.

## Configuration and tag compliance

Required tags live in a YAML file you edit; the app reloads it without a rescan and re-evaluates the cached graph.

```yaml
# tag-rules.egis.yaml  (one file per system; pick it per account in the UI)
system:
  name: EGIS
  tagPrefix: EGIS              # every key below is <tagPrefix>.<suffix>
  subsystemSuffix: Subsystem   # → EGIS.Subsystem
  connectsToSuffix: ConnectsTo # → EGIS.ConnectsTo (and .2, .3 ...)
  connectsToDelimiter: ":"
markings:
  enabled: true
  text: "UNCLASSIFIED"          # banner text, top and bottom
  color: "#007a33"
defaults:
  required: ["{prefix}.Subsystem", Owner, Environment]
rules:
  - types: ["ec2:*", "rds:*", "lambda:function"]
    required: [CostCenter]
  - key: Environment
    allowed: [dev, test, prod]
exempt:
  types: ["ec2:route-table", "ec2:network-acl"]
```

The tag prefix is never hard-coded. Each system gets its own rules file (e.g. `tag-rules.egis.yaml`, `tag-rules.other.yaml`), `{prefix}` in a rule expands to that file's `tagPrefix`, and the app remembers which file each account uses. Changing the prefix re-evaluates the cached scan without rescanning.

A resource is non-compliant when a required key is missing or a value is outside its allowed list. The side panel lists each violation. A summary chip shows the count, and the same results feed the CSV inventory's `compliance` column.

## Caching and exports

Scans run only when you click Refresh; the latest scan per account is cached locally and opens instantly.

**Cache.** One JSON graph per account and region set under `~/.aws-diagrammer/cache/<accountId>/`, stamped with scan time, principal, and app version. The header shows the scan age. Older scans are kept (last 5) but there is no diff view in v1.

**Exports** (of the current view, whole account or sub-system):

| Format | How | Notes |
| --- | --- | --- |
| draw.io (.drawio) | mxGraph XML generated from the graph | Uses draw.io's built-in AWS shape library so it stays editable |
| SVG | Serialized from the canvas |  |
| PNG | Rendered from the SVG at 1x or 2x |  |
| PowerPoint (.pptx) | pptxgenjs; one slide with the diagram as SVG/PNG plus a slide per sub-system if chosen | Editable shapes are phase 2 |
| Visio (.vsdx) | Not built | Dropped; draw.io is the editable format |
| CSV | Resource inventory: type, ID, name, region, AZ, VPC, subnet, tags, compliance | One row per resource |

Every export carries the configured classification markings (banner rows in PNG, SVG, PowerPoint, and draw.io; header and footer lines in CSV) and, when the scan was partial, the coverage note.

## IAM permissions and non-functional requirements

The scanning principal needs read-only access only; the AWS managed `ReadOnlyAccess` policy works, and the repo ships a narrower least-privilege policy generated from the collectors' declared actions.

The least-privilege policy covers `Describe*`/`List*`/`Get*` on ec2, elasticloadbalancing, autoscaling, eks, ecs, lambda, rds, dynamodb, s3 (bucket-level only, never object reads), elasticfilesystem, elasticache, es, plus `sts:GetCallerIdentity` and `tag:GetResources`. The app never calls a mutating API; a unit test fails the build if any collector imports a non-read command.

| Requirement | Target |
| --- | --- |
| Fully offline | The only network traffic is to AWS service endpoints. The release ships a prebuilt frontend and production `node_modules`, so `npm start` needs no registry access. Calcite assets, fonts, icons, AWS icons, and ELK are bundled with Calcite's asset path set locally; no CDN, telemetry, or update checks |
| Scan time, 500 resources, one region | Under 60 s |
| Canvas | Smooth pan/zoom at 500 nodes; whole-account render under 2 s from cache |
| Network exposure | Backend binds to 127.0.0.1 on a random port with a per-session token; rejects any request whose Host or Origin is not the app's own localhost origin (blocks DNS rebinding); no CORS |
| Data at rest | Cache and exports stay on local disk; they hold IPs, CIDRs, and names and inherit the system's classification |
| Platforms | Windows, macOS, Linux with Node 20+ preinstalled; started with `npm start` |
| Partitions | aws, aws-us-gov, aws-iso, aws-iso-b |

## Milestones and open questions

Build in six increments, each demoed against a real account before the next starts.

1. **Skeleton.** Credential chain, partition and endpoint config, `GetCallerIdentity` confirmation, VPC/subnet/route-table collectors, cache, nested canvas with pan/zoom, Host/Origin checks. *Done when* a GovCloud account's VPC layout renders from cache with the network off.
2. **Full v1 inventory.** Remaining collectors, network edges, multi-AZ placement, ASG grouping, side panel with security-group reachability, search, coverage banner. *Done when* a full ArcGIS Enterprise account draws with every resource placed and any scan gaps shown.
3. **Sub-systems and dependencies.** Sub-system picker, `ConnectsTo` resolution with type prefixes and external stubs, stop and inbound rules, muted context. *Done when* the Maritime view shows ALB → web → Portal, Server, Notebook → data store, RDS, S3 from tags alone.
4. **Tags and Unassigned.** Rules file with configurable prefix, compliance overlay, Unassigned view, CSV export. *Done when* switching to a second rules file with a different prefix re-evaluates without a rescan.
5. **Exports and markings.** SVG, PNG, draw.io, PowerPoint, all with markings and the coverage note. *Done when* a draw.io export opens offline and stays editable.
6. **Hardening and release.** Layout pinning across rescans, fixture recorder, Playwright suite, offline release bundle. *Done when* a machine with only Node runs `npm start` with no internet access except AWS endpoints.

Decisions log:

- [x] Visio: dropped; draw.io is the editable export.
- [x] Offline: the app must run fully offline; see non-functional requirements.
- [x] Partitions: commercial, GovCloud, and isolated regions in v1.
- [x] Sub-system tag: `<prefix>.Subsystem` with values like `Maritime`; the prefix (default `EGIS`) is set per system in its rules file.
- [x] Declared dependencies: `<prefix>.ConnectsTo` on the calling resource, by Name tag or ID, optional type prefix; unresolved targets drawn as external stubs.
- [x] Sub-system edges: follow freely inside; stop one hop into another sub-system; include one hop of inbound callers.
- [x] Multi-AZ resources: VPC level with attachment edges; separate instances stay in their own subnets.
- [x] Context infrastructure: routing path only.
- [x] Security groups: reachability in the side panel only; no canvas edges or stubs.
- [x] Resources without a home: Unassigned view with Orphaned and Untagged filters.
- [x] Partial scans: banner on the canvas and a note in every export.
- [x] Classification markings: configurable per rules file, on the canvas and all exports.
- [x] Hardening: Host/Origin checks in v1.
- [x] Packaging: Node preinstalled; dependencies bundled; `npm start`.
- [x] Layout: pinned nodes kept across rescans.
- [x] Auto Scaling and node groups: collapsible group nodes.
- [x] Testing: Jest unit tests, golden files, fixture recorder, Playwright end-to-end.
- [x] Console links: omitted when offline.

* [x] Tags: Resource Groups Tagging API first, per-service fallback; unreadable tags marked unknown.
* [x] SSO: not used; IAM Identity Center profiles are out of scope for v1.
