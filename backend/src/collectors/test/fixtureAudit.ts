/**
 * Scrubbing audit for recorded fixtures. It flags only real AWS identifier
 * shapes (known prefix plus 8 or 17 hex characters), non-synthetic 12-digit
 * account IDs, non-RFC 5737 IPv4 addresses, access-key values, and
 * credential-shaped keys. Synthetic IDs such as `i-fixture-web-01` pass.
 */
export type FixtureViolation = Readonly<{ path: string; reason: string }>;

const credentialKeyPattern =
  /^(?:accesskeyid|secretaccesskey|sessiontoken|aws_access_key_id|aws_secret_access_key|aws_session_token|credentials|password|secretstring|externalid)$/i;
const accessKeyPattern = /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/;
// Real EC2 resource IDs: a known prefix and 8 or 17 lowercase hex characters.
const realResourceIdPattern =
  /\b(?:vpc|subnet|rtb|rtbassoc|igw|nat|vpce|eni|eipalloc|vgw|tgw|tgw-attach|tgw-rtb|pcx|eigw|cagw|lgw|pl|i|sg|sgr|acl|lt|ami|vol|snap|fs|fsmt|fsap)-(?:[0-9a-f]{17}|[0-9a-f]{8})\b/;
const accountIdPattern = /(?<!\d)\d{12}(?!\d)/g;
const ipv4Pattern = /(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\d.])/g;

export const syntheticAccountIds: readonly string[] = ["111122223333", "123456789012"];

// RFC 5737 documentation ranges, plus the default route.
const isDocumentationAddress = (octets: readonly number[]): boolean => {
  const [a, b, c, d] = octets;
  return (
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    (a === 0 && b === 0 && c === 0 && d === 0)
  );
};

const auditString = (value: string, path: string): FixtureViolation[] => {
  const violations: FixtureViolation[] = [];
  if (accessKeyPattern.test(value)) {
    violations.push({ path, reason: "access-key-shaped value" });
  }
  if (realResourceIdPattern.test(value)) {
    violations.push({ path, reason: "real AWS resource ID shape" });
  }
  for (const [accountId] of value.matchAll(accountIdPattern)) {
    if (!syntheticAccountIds.includes(accountId)) {
      violations.push({ path, reason: `non-synthetic account ID ${accountId}` });
    }
  }
  for (const match of value.matchAll(ipv4Pattern)) {
    if (!isDocumentationAddress(match.slice(1, 5).map(Number))) {
      violations.push({ path, reason: `non-documentation IPv4 address ${match[0]}` });
    }
  }
  return violations;
};

/** Recursively finds credential-shaped keys and non-synthetic identifiers. */
export const findFixtureViolations = (value: unknown, path = "$"): FixtureViolation[] => {
  if (typeof value === "string") {
    return auditString(value, path);
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findFixtureViolations(item, `${path}[${index}]`));
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => [
      ...(credentialKeyPattern.test(key)
        ? [{ path: `${path}.${key}`, reason: "credential-shaped key" }]
        : []),
      ...auditString(key, `${path}.${key}`),
      ...findFixtureViolations(item, `${path}.${key}`),
    ]);
  }
  return [];
};
