import { Handle, Position, type NodeProps } from "@xyflow/react";

import type { DiagramNode } from "../flowModel.js";

const countText = (count: number): string => `${count} instance${count === 1 ? "" : "s"}`;

/** An Auto Scaling group or EKS node group, collapsed by default with its member count. */
const GroupNode = ({ data }: NodeProps<DiagramNode>) => {
  const count = typeof data.memberCount === "number" ? data.memberCount : 0;
  const expanded = data.expanded === true;
  const toggle = typeof data.onToggle === "function" ? (data.onToggle as () => void) : undefined;
  return (
    <div className={`diagram-group diagram-group--${expanded ? "expanded" : "collapsed"}`}>
      <Handle type="target" position={Position.Left} className="diagram-handle" isConnectable={false} />
      {data.icon === undefined ? null : <img src={data.icon} alt="" width={32} height={32} />}
      <div className="diagram-resource__text">
        <span className="diagram-resource__label">{data.label}</span>
        <span className="diagram-resource__type">
          {data.typeLabel} · {countText(count)}
        </span>
      </div>
      <button
        type="button"
        className="diagram-group__toggle nodrag"
        aria-expanded={expanded}
        aria-label={`${expanded ? "Collapse" : "Expand"} ${data.label}, ${countText(count)}`}
        onClick={(event) => {
          event.stopPropagation();
          toggle?.();
        }}
      >
        {expanded ? "−" : "+"}
      </button>
      <Handle type="source" position={Position.Right} className="diagram-handle" isConnectable={false} />
    </div>
  );
};

export default GroupNode;
