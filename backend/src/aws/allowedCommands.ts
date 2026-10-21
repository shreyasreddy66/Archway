export const mutatingCommandPrefixes = [
  "Create",
  "Update",
  "Put",
  "Delete",
  "Modify",
  "Attach",
  "Detach",
  "Start",
  "Stop",
  "Tag",
  "Untag",
] as const;

export const allowedAwsCommands = [
  {
    action: "ec2:DescribeSecurityGroups",
    command: "DescribeSecurityGroupsCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "ec2:DescribeTransitGatewayAttachments",
    command: "DescribeTransitGatewayAttachmentsCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "ec2:DescribeTransitGateways",
    command: "DescribeTransitGatewaysCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "ec2:DescribeVpcPeeringConnections",
    command: "DescribeVpcPeeringConnectionsCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "es:DescribeDomains",
    command: "DescribeDomainsCommand",
    module: "@aws-sdk/client-opensearch",
  },
  {
    action: "es:ListDomainNames",
    command: "ListDomainNamesCommand",
    module: "@aws-sdk/client-opensearch",
  },
  {
    action: "elasticache:DescribeCacheClusters",
    command: "DescribeCacheClustersCommand",
    module: "@aws-sdk/client-elasticache",
  },
  {
    action: "elasticache:DescribeCacheSubnetGroups",
    command: "DescribeCacheSubnetGroupsCommand",
    module: "@aws-sdk/client-elasticache",
  },
  {
    action: "elasticache:DescribeReplicationGroups",
    command: "DescribeReplicationGroupsCommand",
    module: "@aws-sdk/client-elasticache",
  },
  {
    action: "elasticfilesystem:DescribeFileSystems",
    command: "DescribeFileSystemsCommand",
    module: "@aws-sdk/client-efs",
  },
  {
    action: "elasticfilesystem:DescribeMountTargetSecurityGroups",
    command: "DescribeMountTargetSecurityGroupsCommand",
    module: "@aws-sdk/client-efs",
  },
  {
    action: "elasticfilesystem:DescribeMountTargets",
    command: "DescribeMountTargetsCommand",
    module: "@aws-sdk/client-efs",
  },
  {
    action: "s3:ListAllMyBuckets",
    command: "ListBucketsCommand",
    module: "@aws-sdk/client-s3",
  },
  {
    action: "s3:GetBucketLocation",
    command: "GetBucketLocationCommand",
    module: "@aws-sdk/client-s3",
  },
  {
    action: "s3:GetBucketTagging",
    command: "GetBucketTaggingCommand",
    module: "@aws-sdk/client-s3",
  },
  {
    action: "dynamodb:DescribeTable",
    command: "DescribeTableCommand",
    module: "@aws-sdk/client-dynamodb",
  },
  {
    action: "dynamodb:ListTables",
    command: "ListTablesCommand",
    module: "@aws-sdk/client-dynamodb",
  },
  {
    action: "rds:DescribeDBClusters",
    command: "DescribeDBClustersCommand",
    module: "@aws-sdk/client-rds",
  },
  {
    action: "rds:DescribeDBInstances",
    command: "DescribeDBInstancesCommand",
    module: "@aws-sdk/client-rds",
  },
  {
    action: "rds:DescribeDBSubnetGroups",
    command: "DescribeDBSubnetGroupsCommand",
    module: "@aws-sdk/client-rds",
  },
  {
    action: "lambda:ListFunctions",
    command: "ListFunctionsCommand",
    module: "@aws-sdk/client-lambda",
  },
  {
    action: "ecs:DescribeClusters",
    command: "DescribeClustersCommand",
    module: "@aws-sdk/client-ecs",
  },
  {
    action: "ecs:DescribeServices",
    command: "DescribeServicesCommand",
    module: "@aws-sdk/client-ecs",
  },
  {
    action: "ecs:ListClusters",
    command: "ListClustersCommand",
    module: "@aws-sdk/client-ecs",
  },
  {
    action: "ecs:ListServices",
    command: "ListServicesCommand",
    module: "@aws-sdk/client-ecs",
  },
  {
    action: "eks:DescribeCluster",
    command: "DescribeClusterCommand",
    module: "@aws-sdk/client-eks",
  },
  {
    action: "eks:DescribeNodegroup",
    command: "DescribeNodegroupCommand",
    module: "@aws-sdk/client-eks",
  },
  {
    action: "eks:ListClusters",
    command: "ListClustersCommand",
    module: "@aws-sdk/client-eks",
  },
  {
    action: "eks:ListNodegroups",
    command: "ListNodegroupsCommand",
    module: "@aws-sdk/client-eks",
  },
  {
    action: "elasticloadbalancing:DescribeListeners",
    command: "DescribeListenersCommand",
    module: "@aws-sdk/client-elastic-load-balancing-v2",
  },
  {
    action: "elasticloadbalancing:DescribeLoadBalancers",
    command: "DescribeLoadBalancersCommand",
    module: "@aws-sdk/client-elastic-load-balancing-v2",
  },
  {
    action: "elasticloadbalancing:DescribeTargetGroups",
    command: "DescribeTargetGroupsCommand",
    module: "@aws-sdk/client-elastic-load-balancing-v2",
  },
  {
    action: "elasticloadbalancing:DescribeTargetHealth",
    command: "DescribeTargetHealthCommand",
    module: "@aws-sdk/client-elastic-load-balancing-v2",
  },
  {
    action: "autoscaling:DescribeAutoScalingGroups",
    command: "DescribeAutoScalingGroupsCommand",
    module: "@aws-sdk/client-auto-scaling",
  },
  {
    action: "ec2:DescribeInstances",
    command: "DescribeInstancesCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "ec2:DescribeInternetGateways",
    command: "DescribeInternetGatewaysCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "ec2:DescribeNatGateways",
    command: "DescribeNatGatewaysCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "ec2:DescribeRouteTables",
    command: "DescribeRouteTablesCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "ec2:DescribeSubnets",
    command: "DescribeSubnetsCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "ec2:DescribeVpcEndpoints",
    command: "DescribeVpcEndpointsCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "ec2:DescribeVpcs",
    command: "DescribeVpcsCommand",
    module: "@aws-sdk/client-ec2",
  },
  {
    action: "tag:GetResources",
    command: "GetResourcesCommand",
    module: "@aws-sdk/client-resource-groups-tagging-api",
  },
  {
    action: "iam:ListAccountAliases",
    command: "ListAccountAliasesCommand",
    module: "@aws-sdk/client-iam",
  },
  {
    action: "sts:GetCallerIdentity",
    command: "GetCallerIdentityCommand",
    module: "@aws-sdk/client-sts",
  },
  {
    action: "sts:AssumeRole",
    command: "AssumeRoleCommand",
    module: "@aws-sdk/client-sts",
  },
] as const;

export type AllowedAwsCommand = (typeof allowedAwsCommands)[number];

export const isMutatingCommandName = (commandName: string): boolean =>
  mutatingCommandPrefixes.some((prefix) => commandName.startsWith(prefix));

export const isAllowedAwsCommand = (
  moduleName: string,
  commandName: string,
): boolean =>
  !isMutatingCommandName(commandName) &&
  allowedAwsCommands.some(
    (entry) => entry.module === moduleName && entry.command === commandName,
  );
