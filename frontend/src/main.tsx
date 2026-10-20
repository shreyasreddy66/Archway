import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

const container = document.querySelector<HTMLDivElement>("#root");

if (container === null) {
  throw new Error("Missing application root");
}

createRoot(container).render(
  <StrictMode>
    <main>AWS Architecture Diagrammer</main>
  </StrictMode>,
);
