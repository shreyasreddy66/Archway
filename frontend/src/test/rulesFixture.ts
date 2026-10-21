import type { RulesConfig, RulesResponse } from "@aws-diagrammer/shared";

/** A rules file with a non-default prefix, so tests prove keys come from config. */
export const fixtureRules: RulesConfig = {
  system: {
    name: "Fixture",
    tagPrefix: "Fixture",
    subsystemSuffix: "Subsystem",
    connectsToSuffix: "ConnectsTo",
    connectsToDelimiter: ":",
  },
  markings: { enabled: false, text: "UNCLASSIFIED", color: "#007a33" },
  defaults: { required: ["{prefix}.Subsystem"] },
  rules: [],
  exempt: { types: [] },
};

export const fixtureRulesResponse = (source: "user" | "example" = "user"): RulesResponse => ({
  status: "ok",
  source,
  fileName: source === "user" ? "tag-rules.yaml" : "tag-rules.example.yaml",
  rules: fixtureRules,
});
