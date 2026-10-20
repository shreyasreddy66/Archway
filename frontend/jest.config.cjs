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
  },
  rootDir: ".",
  setupFilesAfterEnv: ["<rootDir>/src/test/setup.ts"],
  testEnvironment: "jsdom",
};
