import type { RulesConfig } from "../schema/rulesConfig.js";

/** Rules with a non-default prefix, so tests prove tag keys come from config. */
export const rulesWith = (tagPrefix = "Fixture", connectsToDelimiter = ":"): RulesConfig => ({
  system: {
    name: tagPrefix,
    tagPrefix,
    subsystemSuffix: "Subsystem",
    connectsToSuffix: "ConnectsTo",
    connectsToDelimiter,
  },
  markings: { enabled: false, text: "UNCLASSIFIED", color: "#007a33" },
  defaults: { required: ["{prefix}.Subsystem"] },
  rules: [],
  exempt: { types: [] },
});
