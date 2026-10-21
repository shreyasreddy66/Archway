import type { Graph } from "@aws-diagrammer/shared";
import { CalciteInput, CalciteLabel } from "@esri/calcite-components-react";
import { useMemo, useState } from "react";

import { eventValue } from "../../calciteEvents.js";
import { typeLabelFor } from "../../diagram/flowModel.js";
import { searchNodes } from "./searchIndex.js";

export type SearchBoxProps = Readonly<{
  graph: Graph;
  onSelect: (nodeId: string) => void;
}>;

/** Search by name, ID, or tag; choosing a result centers and highlights it. */
const SearchBox = ({ graph, onSelect }: SearchBoxProps) => {
  const [query, setQuery] = useState("");
  const matches = useMemo(() => searchNodes(graph, query), [graph, query]);

  return (
    <div className="search-box" role="search">
      <CalciteLabel>
        Search resources
        <CalciteInput
          label="Search resources"
          value={query}
          placeholder="Name, ID, or tag (key=value)"
          onCalciteInputInput={(event: Event) => setQuery(eventValue(event))}
        />
      </CalciteLabel>
      {query.trim() === "" ? null : matches.length === 0 ? (
        <p role="status">No matching resources</p>
      ) : (
        <ul aria-label="Search results" className="search-results">
          {matches.map((match) => (
            <li key={match.node.id}>
              <button
                type="button"
                onClick={() => {
                  onSelect(match.node.id);
                  setQuery("");
                }}
              >
                {match.node.name}
                <span className="search-results__meta">
                  {" "}
                  · {typeLabelFor(match.node.type)} · {match.reason}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default SearchBox;
