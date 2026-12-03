import { subnetAccess } from "../nodeLabels.js";
import type { Node } from "../schema/node.js";

/**
 * draw.io styles from its built-in AWS 4 library (`mxgraph.aws4.*`), so an
 * exported diagram stays editable and loads nothing from the network
 * (decision F3). Styles are draw.io style strings: `key=value;` pairs.
 */

/** AWS category fill colors used by the AWS 4 library. */
const colors = {
  compute: "#ED7100",
  networking: "#8C4FFF",
  database: "#C925D1",
  storage: "#7AA116",
  analytics: "#8C4FFF",
  general: "#232F3E",
} as const;

const resourceStyle = (shape: string, fill: string): string =>
  `sketch=0;outlineConnect=0;fontColor=#232F3E;gradientColor=none;fillColor=${fill};strokeColor=none;dashed=0;verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=12;fontStyle=0;aspect=fixed;pointerEvents=1;shape=mxgraph.aws4.${shape};`;

const serviceStyle = (icon: string, fill: string): string =>
  `sketch=0;outlineConnect=0;fontColor=#232F3E;gradientColor=none;fillColor=${fill};strokeColor=#ffffff;dashed=0;verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=12;fontStyle=0;aspect=fixed;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.${icon};`;

const groupStyle = (icon: string | undefined, stroke: string, fill: string, fontColor: string, dashed: boolean): string =>
  `points=[[0,0],[0.25,0],[0.5,0],[0.75,0],[1,0],[1,0.25],[1,0.5],[1,0.75],[1,1],[0.75,1],[0.5,1],[0.25,1],[0,1],[0,0.75],[0,0.5],[0,0.25]];outlineConnect=0;gradientColor=none;html=1;whiteSpace=wrap;fontSize=12;fontStyle=0;container=1;pointerEvents=0;collapsible=0;recursiveResize=0;${
    icon === undefined ? "rounded=0;" : `shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.${icon};`
  }strokeColor=${stroke};fillColor=${fill};verticalAlign=top;align=left;spacingLeft=30;fontColor=${fontColor};dashed=${dashed ? 1 : 0};`;

/** Container node types and their AWS 4 group styles. */
const groupStyles: Readonly<Record<string, string>> = {
  "container:region": groupStyle("group_region", "#00A4A6", "none", "#147EBA", true),
  "ec2:vpc": groupStyle("group_vpc2", "#8C4FFF", "none", "#AAB7B8", false),
  "container:availability-zone": groupStyle(undefined, "#147EBA", "none", "#147EBA", true),
  "container:regional-services": groupStyle(undefined, "#7D8998", "none", "#5A6C86", true),
  "container:external": groupStyle(undefined, "#7D8998", "none", "#5A6C86", true),
  "public-subnet": groupStyle("group_security_group", "#7AA116", "#F2F6E8", "#248814", false),
  "private-subnet": groupStyle("group_security_group", "#00A4A6", "#E6F6F7", "#147EBA", false),
  "autoscaling:group": groupStyle("group_auto_scaling_group", "#ED7100", "none", "#ED7100", true),
  "eks:nodegroup": groupStyle("group_auto_scaling_group", "#ED7100", "none", "#ED7100", true),
};

/** Resource node types and their AWS 4 icon styles. */
const resourceStyles: Readonly<Record<string, string>> = {
  "ec2:instance": resourceStyle("instance2", colors.compute),
  "ec2:internet-gateway": resourceStyle("internet_gateway", colors.networking),
  "ec2:nat-gateway": resourceStyle("nat_gateway", colors.networking),
  "ec2:route-table": resourceStyle("route_table", colors.networking),
  "ec2:vpc-endpoint": resourceStyle("endpoints", colors.networking),
  "ec2:transit-gateway": serviceStyle("transit_gateway", colors.networking),
  "ec2:vpc-peering-connection": resourceStyle("peering", colors.networking),
  "elb:load-balancer": resourceStyle("application_load_balancer", colors.networking),
  "elb:target-group": serviceStyle("elastic_load_balancing", colors.networking),
  "eks:cluster": serviceStyle("eks", colors.compute),
  "ecs:cluster": serviceStyle("ecs", colors.compute),
  "ecs:service": resourceStyle("ecs_service", colors.compute),
  "lambda:function": resourceStyle("lambda_function", colors.compute),
  "rds:db-instance": resourceStyle("rds_instance", colors.database),
  "rds:db-cluster": serviceStyle("aurora", colors.database),
  "dynamodb:table": resourceStyle("table", colors.database),
  "s3:bucket": resourceStyle("bucket", colors.storage),
  "efs:file-system": serviceStyle("elastic_file_system", colors.storage),
  "elasticache:replication-group": serviceStyle("elasticache", colors.database),
  "elasticache:cache-cluster": serviceStyle("elasticache", colors.database),
  "opensearch:domain": serviceStyle("elasticsearch_service", colors.analytics),
  "external:vpc": groupStyle("group_vpc2", "#8C4FFF", "none", "#AAB7B8", true),
  "external:instance": resourceStyle("instance2", colors.compute),
  "external:lambda-function": resourceStyle("lambda_function", colors.compute),
  "external:internet-gateway": resourceStyle("internet_gateway", colors.networking),
  "external:egress-only-internet-gateway": resourceStyle("internet_gateway", colors.networking),
  "external:nat-gateway": resourceStyle("nat_gateway", colors.networking),
  "external:network-interface": resourceStyle("elastic_network_interface", colors.networking),
  "external:vpn-gateway": resourceStyle("vpn_gateway", colors.networking),
  "external:vpc-peering-connection": resourceStyle("peering", colors.networking),
  "external:carrier-gateway": resourceStyle("internet_gateway", colors.networking),
  "external:transit-gateway": serviceStyle("transit_gateway", colors.networking),
  "external:vpc-endpoint": resourceStyle("endpoints", colors.networking),
  "external:local-gateway": resourceStyle("router", colors.networking),
  "external:gateway": resourceStyle("router", colors.networking),
};

/** A plain rounded box for anything the AWS 4 library has no shape for (F3). */
export const fallbackStyle =
  "rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=#7D8998;dashed=1;fontColor=#232F3E;fontSize=12;";

/** Types drawn as draw.io containers (cells that hold child cells). */
export const drawioContainerTypes: readonly string[] = [
  "container:region",
  "ec2:vpc",
  "container:availability-zone",
  "container:regional-services",
  "container:external",
  "ec2:subnet",
  "autoscaling:group",
  "eks:nodegroup",
];

/** The style key for a node: subnets split into public and private. */
const styleKey = (node: Pick<Node, "type" | "attrs">): string =>
  subnetAccess(node) === undefined ? node.type : `${subnetAccess(node)}-subnet`;

/** Network load balancers use their own AWS 4 shape. */
const variant = (node: Pick<Node, "type" | "attrs">): string | undefined =>
  node.type === "elb:load-balancer" && node.attrs.loadBalancerType === "network"
    ? resourceStyle("network_load_balancer", colors.networking)
    : undefined;

/** The draw.io style for a node: an AWS 4 group, icon, or the fallback. */
export const drawioStyleFor = (node: Pick<Node, "type" | "attrs">): string =>
  variant(node) ?? groupStyles[styleKey(node)] ?? resourceStyles[node.type] ?? fallbackStyle;

/** Every node type with a specific AWS 4 style, for the coverage test. */
export const drawioStyledTypes: readonly string[] = [
  ...Object.keys(groupStyles).filter((key) => !key.endsWith("-subnet")),
  "ec2:subnet",
  ...Object.keys(resourceStyles),
].sort();
