const preset = require("../jest.preset.cjs");

/** @type {import('jest').Config} */
module.exports = {
  ...preset,
  cacheDirectory: "<rootDir>/../.jest-cache/backend",
  displayName: "backend",
  moduleNameMapper: {
    ...preset.moduleNameMapper,
    "^@aws-diagrammer/shared$": "<rootDir>/../shared/src/index.ts",
  },
  rootDir: ".",
  testEnvironment: "node",
};
