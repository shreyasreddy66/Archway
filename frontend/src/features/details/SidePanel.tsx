import { reachabilitySchema, type JsonValue, type Node, type ReachabilityEntry } from "@aws-diagrammer/shared";
import { CalciteButton } from "@esri/calcite-components-react";
import { useEffect, useRef } from "react";

import { typeLabelFor } from "../../diagram/flowModel.js";

export type SidePanelProps = Readonly<{
  node: Node;
  onClose: () => void;
}>;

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
const SidePanel = ({ node, onClose }: SidePanelProps) => {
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
