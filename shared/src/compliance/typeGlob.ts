/**
 * Matches a node type against a rules-file type pattern: an exact type
 * (`lambda:function`) or `*` wildcards (`ec2:*`, `*`).
 */
export const matchesTypeGlob = (pattern: string, type: string): boolean => {
  const escaped = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, "\\$&"))
    .join(".*");
  return new RegExp(`^${escaped}$`, "u").test(type);
};

export const matchesAnyTypeGlob = (patterns: readonly string[], type: string): boolean =>
  patterns.some((pattern) => matchesTypeGlob(pattern, type));
