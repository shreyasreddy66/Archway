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
