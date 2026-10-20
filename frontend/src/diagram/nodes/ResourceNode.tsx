import { Handle, Position, type NodeProps } from "@xyflow/react";

import type { DiagramNode } from "../flowModel.js";

/** A single AWS resource or external route target. */
const ResourceNode = ({ data }: NodeProps<DiagramNode>) => (
  <div className={`diagram-resource diagram-resource--${data.variant}`}>
    <Handle type="target" position={Position.Left} className="diagram-handle" isConnectable={false} />
    {data.icon === undefined ? null : <img src={data.icon} alt="" width={32} height={32} />}
    <div className="diagram-resource__text">
      <span className="diagram-resource__label">{data.label}</span>
      <span className="diagram-resource__type">{data.typeLabel}</span>
    </div>
    <Handle type="source" position={Position.Right} className="diagram-handle" isConnectable={false} />
  </div>
);

export default ResourceNode;
