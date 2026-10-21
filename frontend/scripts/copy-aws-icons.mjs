// Copies only the AWS Architecture Icons Milestone 1 needs from the vendored
// package into frontend/public/assets/aws. Run manually after updating the
// vendor package: `npm run copy:aws-icons --workspace frontend`.
// The app never reads vendor/ at runtime.
import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const iconRelease = "07312026";

/** Destination file name -> path inside the icon package. */
export const iconManifest = {
  "region.svg": `Architecture-Group-Icons_${iconRelease}/Region_32.svg`,
  "vpc.svg": `Architecture-Group-Icons_${iconRelease}/Virtual-private-cloud-VPC_32.svg`,
  "public-subnet.svg": `Architecture-Group-Icons_${iconRelease}/Public-subnet_32.svg`,
  "private-subnet.svg": `Architecture-Group-Icons_${iconRelease}/Private-subnet_32.svg`,
  "route-table.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Amazon-Route-53_Route-Table_48.svg`,
  "internet-gateway.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Amazon-VPC_Internet-Gateway_48.svg`,
  "nat-gateway.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Amazon-VPC_NAT-Gateway_48.svg`,
  "vpc-endpoint.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Amazon-VPC_Endpoints_48.svg`,
  "network-interface.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Amazon-VPC_Elastic-Network-Interface_48.svg`,
  "vpn-gateway.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Amazon-VPC_VPN-Gateway_48.svg`,
  "peering-connection.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Amazon-VPC_Peering-Connection_48.svg`,
  "carrier-gateway.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Amazon-VPC_Carrier-Gateway_48.svg`,
  "router.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Amazon-VPC_Router_48.svg`,
  // Milestone 3: declared references outside the account (decision D5).
  "generic-application.svg": `Resource-Icons_${iconRelease}/Res_General-Icons/Res_48_Light/Res_Generic-Application_48_Light.svg`,
  "ec2-instance.svg": `Resource-Icons_${iconRelease}/Res_Compute/Res_Amazon-EC2_Instance_48.svg`,
  "transit-gateway.svg": `Architecture-Service-Icons_${iconRelease}/Arch_Networking-Content-Delivery/48/Arch_AWS-Transit-Gateway_48.svg`,
  // Milestone 2 (decision C17): Group icon where AWS defines one, else Resource, else Service.
  "auto-scaling-group.svg": `Architecture-Group-Icons_${iconRelease}/Auto-Scaling-group_32.svg`,
  "application-load-balancer.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Elastic-Load-Balancing_Application-Load-Balancer_48.svg`,
  "network-load-balancer.svg": `Resource-Icons_${iconRelease}/Res_Networking-Content-Delivery/Res_Elastic-Load-Balancing_Network-Load-Balancer_48.svg`,
  "elastic-load-balancing.svg": `Architecture-Service-Icons_${iconRelease}/Arch_Networking-Content-Delivery/48/Arch_Elastic-Load-Balancing_48.svg`,
  "eks.svg": `Architecture-Service-Icons_${iconRelease}/Arch_Containers/48/Arch_Amazon-Elastic-Kubernetes-Service_48.svg`,
  "ecs.svg": `Architecture-Service-Icons_${iconRelease}/Arch_Containers/48/Arch_Amazon-Elastic-Container-Service_48.svg`,
  "ecs-service.svg": `Resource-Icons_${iconRelease}/Res_Containers/Res_Amazon-Elastic-Container-Service_Service_48.svg`,
  "lambda-function.svg": `Resource-Icons_${iconRelease}/Res_Compute/Res_AWS-Lambda_Lambda-Function_48.svg`,
  "rds-instance.svg": `Resource-Icons_${iconRelease}/Res_Databases/Res_Amazon-Aurora_Amazon-RDS-Instance_48.svg`,
  "aurora.svg": `Architecture-Service-Icons_${iconRelease}/Arch_Databases/48/Arch_Amazon-Aurora_48.svg`,
  "dynamodb-table.svg": `Resource-Icons_${iconRelease}/Res_Databases/Res_Amazon-DynamoDB_Table_48.svg`,
  "s3.svg": `Architecture-Service-Icons_${iconRelease}/Arch_Storage/48/Arch_Amazon-Simple-Storage-Service_48.svg`,
  "efs.svg": `Architecture-Service-Icons_${iconRelease}/Arch_Storage/48/Arch_Amazon-EFS_48.svg`,
  "elasticache-redis.svg": `Resource-Icons_${iconRelease}/Res_Databases/Res_Amazon-ElastiCache_ElastiCache-for-Redis_48.svg`,
  "elasticache-memcached.svg": `Resource-Icons_${iconRelease}/Res_Databases/Res_Amazon-ElastiCache_ElastiCache-for-Memcached_48.svg`,
  "elasticache-node.svg": `Resource-Icons_${iconRelease}/Res_Databases/Res_Amazon-ElastiCache_Cache-Node_48.svg`,
  "opensearch.svg": `Architecture-Service-Icons_${iconRelease}/Arch_Analytics/48/Arch_Amazon-OpenSearch-Service_48.svg`,
};

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vendorRoot = resolve(frontendRoot, "../vendor/aws-icons");
const outputRoot = join(frontendRoot, "public", "assets", "aws");

/** The extracted package directory for the pinned release (not the zip). */
export const findIconPackage = async (root = vendorRoot) => {
  const entries = await readdir(root, { withFileTypes: true });
  const match = entries
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(`Icon-package_${iconRelease}`))
    .map((entry) => entry.name)
    .sort()[0];
  if (match === undefined) {
    throw new Error(`AWS Architecture Icons ${iconRelease} not found under ${root}`);
  }
  return join(root, match);
};

const main = async () => {
  const packageRoot = await findIconPackage();
  await mkdir(outputRoot, { recursive: true });
  for (const [destination, source] of Object.entries(iconManifest).sort(([a], [b]) => (a < b ? -1 : 1))) {
    await copyFile(join(packageRoot, source), join(outputRoot, destination));
  }
  const manifest = {
    release: `AWS Architecture Icons ${iconRelease}`,
    icons: Object.fromEntries(Object.entries(iconManifest).sort(([a], [b]) => (a < b ? -1 : 1))),
  };
  await writeFile(join(outputRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  process.stdout.write(`Copied ${Object.keys(iconManifest).length} AWS icons (${iconRelease})\n`);
};

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
