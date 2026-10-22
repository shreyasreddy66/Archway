const preset = require("../jest.preset.cjs");

/** @type {import('jest').Config} */
module.exports = {
  ...preset,
  cacheDirectory: "<rootDir>/../.jest-cache/frontend",
  displayName: "frontend",
  moduleNameMapper: {
    ...preset.moduleNameMapper,
    "^@aws-diagrammer/shared$": "<rootDir>/../shared/src/index.ts",
    "^@esri/calcite-components$": "<rootDir>/src/test/calciteCoreMock.ts",
    "^@esri/calcite-components-react$": "<rootDir>/src/test/calciteMock.tsx",
    // React Flow's browser build uses ESM syntax in .js files without "type": "module";
    // Jest loads the equivalent .mjs builds instead.
    "^@xyflow/react$": "<rootDir>/../node_modules/@xyflow/react/dist/esm/index.mjs",
    "^@xyflow/system$": "<rootDir>/../node_modules/@xyflow/system/dist/esm/index.mjs",
    // pptxgenjs's ESM build has the same problem; its CommonJS build is equivalent.
    "^pptxgenjs$": "<rootDir>/../node_modules/pptxgenjs/dist/pptxgen.cjs.js",
  },
  rootDir: ".",
  setupFilesAfterEnv: ["<rootDir>/src/test/setup.ts"],
  testEnvironment: "jsdom",
};
