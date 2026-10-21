# ArcGIS Enterprise fixture account (scrubbed)

Synthetic GovCloud account `111122223333`, region `us-gov-west-1`, used by the
Milestone 2 end-to-end golden test (`backend/src/scan/arcgisEnterprise.test.ts`).

- VPC `vpc-fixture-egis` with public, app, and data subnets in two AZs, an
  internet gateway, a NAT gateway, and an S3 gateway endpoint.
- Internet-facing ALB `egis-alb` → target group `egis-web-tg` → `egis-web-01`
  and `egis-web-02`.
- EC2 hosts for Portal, ArcGIS Server, Notebook Server, and the ArcGIS Data
  Store (software on a host is not drawn; the host is the node).
- Multi-AZ RDS PostgreSQL `egis-pg-rds`, S3 buckets `egis-portal-content` and
  `egis-server-objectstore`, and EFS `egis-shared-config`.
- `EGIS.ConnectsTo` tags declare the application connections (Milestone 3):
  web → Portal, Server, Notebook; Server → data store host, `rds:egis-pg-rds`,
  object store; Portal → content bucket; Notebook → `egis-license-server`,
  which is not in the account (an external stub).
- Sub-systems: everything is `Maritime` except the RDS instance (`Shared`) and
  `egis-imagery-01` (`Imagery`, which calls the Portal). The target group has
  no sub-system tag, so the Maritime view flags it.
- `Acme.*` tags on the ALB, web hosts, and RDS are read only by the second
  rules file, `fixtures/config/tag-rules.acme.yaml` (Milestone 4).
- OpenSearch discovery is denied to exercise the coverage banner; other
  services return the empty pages under `empty/`.

The golden is `fixtures/golden/arcgis-enterprise-graph.json`. Regenerate it only for an
intended change: `WRITE_GOLDEN=1 npm test -w backend -- arcgisEnterprise`.

All identifiers are synthetic and pass the fixture scrubbing audit.
