import { describe, expect, test } from "@jest/globals";
import { readFile, readdir } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import {
  allowedAwsCommands,
  isAllowedAwsCommand,
  isMutatingCommandName,
} from "./allowedCommands.js";

type SdkImport = Readonly<{
  command: string;
  file: string;
  module: string;
}>;

const awsClientPrefix = "@aws-sdk/client-";
const currentDirectory = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(currentDirectory, "../..");
const sourceRoot = join(backendRoot, "src");
const fixtureRoot = join(backendRoot, "test", "fixtures");

const collectTypeScriptFiles = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const nestedFiles = await Promise.all(
    entries
      .sort((left, right) => left.name.localeCompare(right.name))
      .map(async (entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
          return collectTypeScriptFiles(path);
        }
        return [path];
      }),
  );

  return nestedFiles.flat().filter((path) => [".ts", ".tsx"].includes(extname(path)));
};

const parseSdkImports = (sourceText: string, file: string): SdkImport[] => {
  const sourceFile = ts.createSourceFile(
    file,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const imports: SdkImport[] = [];

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) {
      continue;
    }
    if (!ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const moduleName = statement.moduleSpecifier.text;
    if (!moduleName.startsWith(awsClientPrefix)) {
      continue;
    }
    const importClause = statement.importClause;
    if (importClause?.name !== undefined) {
      imports.push({ command: "<default import>", file, module: moduleName });
    }
    const bindings = importClause?.namedBindings;
    if (bindings === undefined) {
      continue;
    }
    if (ts.isNamespaceImport(bindings)) {
      imports.push({ command: "<namespace import>", file, module: moduleName });
      continue;
    }
    for (const element of bindings.elements) {
      const importedName = element.propertyName?.text ?? element.name.text;
      if (importedName.endsWith("Command")) {
        imports.push({ command: importedName, file, module: moduleName });
      }
    }
  }

  return imports;
};

const policyPath = join(backendRoot, "policies", "least-privilege.json");

describe("AWS SDK command allowlist", () => {
  test("accepts allowed named and aliased command imports", async () => {
    const fixture = await readFile(join(fixtureRoot, "allowed-import.ts.txt"), "utf8");
    const imports = parseSdkImports(fixture, "allowed-import.ts.txt");

    expect(imports).toHaveLength(2);
    expect(
      imports.every(({ command, module }) => isAllowedAwsCommand(module, command)),
    ).toBe(true);
  });

  test("rejects unlisted, default, and namespace imports", async () => {
    const fixture = await readFile(
      join(fixtureRoot, "disallowed-import.ts.txt"),
      "utf8",
    );
    const imports = parseSdkImports(fixture, "disallowed-import.ts.txt");

    expect(imports.map(({ command }) => command)).toEqual([
      "<default import>",
      "<namespace import>",
      "DeleteVpcCommand",
    ]);
    expect(
      imports.every(({ command, module }) => !isAllowedAwsCommand(module, command)),
    ).toBe(true);
  });

  test.each([
    "CreateThingCommand",
    "UpdateThingCommand",
    "PutThingCommand",
    "DeleteThingCommand",
    "ModifyThingCommand",
    "AttachThingCommand",
    "DetachThingCommand",
    "StartThingCommand",
    "StopThingCommand",
    "TagThingCommand",
    "UntagThingCommand",
  ])("classifies %s as mutating", (commandName) => {
    expect(isMutatingCommandName(commandName)).toBe(true);
  });

  test("allows every SDK command import under backend/src", async () => {
    const files = await collectTypeScriptFiles(sourceRoot);
    const imports = (
      await Promise.all(
        files.map(async (file) =>
          parseSdkImports(await readFile(file, "utf8"), file),
        ),
      )
    ).flat();
    const violations = imports.filter(
      ({ command, module }) => !isAllowedAwsCommand(module, command),
    );

    expect(violations).toEqual([]);
  });

  test("keeps the least-privilege policy read-only and synchronized", async () => {
    const policyText = await readFile(policyPath, "utf8");
    const policy = JSON.parse(policyText) as {
      Statement: ReadonlyArray<{ Action: readonly string[] }>;
    };
    const actions = policy.Statement.flatMap((statement) => statement.Action).sort();
    const allowedActions = allowedAwsCommands.map(({ action }) => action).sort();

    expect(actions).toEqual(allowedActions);
    expect(actions).toEqual([
      "autoscaling:DescribeAutoScalingGroups",
      "dynamodb:DescribeTable",
      "dynamodb:ListTables",
      "ec2:DescribeInstances",
      "ec2:DescribeInternetGateways",
      "ec2:DescribeNatGateways",
      "ec2:DescribeRouteTables",
      "ec2:DescribeSecurityGroups",
      "ec2:DescribeSubnets",
      "ec2:DescribeTransitGatewayAttachments",
      "ec2:DescribeTransitGateways",
      "ec2:DescribeVpcEndpoints",
      "ec2:DescribeVpcPeeringConnections",
      "ec2:DescribeVpcs",
      "ecs:DescribeClusters",
      "ecs:DescribeServices",
      "ecs:ListClusters",
      "ecs:ListServices",
      "eks:DescribeCluster",
      "eks:DescribeNodegroup",
      "eks:ListClusters",
      "eks:ListNodegroups",
      "elasticache:DescribeCacheClusters",
      "elasticache:DescribeCacheSubnetGroups",
      "elasticache:DescribeReplicationGroups",
      "elasticfilesystem:DescribeFileSystems",
      "elasticfilesystem:DescribeMountTargetSecurityGroups",
      "elasticfilesystem:DescribeMountTargets",
      "elasticloadbalancing:DescribeListeners",
      "elasticloadbalancing:DescribeLoadBalancers",
      "elasticloadbalancing:DescribeTargetGroups",
      "elasticloadbalancing:DescribeTargetHealth",
      "es:DescribeDomains",
      "es:ListDomainNames",
      "iam:ListAccountAliases",
      "lambda:ListFunctions",
      "rds:DescribeDBClusters",
      "rds:DescribeDBInstances",
      "rds:DescribeDBSubnetGroups",
      "s3:GetBucketLocation",
      "s3:GetBucketTagging",
      "s3:ListAllMyBuckets",
      "sts:AssumeRole",
      "sts:GetCallerIdentity",
      "tag:GetResources",
    ]);
    expect(
      allowedAwsCommands.every(({ command }) => !isMutatingCommandName(command)),
    ).toBe(true);
  });
});
