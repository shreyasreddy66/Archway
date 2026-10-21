import { CalciteNotice } from "@esri/calcite-components-react";

import type { RulesState } from "./useRules.js";

export type RulesNoticeProps = Readonly<{ state: RulesState }>;

/** Says when the example rules are in use, or why the rules file cannot be used. */
const RulesNotice = ({ state }: RulesNoticeProps) => {
  if (state.status === "ready" && state.source === "example") {
    return (
      <div className="rules-notice" aria-live="polite">
        <CalciteNotice kind="info" open closable>
          <span slot="title">Using the example rules file</span>
          <span slot="message">
            Sub-system tags follow {state.fileName}. Create ~/.aws-diagrammer/tag-rules.yaml to use your own.
          </span>
        </CalciteNotice>
      </div>
    );
  }
  if (state.status === "invalid" || state.status === "error") {
    return (
      <div className="rules-notice" aria-live="polite">
        <CalciteNotice kind="warning" open>
          <span slot="title">Sub-system views are unavailable</span>
          <span slot="message">
            {state.status === "invalid" ? `${state.fileName}: ${state.error}` : state.message}
          </span>
        </CalciteNotice>
      </div>
    );
  }
  return null;
};

export default RulesNotice;
