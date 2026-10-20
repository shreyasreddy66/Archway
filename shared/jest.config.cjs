const preset = require("../jest.preset.cjs");

/** @type {import('jest').Config} */
module.exports = {
  ...preset,
  cacheDirectory: "<rootDir>/../.jest-cache/shared",
  displayName: "shared",
  rootDir: ".",
  testEnvironment: "node",
};
