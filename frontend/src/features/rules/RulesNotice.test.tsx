import { describe, expect, test } from "@jest/globals";
import { deriveTagKeys } from "@aws-diagrammer/shared";
import { render } from "@testing-library/react";

import { fixtureRules } from "../../test/rulesFixture.js";
import RulesNotice from "./RulesNotice.js";
import type { RulesState } from "./useRules.js";

const ready = (source: "user" | "example"): RulesState => ({
  status: "ready",
  rules: fixtureRules,
  tagKeys: deriveTagKeys(fixtureRules),
  delimiter: ":",
  source,
  fileName: source === "user" ? "tag-rules.yaml" : "tag-rules.example.yaml",
});

describe("RulesNotice", () => {
  test("says when the example rules file is in use, politely", () => {
    const { container } = render(<RulesNotice state={ready("example")} />);
    expect(container.textContent).toContain("Using the example rules file");
    expect(container.textContent).toContain("tag-rules.example.yaml");
    expect(container.querySelector('[aria-live="polite"]')).not.toBeNull();
  });

  test("names the file and reason when the rules are invalid", () => {
    const { container } = render(
      <RulesNotice state={{ status: "invalid", source: "user", fileName: "tag-rules.yaml", error: "system.tagPrefix: Required" }} />,
    );
    expect(container.textContent).toContain("Sub-system views are unavailable");
    expect(container.textContent).toContain("tag-rules.yaml: system.tagPrefix: Required");
  });

  test("shows fetch errors", () => {
    const { container } = render(<RulesNotice state={{ status: "error", message: "Unable to read the rules file" }} />);
    expect(container.textContent).toContain("Unable to read the rules file");
  });

  test("renders nothing while loading or with the user's own file", () => {
    expect(render(<RulesNotice state={{ status: "loading" }} />).container.innerHTML).toBe("");
    expect(render(<RulesNotice state={ready("user")} />).container.innerHTML).toBe("");
  });
});
