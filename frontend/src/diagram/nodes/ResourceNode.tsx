import { Handle, Position, type NodeProps } from "@xyflow/react";

import type { DiagramNode } from "../flowModel.js";

/** A single AWS resource or external route target. */
const ResourceNode = ({ data }: NodeProps<DiagramNode>) => (
  <div className={`diagram-resource diagram-resource--${data.variant}`}>
    <Handle type="target" position={Position.Left} className="diagram-handle" isConnectable={false} />
    {data.icon === undefined ? null : <img src={data.icon} alt="" width={32} height={32} />}
    <div className="diagram-resource__text">
      <span className="diagram-resource__label">{data.label}</span>
      <span className="diagram-resource__type">{data.secondary ?? data.typeLabel}</span>
      {data.role === "shared" && data.subsystem !== undefined ? (
        <span className="diagram-resource__subsystem">{data.subsystem}</span>
      ) : null}
      {data.flag === undefined ? null : (
        <span className="diagram-resource__badge">
          {data.flag === "needs-subsystem-tag" ? "Needs a sub-system tag" : "Tags unreadable"}
        </span>
      )}
    </div>
    <Handle type="source" position={Position.Right} className="diagram-handle" isConnectable={false} />
  </div>
);

export default ResourceNode;
