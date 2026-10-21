// Generates the synthetic ArcGIS Enterprise fixture account. Edit this script,
// never the generated JSON, then run `npm run fixtures:arcgis` and review the
// golden diffs. Usage: node generate.mjs [outputDirectory]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2] ?? here);
const A = "111122223333";
const R = "us-gov-west-1";
const VPC = "vpc-fixture-egis";

const w = (path, obj) => {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(obj, null, 2)}\n`);
};

/** Tags read only by the second rules file, fixtures/config/tag-rules.acme.yaml (Milestone 4). */
const acmeTags = {
  "egis-alb": [["Acme.Subsystem", "Platform"], ["Acme.Owner", "platform-team"]],
  "egis-web-01": [["Acme.Subsystem", "Platform"]],
  "egis-web-02": [["Acme.Subsystem", "Platform"]],
  "egis-pg-rds": [["Acme.Owner", "dba-team"]],
};

/** Name tag, the sub-system tag unless `subsystem` is null, extra tags, then any Acme tags, in order. */
const tags = (name, subsystem = "Maritime", extra = []) => [
  { Key: "Name", Value: name },
  ...(subsystem === null ? [] : [{ Key: "EGIS.Subsystem", Value: subsystem }]),
  ...[...extra, ...(acmeTags[name] ?? [])].map(([Key, Value]) => ({ Key, Value })),
];

const subnets = [
  ["subnet-fixture-egis-pub-a", "us-gov-west-1a", "192.0.2.0/27", true],
  ["subnet-fixture-egis-pub-b", "us-gov-west-1b", "192.0.2.32/27", true],
  ["subnet-fixture-egis-app-a", "us-gov-west-1a", "192.0.2.64/27", false],
  ["subnet-fixture-egis-app-b", "us-gov-west-1b", "192.0.2.96/27", false],
  ["subnet-fixture-egis-data-a", "us-gov-west-1a", "192.0.2.128/27", false],
  ["subnet-fixture-egis-data-b", "us-gov-west-1b", "192.0.2.160/27", false],
];
const subnet = ([s, az, cidr, pub]) => ({
  SubnetId: s,
  SubnetArn: `arn:aws-us-gov:ec2:${R}:${A}:subnet/${s}`,
  VpcId: VPC,
  OwnerId: A,
  AvailabilityZone: az,
  AvailabilityZoneId: az.endsWith("a") ? "usgw1-az1" : "usgw1-az2",
  CidrBlock: cidr,
  MapPublicIpOnLaunch: pub,
  State: "available",
  Tags: [{ Key: "Name", Value: s.replace("subnet-fixture-", "") }],
});

const ec2 = "ec2/us-gov-west-1/";
w(`${ec2}vpcs.json`, {
  pages: [{ Vpcs: [{ VpcId: VPC, OwnerId: A, CidrBlock: "192.0.2.0/24", IsDefault: false, State: "available", Tags: tags("egis-vpc") }] }],
});
w(`${ec2}subnets.json`, {
  pages: [
    { Subnets: subnets.slice(0, 3).map(subnet), NextToken: "egis-subnets-2" },
    { Subnets: subnets.slice(3).map(subnet) },
  ],
});
const assoc = (rtb, sid) => ({
  Main: false,
  RouteTableAssociationId: `rtbassoc-fixture-${sid.slice(-5)}`,
  RouteTableId: rtb,
  SubnetId: sid,
  AssociationState: { State: "associated" },
});
w(`${ec2}route-tables.json`, {
  pages: [
    {
      RouteTables: [
        {
          RouteTableId: "rtb-fixture-egis-public",
          VpcId: VPC,
          OwnerId: A,
          PropagatingVgws: [],
          Associations: [
            assoc("rtb-fixture-egis-public", "subnet-fixture-egis-pub-a"),
            assoc("rtb-fixture-egis-public", "subnet-fixture-egis-pub-b"),
          ],
          Routes: [
            { DestinationCidrBlock: "192.0.2.0/24", GatewayId: "local", Origin: "CreateRouteTable", State: "active" },
            { DestinationCidrBlock: "0.0.0.0/0", GatewayId: "igw-fixture-egis", Origin: "CreateRoute", State: "active" },
          ],
        },
        {
          RouteTableId: "rtb-fixture-egis-private",
          VpcId: VPC,
          OwnerId: A,
          PropagatingVgws: [],
          Associations: [
            {
              Main: true,
              RouteTableAssociationId: "rtbassoc-fixture-egis-main",
              RouteTableId: "rtb-fixture-egis-private",
              AssociationState: { State: "associated" },
            },
          ],
          Routes: [
            { DestinationCidrBlock: "192.0.2.0/24", GatewayId: "local", Origin: "CreateRouteTable", State: "active" },
            { DestinationCidrBlock: "0.0.0.0/0", NatGatewayId: "nat-fixture-egis", Origin: "CreateRoute", State: "active" },
            { DestinationPrefixListId: "pl-fixture-s3", GatewayId: "vpce-fixture-egis-s3", Origin: "CreateRoute", State: "active" },
          ],
        },
      ],
    },
  ],
});
w(`${ec2}internet-gateways.json`, {
  pages: [
    {
      InternetGateways: [
        {
          InternetGatewayId: "igw-fixture-egis",
          OwnerId: A,
          Attachments: [{ State: "available", VpcId: VPC }],
          Tags: [{ Key: "Name", Value: "egis-igw" }],
        },
      ],
    },
  ],
});
w(`${ec2}nat-gateways.json`, {
  pages: [
    {
      NatGateways: [
        {
          NatGatewayId: "nat-fixture-egis",
          SubnetId: "subnet-fixture-egis-pub-a",
          VpcId: VPC,
          State: "available",
          ConnectivityType: "public",
          Tags: [{ Key: "Name", Value: "egis-nat" }],
        },
      ],
    },
  ],
});
w(`${ec2}vpc-endpoints.json`, {
  pages: [
    {
      VpcEndpoints: [
        {
          VpcEndpointId: "vpce-fixture-egis-s3",
          VpcEndpointType: "Gateway",
          VpcId: VPC,
          ServiceName: "fixture.service.s3",
          State: "available",
          RouteTableIds: ["rtb-fixture-egis-private"],
          SubnetIds: [],
          OwnerId: A,
        },
      ],
    },
  ],
});

const instance = (iid, name, subnetId, az, ip, sg, connects, subsystem = "Maritime") => ({
  InstanceId: iid,
  InstanceType: "m5.2xlarge",
  LaunchTime: "2026-01-06T08:00:00.000Z",
  State: { Name: "running" },
  SubnetId: subnetId,
  VpcId: VPC,
  Placement: { AvailabilityZone: az },
  PrivateIpAddress: ip,
  SecurityGroups: [{ GroupId: sg }],
  NetworkInterfaces: [{ NetworkInterfaceId: `eni-${iid.slice(2)}` }],
  Tags: tags(name, subsystem, connects === undefined ? [] : [["EGIS.ConnectsTo", connects]]),
});
const webConnects = "egis-portal-01:egis-server-01:egis-notebook-01";
w(`${ec2}instances.json`, {
  pages: [
    {
      Reservations: [
        {
          OwnerId: A,
          Instances: [
            instance("i-fixture-egis-web-01", "egis-web-01", "subnet-fixture-egis-app-a", "us-gov-west-1a", "192.0.2.70", "sg-fixture-egis-web", webConnects),
            instance("i-fixture-egis-web-02", "egis-web-02", "subnet-fixture-egis-app-b", "us-gov-west-1b", "192.0.2.100", "sg-fixture-egis-web", webConnects),
            instance("i-fixture-egis-portal-01", "egis-portal-01", "subnet-fixture-egis-app-a", "us-gov-west-1a", "192.0.2.71", "sg-fixture-egis-app", "egis-portal-content"),
          ],
        },
      ],
      NextToken: "egis-instances-2",
    },
    {
      Reservations: [
        {
          OwnerId: A,
          Instances: [
            instance(
              "i-fixture-egis-server-01",
              "egis-server-01",
              "subnet-fixture-egis-app-a",
              "us-gov-west-1a",
              "192.0.2.72",
              "sg-fixture-egis-app",
              "egis-datastore-01:rds:egis-pg-rds:egis-server-objectstore",
            ),
            instance("i-fixture-egis-notebook-01", "egis-notebook-01", "subnet-fixture-egis-app-b", "us-gov-west-1b", "192.0.2.101", "sg-fixture-egis-app", "egis-license-server"),
            instance(
              "i-fixture-egis-imagery-01",
              "egis-imagery-01",
              "subnet-fixture-egis-app-b",
              "us-gov-west-1b",
              "192.0.2.102",
              "sg-fixture-egis-app",
              "egis-portal-01",
              "Imagery",
            ),
            instance("i-fixture-egis-datastore-01", "egis-datastore-01", "subnet-fixture-egis-data-b", "us-gov-west-1b", "192.0.2.170", "sg-fixture-egis-db"),
          ],
        },
      ],
    },
  ],
});
for (const [file, key] of [
  ["transit-gateways.json", "TransitGateways"],
  ["transit-gateway-attachments.json", "TransitGatewayAttachments"],
  ["vpc-peering-connections.json", "VpcPeeringConnections"],
]) {
  w(`${ec2}${file}`, { pages: [{ [key]: [] }] });
}
const perm = (port, { cidrs = [], groups = [] }) => ({
  IpProtocol: "tcp",
  FromPort: port,
  ToPort: port,
  IpRanges: cidrs.map((CidrIp) => ({ CidrIp })),
  UserIdGroupPairs: groups.map((GroupId) => ({ GroupId })),
});
const allOut = { IpProtocol: "-1", IpRanges: [{ CidrIp: "0.0.0.0/0" }] };
w(`${ec2}security-groups.json`, {
  pages: [
    {
      SecurityGroups: [
        { GroupId: "sg-fixture-egis-alb", GroupName: "egis-alb", VpcId: VPC, IpPermissions: [perm(443, { cidrs: ["0.0.0.0/0"] })], IpPermissionsEgress: [allOut] },
        { GroupId: "sg-fixture-egis-web", GroupName: "egis-web", VpcId: VPC, IpPermissions: [perm(443, { groups: ["sg-fixture-egis-alb"] })], IpPermissionsEgress: [allOut] },
        {
          GroupId: "sg-fixture-egis-app",
          GroupName: "egis-app",
          VpcId: VPC,
          IpPermissions: [perm(7443, { groups: ["sg-fixture-egis-web"] }), perm(6443, { groups: ["sg-fixture-egis-web"] })],
          IpPermissionsEgress: [allOut],
        },
        {
          GroupId: "sg-fixture-egis-db",
          GroupName: "egis-db",
          VpcId: VPC,
          IpPermissions: [perm(5432, { groups: ["sg-fixture-egis-app"] }), perm(2443, { groups: ["sg-fixture-egis-app"] })],
          IpPermissionsEgress: [],
        },
      ],
    },
  ],
});

const elbBase = `arn:aws-us-gov:elasticloadbalancing:${R}:${A}`;
const alb = `${elbBase}:loadbalancer/app/egis-alb/fixtureegisalb`;
const tg = `${elbBase}:targetgroup/egis-web-tg/fixtureegistg`;
w("elb/load-balancers.json", {
  pages: [
    {
      LoadBalancers: [
        {
          LoadBalancerArn: alb,
          LoadBalancerName: "egis-alb",
          Type: "application",
          Scheme: "internet-facing",
          VpcId: VPC,
          AvailabilityZones: [
            { SubnetId: "subnet-fixture-egis-pub-a", ZoneName: "us-gov-west-1a" },
            { SubnetId: "subnet-fixture-egis-pub-b", ZoneName: "us-gov-west-1b" },
          ],
          SecurityGroups: ["sg-fixture-egis-alb"],
          State: { Code: "active" },
          CreatedTime: "2026-01-05T09:00:00.000Z",
        },
      ],
    },
  ],
});
w("elb/listeners.json", {
  pages: [{ Listeners: [{ LoadBalancerArn: alb, Port: 443, Protocol: "HTTPS", DefaultActions: [{ Type: "forward", TargetGroupArn: tg }] }] }],
});
w("elb/target-groups.json", {
  pages: [
    {
      TargetGroups: [
        { TargetGroupArn: tg, TargetGroupName: "egis-web-tg", Protocol: "HTTPS", Port: 443, TargetType: "instance", VpcId: VPC, LoadBalancerArns: [alb] },
      ],
    },
  ],
});
w("elb/target-health.json", {
  pages: [
    {
      TargetGroupArn: tg,
      TargetHealthDescriptions: [
        { Target: { Id: "i-fixture-egis-web-01", Port: 443 }, TargetHealth: { State: "healthy" } },
        { Target: { Id: "i-fixture-egis-web-02", Port: 443 }, TargetHealth: { State: "healthy" } },
      ],
    },
  ],
});

const dbSubnet = (s, az) => ({ SubnetIdentifier: s, SubnetAvailabilityZone: { Name: az } });
w("rds/subnet-groups.json", {
  pages: [
    {
      DBSubnetGroups: [
        {
          DBSubnetGroupName: "egis-db-subnets",
          VpcId: VPC,
          Subnets: [dbSubnet("subnet-fixture-egis-data-a", "us-gov-west-1a"), dbSubnet("subnet-fixture-egis-data-b", "us-gov-west-1b")],
        },
      ],
    },
  ],
});
w("rds/instances.json", {
  pages: [
    {
      DBInstances: [
        {
          DBInstanceIdentifier: "egis-pg-rds",
          DBInstanceArn: `arn:aws-us-gov:rds:${R}:${A}:db:egis-pg-rds`,
          DBInstanceClass: "db.r6g.xlarge",
          Engine: "postgres",
          EngineVersion: "16.4",
          DBInstanceStatus: "available",
          InstanceCreateTime: "2026-01-05T10:00:00.000Z",
          MultiAZ: true,
          AvailabilityZone: "us-gov-west-1a",
          SecondaryAvailabilityZone: "us-gov-west-1b",
          DBSubnetGroup: { DBSubnetGroupName: "egis-db-subnets" },
          Endpoint: { Address: "egis-pg-rds.fixture.invalid", Port: 5432 },
          VpcSecurityGroups: [{ VpcSecurityGroupId: "sg-fixture-egis-db" }],
          TagList: tags("egis-pg-rds", "Shared"),
        },
      ],
    },
  ],
});
w("rds/clusters.json", { pages: [{ DBClusters: [] }] });

w("s3/list-buckets.json", {
  pages: [
    {
      Buckets: [
        { Name: "egis-portal-content", BucketRegion: R, CreationDate: "2026-01-05T00:00:00.000Z" },
        { Name: "egis-server-objectstore", BucketRegion: R, CreationDate: "2026-01-05T00:00:00.000Z" },
      ],
    },
  ],
});
w("s3/bucket-tags.json", {
  pages: [
    { Bucket: "egis-portal-content", TagSet: tags("egis-portal-content") },
    { Bucket: "egis-server-objectstore", TagSet: tags("egis-server-objectstore") },
  ],
});

w("efs/file-systems.json", {
  pages: [
    {
      FileSystems: [
        {
          FileSystemId: "fs-fixture-egis",
          FileSystemArn: `arn:aws-us-gov:elasticfilesystem:${R}:${A}:file-system/fs-fixture-egis`,
          Name: "egis-shared-config",
          LifeCycleState: "available",
          CreationTime: "2026-01-05T11:00:00.000Z",
          Encrypted: true,
          Tags: tags("egis-shared-config"),
        },
      ],
    },
  ],
});
const mountTarget = (suffix, subnetId, az, ip) => ({
  MountTargetId: `fsmt-fixture-egis-${suffix}`,
  FileSystemId: "fs-fixture-egis",
  SubnetId: subnetId,
  VpcId: VPC,
  AvailabilityZoneName: az,
  IpAddress: ip,
});
w("efs/mount-targets.json", {
  pages: [
    {
      FileSystemId: "fs-fixture-egis",
      MountTargets: [
        mountTarget("a", "subnet-fixture-egis-app-a", "us-gov-west-1a", "192.0.2.90"),
        mountTarget("b", "subnet-fixture-egis-app-b", "us-gov-west-1b", "192.0.2.120"),
      ],
    },
  ],
});
w("efs/mount-target-security-groups.json", {
  pages: [
    { MountTargetId: "fsmt-fixture-egis-a", SecurityGroups: ["sg-fixture-egis-app"] },
    { MountTargetId: "fsmt-fixture-egis-b", SecurityGroups: ["sg-fixture-egis-app"] },
  ],
});
for (const [service, page] of [
  ["autoscaling", { AutoScalingGroups: [] }],
  ["eks", { clusters: [] }],
  ["ecs", { clusterArns: [] }],
  ["lambda", { Functions: [] }],
  ["dynamodb", { TableNames: [] }],
  ["elasticache", { CacheClusters: [], CacheSubnetGroups: [], ReplicationGroups: [] }],
]) {
  w(`empty/${service}.json`, { pages: [page] });
}
w("tagging/get-resources.json", {
  pages: [
    {
      ResourceTagMappingList: [
        { ResourceARN: alb, Tags: tags("egis-alb") },
        { ResourceARN: tg, Tags: tags("egis-web-tg", null) },
      ],
      PaginationToken: "",
    },
  ],
});

writeFileSync(
  join(root, "README.md"),
  `# ArcGIS Enterprise fixture account (scrubbed)

Synthetic GovCloud account \`111122223333\`, region \`us-gov-west-1\`, used by the
Milestone 2 end-to-end golden test (\`backend/src/scan/arcgisEnterprise.test.ts\`).

- VPC \`vpc-fixture-egis\` with public, app, and data subnets in two AZs, an
  internet gateway, a NAT gateway, and an S3 gateway endpoint.
- Internet-facing ALB \`egis-alb\` → target group \`egis-web-tg\` → \`egis-web-01\`
  and \`egis-web-02\`.
- EC2 hosts for Portal, ArcGIS Server, Notebook Server, and the ArcGIS Data
  Store (software on a host is not drawn; the host is the node).
- Multi-AZ RDS PostgreSQL \`egis-pg-rds\`, S3 buckets \`egis-portal-content\` and
  \`egis-server-objectstore\`, and EFS \`egis-shared-config\`.
- \`EGIS.ConnectsTo\` tags declare the application connections (Milestone 3):
  web → Portal, Server, Notebook; Server → data store host, \`rds:egis-pg-rds\`,
  object store; Portal → content bucket; Notebook → \`egis-license-server\`,
  which is not in the account (an external stub).
- Sub-systems: everything is \`Maritime\` except the RDS instance (\`Shared\`) and
  \`egis-imagery-01\` (\`Imagery\`, which calls the Portal). The target group has
  no sub-system tag, so the Maritime view flags it.
- \`Acme.*\` tags on the ALB, web hosts, and RDS are read only by the second
  rules file, \`fixtures/config/tag-rules.acme.yaml\` (Milestone 4).
- OpenSearch discovery is denied to exercise the coverage banner; other
  services return the empty pages under \`empty/\`.

The golden is \`fixtures/golden/arcgis-enterprise-graph.json\`. Regenerate it only for an
intended change: \`WRITE_GOLDEN=1 npm test -w backend -- arcgisEnterprise\`.

All identifiers are synthetic and pass the fixture scrubbing audit.
`,
);
