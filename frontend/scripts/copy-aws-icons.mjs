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
  "ec2-instance.svg": `Resource-Icons_${iconRelease}/Res_Compute/Res_Amazon-EC2_Instance_48.svg`,
  "transit-gateway.svg": `Architecture-Service-Icons_${iconRelease}/Arch_Networking-Content-Delivery/48/Arch_AWS-Transit-Gateway_48.svg`,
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
