import { describe, expect, test } from "@jest/globals";
import { render, screen } from "@testing-library/react";

const SmokeView = () => <main>AWS Architecture Diagrammer</main>;

describe("frontend workspace", () => {
  test("renders through React Testing Library", () => {
    render(<SmokeView />);

    expect(screen.getByRole("main").textContent).toBe(
      "AWS Architecture Diagrammer",
    );
  });
});
