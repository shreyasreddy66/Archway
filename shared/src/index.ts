export const graphSchemaVersion = 1;

export { coverageCodes, coverageGaps, coverageLines, coverageNote } from "./coverage.js";
export type { CoverageGap, CoverageRegion } from "./coverage.js";

export {
  groupNodeTypes,
  jsonValueSchema,
  nodeSchema,
  tagReadStateSchema,
} from "./schema/node.js";
export type { JsonValue, Node, TagReadState } from "./schema/node.js";
export { edgeKindSchema, edgeOriginSchema, edgeSchema } from "./schema/edge.js";
export { reachabilityEntrySchema, reachabilitySchema } from "./schema/reachability.js";
export type { Reachability, ReachabilityEntry } from "./schema/reachability.js";
export { securityGroupRuleSchema, securityGroupSchema } from "./schema/securityGroup.js";
export type { SecurityGroup, SecurityGroupRule } from "./schema/securityGroup.js";
export type { Edge, EdgeKind, EdgeOrigin } from "./schema/edge.js";
export {
  deriveTagKeys,
  expandRequiredTagKey,
  isConnectsToTagKey,
  parseRulesConfigYaml,
  rulesConfigSchema,
  rulesFileEntrySchema,
  rulesFileIdSchema,
  rulesFilesResponseSchema,
  rulesResponseSchema,
  rulesSourceSchema,
} from "./schema/rulesConfig.js";
export type { RulesConfig, RulesFileEntry, RulesResponse, RulesSource } from "./schema/rulesConfig.js";
export {
  awsIdentitySchema,
  awsPartitionSchema,
  collectorResultSchema,
  graphSchema,
  scanSchema,
  scanWarningSchema,
} from "./schema/scan.js";
export type {
  AwsIdentity,
  AwsPartition,
  CollectorResult,
  Graph,
  Scan,
  ScanWarning,
} from "./schema/scan.js";

export { parseConnectsTo, referenceTypes } from "./dependencies/parseConnectsTo.js";
export type { ConnectsToReference, ParsedConnectsTo, ReferenceType } from "./dependencies/parseConnectsTo.js";
export { resolveConnectsTo } from "./dependencies/resolveConnectsTo.js";
export type { ReferenceResolution, ReferenceStatus, ResolvedConnectsTo } from "./dependencies/resolveConnectsTo.js";
export {
  declaredStubId,
  declaredStubType,
  externalContainerId,
  externalContainerType,
  withDeclaredDependencies,
} from "./dependencies/withDeclaredDependencies.js";
export type { DeclaredDependencies } from "./dependencies/withDeclaredDependencies.js";
export { contextNodeTypes, isContextNode, subsystemIndex, subsystemOf } from "./subsystems/subsystemIndex.js";
export type { SubsystemEntry, SubsystemIndex, SubsystemTagKeys } from "./subsystems/subsystemIndex.js";
export { dependencyEdgeKinds, subsystemView } from "./subsystems/subsystemView.js";
export type { SubsystemView, ViewEntry, ViewFlag, ViewRole } from "./subsystems/subsystemView.js";
export { matchesAnyTypeGlob, matchesTypeGlob } from "./compliance/typeGlob.js";
export { evaluateCompliance, isClaimable, requiredKeysFor, violationText } from "./compliance/evaluateCompliance.js";
export type { ComplianceResult, ComplianceState, Violation } from "./compliance/evaluateCompliance.js";
export { unassigned, unassignedIds } from "./subsystems/unassigned.js";
export type { Unassigned, UnassignedCategory } from "./subsystems/unassigned.js";
export { withContext } from "./subsystems/subsystemView.js";
export { sortUnassignedRows, unassignedCsv, unassignedHeader, unassignedRows } from "./subsystems/unassignedRows.js";
export type { SortDirection, UnassignedRow, UnassignedSortKey } from "./subsystems/unassignedRows.js";
export { exportStamp } from "./export/exportStamp.js";
export type { ExportStamp } from "./export/exportStamp.js";
export { csvCell, toCsv } from "./export/csv.js";
export { complianceText, inventoryCsv, inventoryHeader, inventoryRows, tagsText } from "./export/inventory.js";
export { sampleGeometry, sharedExporters } from "./export/exporters.js";
export type { ExporterSample, RegisteredExporter } from "./export/exporters.js";
export { contrastRatio, markingTextColor, relativeLuminance } from "./export/markingColors.js";
export { edgeLayoutId, exportGeometry } from "./export/geometry.js";
export type { ExportBox, ExportEdge, ExportGeometry, LayoutBox, LayoutRoute, Point } from "./export/geometry.js";
export { escapeXml, toSvg } from "./export/svg.js";
export type { SvgExportInput } from "./export/svg.js";
export { drawioContainerTypes, drawioStyleFor, drawioStyledTypes, fallbackStyle } from "./export/drawioShapes.js";
export { containerBoxes, diagramOrigin, drawioCellId, drawioEdgeId, drawioPage, roleStyle, toDrawio } from "./export/drawio.js";
export type { DrawioExportInput } from "./export/drawio.js";
export {
  containerLabel,
  secondaryLine,
  subnetAccess,
  subnetAccessText,
  subnetAriaCue,
  subnetCidr,
  subnetLabel,
  vpcAriaCue,
  vpcCidr,
  vpcId,
  vpcLabel,
} from "./nodeLabels.js";
export type { SubnetAccess } from "./nodeLabels.js";
