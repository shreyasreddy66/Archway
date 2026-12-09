import { Handle, Position, type NodeProps } from "@xyflow/react";

import type { DiagramNode } from "../flowModel.js";

/** Region, VPC, AZ, and subnet groups in AWS reference style. */
const ContainerNode = ({ data }: NodeProps<DiagramNode>) => (
  <div className={`diagram-container diagram-container--${data.variant}`}>
    <Handle type="target" position={Position.Left} className="diagram-handle" isConnectable={false} />
    <div className="diagram-container__header">
      {data.icon === undefined ? null : <img src={data.icon} alt="" width={24} height={24} />}
      <span className="diagram-container__label">{data.label}</span>
      {data.cue === undefined ? null : <span className="diagram-container__cue">{data.cue}</span>}
      {data.resourceId === undefined ? null : (
        <span className="diagram-container__id" title={data.resourceId}>
          {data.resourceId}
        </span>
      )}
      {data.cidr === undefined ? null : (
        <span className="diagram-container__cidr" title={data.cidr}>
          {data.cidr}
        </span>
      )}
    </div>
    <Handle type="source" position={Position.Right} className="diagram-handle" isConnectable={false} />
  </div>
);

export default ContainerNode;
