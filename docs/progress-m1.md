# Milestone 1 Progress

## Run summary

- Completed: 1.1, 1.2.
- Blocked: none.
- Provisional decisions to review: none.
- Remaining: 2.1 through 11.2.
- Review first: Jest 29/ts-jest 29 ESM invocation uses Node's
  `--experimental-vm-modules` flag and repository-local caches.

## Task log

### Task 1.1 — Workspace and strict TypeScript skeleton

- Summary: Created npm workspaces for backend, frontend, and shared; strict
  TypeScript and ESLint configuration; placeholder backend/frontend entry
  points; cross-platform development launcher; all required root scripts. The
  Milestone 1 `test:e2e` command prints the required placeholder message and no
  Playwright package/configuration was added.
- Files: `package.json`, `package-lock.json`, `tsconfig.base.json`,
  `eslint.config.js`, `.gitignore`, `scripts/dev.mjs`, workspace package and
  TypeScript configs, `backend/src/index.ts`, `frontend/src/main.tsx`,
  `frontend/index.html`, `frontend/vite.config.ts`, `shared/src/index.ts`, plus
  the governing/planning documents added to the branch.
- Tests: no test files in this configuration task. Verified
  `npm run typecheck`, `npm run lint`, `npm test`, and the exact `test:e2e`
  placeholder output.
- New dependencies: TypeScript (strict compilation); ESLint, `@eslint/js`, and
  `typescript-eslint` (typed linting); Node/React type packages (compile-time
  types); React and React DOM (required frontend runtime); Vite and its React
  plugin (required frontend build/dev tooling). All install locally and require
  no runtime network access.
- Golden files: none.

### Task 1.2 — Jest with ts-jest in ESM mode

- Summary: Added a shared ts-jest ESM preset, per-workspace Node/jsdom
  environments, repository-local caches, and Node ESM VM invocation. The first
  implementation was reverted after three failed checks; the permitted retry
  passed with the compatible Jest 29/ts-jest 29 pairing.
- Files: `jest.preset.cjs`, all workspace Jest configs and package scripts,
  `frontend/src/test/setup.ts`, one smoke test per workspace, root dependency
  manifests, ESLint CommonJS-config handling, and `.gitignore`.
- Tests: backend/shared ESM import smoke tests and a frontend React Testing
  Library render assertion. `npm run typecheck`, `npm run lint`, and `npm test`
  pass across all workspaces.
- New dependencies: Jest 29 and `@jest/globals` (test runner/API); ts-jest 29
  (required TypeScript ESM transformation); jsdom Jest environment (browser DOM
  tests); React Testing Library and jest-dom (required frontend component test
  stack); Jest type declarations (strict test compilation). All are development
  dependencies and need no runtime network access.
- Golden files: none.
