const preset = require("../jest.preset.cjs");

/** @type {import('jest').Config} */
module.exports = {
  ...preset,
  cacheDirectory: "<rootDir>/../.jest-cache/backend",
  displayName: "backend",
  rootDir: ".",
  testEnvironment: "node",
};
