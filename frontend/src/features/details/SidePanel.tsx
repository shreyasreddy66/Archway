import {
  declaredStubId,
  declaredStubType,
  externalContainerType,
  reachabilitySchema,
  type JsonValue,
  type Node,
  type ComplianceResult,
  type ReachabilityEntry,
  type ReferenceResolution,
  violationText,
} from "@aws-diagrammer/shared";
import { CalciteButton } from "@esri/calcite-components-react";
import { useEffect, useRef } from "react";

import { typeLabelFor } from "../../diagram/flowModel.js";

/** Declared-dependency context for the panel; omitted when the rules are unusable. */
export type PanelConnections = Readonly<{
  resolutions: readonly ReferenceResolution[];
  nameOf: (nodeId: string) => string;
  /** Centers and selects a node on the canvas. */
  onShowNode: (nodeId: string) => void;
}>;

export type SidePanelProps = Readonly<{
  node: Node;
  onClose: () => void;
  connections?: PanelConnections;
  /** Tag compliance for this resource; omitted for context, exempt types, or without rules. */
  compliance?: ComplianceResult;
}>;

/** The resource's tag-compliance violations, state, and references to review. */
const ComplianceSection = ({ compliance }: Readonly<{ compliance: ComplianceResult }>) => (
  <section aria-label="Tag compliance">
    <h3>Tag compliance</h3>
    {compliance.state === "unknown" ? (
      <p>Unknown: tags could not be read</p>
    ) : compliance.state === "compliant" ? (
      <p>Compliant</p>
    ) : (
      <ul className="details-violations">
        {compliance.violations.map((violation) => (
          <li key={violationText(violation)}>{violationText(violation)}</li>
        ))}
      </ul>
    )}
    {compliance.review.length === 0 ? null : (
      <p>{`Declared references to review: ${compliance.review.join(", ")}`}</p>
    )}
  </section>
);

const statusText: Readonly<Record<ReferenceResolution["status"], string>> = {
  resolved: "resolved",
  ambiguous: "ambiguous: add a type prefix such as rds: or ec2:",
  unresolved: "not found in this account; drawn outside it",
  malformed: "malformed",
};

const NodeLink = ({ nodeId, connections }: Readonly<{ nodeId: string; connections: PanelConnections }>) => (
  <CalciteButton appearance="transparent" kind="neutral" scale="s" onClick={() => connections.onShowNode(nodeId)}>
    {connections.nameOf(nodeId)}
  </CalciteButton>
);

/** The selected resource's ConnectsTo references and how each resolved. */
const ConnectsToSection = ({ node, connections }: Readonly<{ node: Node; connections: PanelConnections }>) => {
  const own = connections.resolutions.filter((resolution) => resolution.sourceId === node.id);
  if (own.length === 0) {
    return null;
  }
  return (
    <section aria-label="Connects to">
      <h3>Connects to</h3>
      <ul className="details-references">
        {own.map((resolution) => (
          <li key={resolution.reference}>
            <span>{resolution.reference}</span>{" "}
            <span className={`details-references__status details-references__status--${resolution.status}`}>
              ({statusText[resolution.status]}
              {resolution.status === "ambiguous" ? `; matches ${resolution.matchedTypes.join(", ")}` : ""})
            </span>
            {resolution.targetIds.length === 0 ? null : (
              <span className="details-references__targets">
                {resolution.targetIds.map((targetId) => (
                  <NodeLink key={targetId} nodeId={targetId} connections={connections} />
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

/** Every unresolved reference with its callers: typos look the same as real external systems. */
const ReviewSection = ({ connections }: Readonly<{ connections: PanelConnections }>) => {
  const unresolved = connections.resolutions.filter((resolution) => resolution.status === "unresolved");
  const references = [...new Set(unresolved.map((resolution) => resolution.reference))].sort();
  return (
    <section aria-label="Declared references to review">
      <h3>Declared references to review</h3>
      {references.length === 0 ? (
        <p>None</p>
      ) : (
        <ul className="details-references">
          {references.map((reference) => (
            <li key={reference}>
              <NodeLink nodeId={declaredStubId(reference)} connections={connections} />
              {" from "}
              {unresolved
                .filter((resolution) => resolution.reference === reference)
                .map((resolution) => (
                  <NodeLink key={resolution.sourceId} nodeId={resolution.sourceId} connections={connections} />
                ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

/** Attributes shown in their own sections or too structured for the list. */
const sectionAttrs = new Set(["reachability", "blackholeRoutes", "securityGroupIds"]);

/** `Array.isArray` narrows JSON arrays to `any[]`; this keeps the element type. */
const jsonList = (value: JsonValue | undefined): readonly JsonValue[] | undefined =>
  Array.isArray(value) ? (value as readonly JsonValue[]) : undefined;

/** Renders a JSON attribute value as compact text. */
export const attributeText = (value: JsonValue): string => {
  if (value === null) {
    return "—";
  }
  const list = jsonList(value);
  if (list !== undefined) {
    return list.length === 0 ? "—" : list.map((entry) => attributeText(entry)).join(", ");
  }
  if (typeof value === "object") {
    return Object.entries(value)
      .map(([key, entry]) => `${key}: ${attributeText(entry)}`)
      .join("; ");
  }
  return String(value);
};

const peerText = (entry: ReachabilityEntry): string =>
  entry.kind === "resource" ? (entry.peerName ?? entry.peer) : entry.kind === "self" ? "this security group" : entry.peer;

const ReachabilityTable = ({ caption, entries }: Readonly<{ caption: string; entries: readonly ReachabilityEntry[] }>) =>
  entries.length === 0 ? (
    <p>{caption}: none allowed</p>
  ) : (
    <table className="details-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Peer</th>
          <th scope="col">Protocol</th>
          <th scope="col">Ports</th>
          <th scope="col">Via</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr key={`${entry.kind}|${entry.peer}|${entry.protocol}|${entry.ports}|${entry.viaGroupId}`}>
            <td>{peerText(entry)}</td>
            <td>{entry.protocol}</td>
            <td>{entry.ports}</td>
            <td>{entry.viaGroupId}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

/** Details for the selected node: attributes, tags, reachability, and routes. */
const SidePanel = ({ node, onClose, connections, compliance }: SidePanelProps) => {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [node.id]);

  const reachability = reachabilitySchema.safeParse(node.attrs.reachability);
  const blackholes = jsonList(node.attrs.blackholeRoutes) ?? [];
  const attributes = Object.entries(node.attrs).filter(([key]) => !sectionAttrs.has(key));
  const tags = Object.entries(node.tags);

  return (
    <aside
      className="side-panel"
      aria-label="Resource details"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="side-panel__header">
        <h2 ref={heading} tabIndex={-1}>
          {node.name}
        </h2>
        <p>{typeLabelFor(node.type)}</p>
        <CalciteButton appearance="outline" onClick={onClose}>
          Close details
        </CalciteButton>
      </header>

      <section aria-label="Attributes">
        <h3>Attributes</h3>
        <dl className="details-list">
          <dt>ID</dt>
          <dd>{node.id}</dd>
          <dt>Region</dt>
          <dd>{node.region}</dd>
          {node.az === undefined ? null : (
            <>
              <dt>Availability Zone</dt>
              <dd>{node.az}</dd>
            </>
          )}
          {attributes.map(([key, value]) => (
            <div key={key} className="details-list__row">
              <dt>{key}</dt>
              <dd>{attributeText(value)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-label="Tags">
        <h3>Tags</h3>
        {node.tagReadState === "unknown" ? (
          <p>Tags unknown: they could not be read for this resource.</p>
        ) : tags.length === 0 ? (
          <p>No tags</p>
        ) : (
          <dl className="details-list">
            {tags.map(([key, value]) => (
              <div key={key} className="details-list__row">
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {compliance === undefined ? null : <ComplianceSection compliance={compliance} />}
      {connections === undefined ? null : <ConnectsToSection node={node} connections={connections} />}
      {connections !== undefined && (node.type === declaredStubType || node.type === externalContainerType) ? (
        <ReviewSection connections={connections} />
      ) : null}

      {node.attrs.reachability === undefined ? null : (
        <section aria-label="Security group reachability">
          <h3>Security group reachability</h3>
          {!reachability.success || reachability.data.state === "unknown" ? (
            <p>Reachability unknown: some security groups could not be read.</p>
          ) : null}
          {reachability.success ? (
            <>
              <ReachabilityTable caption="Inbound" entries={reachability.data.inbound} />
              <ReachabilityTable caption="Outbound" entries={reachability.data.outbound} />
            </>
          ) : null}
        </section>
      )}

      {blackholes.length === 0 ? null : (
        <section aria-label="Blackhole routes">
          <h3>Blackhole routes</h3>
          <ul>
            {blackholes.map((route) => (
              <li key={attributeText(route)}>{attributeText(route)}</li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
};

export default SidePanel;
