import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@esri/calcite-components/main.css";
import "@xyflow/react/dist/style.css";
import { createApiClient } from "./api/client.js";
import App from "./App.js";
import { configureCalciteAssets } from "./calcite.js";
import "./calciteComponents.js";
import "./styles.css";

configureCalciteAssets();

const container = document.querySelector<HTMLDivElement>("#root");

if (container === null) {
  throw new Error("Missing application root");
}

createRoot(container).render(
  <StrictMode>
    <App client={createApiClient()} />
  </StrictMode>,
);
