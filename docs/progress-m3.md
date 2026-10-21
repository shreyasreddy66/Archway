# Milestone 3 Progress

NEXT: 2.1 Parse ConnectsTo references

## Run summary

(Written at the end of the run.)

## Task log

### Task 1.1 — Load the rules file in the backend

- Summary: `GET /api/rules` serves the active rules file (decision D1). It
  reads `~/.aws-diagrammer/tag-rules.yaml`, or the bundled
  `config/tag-rules.example.yaml` (flagged `source: "example"`) when the user
  file is missing. The file is re-read on every request, so edits apply on
  page reload. Invalid YAML reports only the line; schema failures report the
  first failing path and Zod's message, never the file's values. Other read
  errors become a sanitized 500. Added a shared `rulesResponseSchema`.
- Files: `backend/src/rules/rulesFile.ts` (+ test),
  `backend/src/rules/noHardcodedPrefix.test.ts`,
  `backend/src/server/routes/rules.ts` (+ test),
  `backend/src/server/app.ts`, `backend/src/server/start.ts`,
  `shared/src/schema/rulesConfig.ts`, `shared/src/index.ts`,
  `config/tag-rules.example.yaml`.
- Tests: the user file wins; fallback to the example; invalid YAML and schema
  errors are sanitized; root-level failures; non-ENOENT errors propagate; the
  route needs the session and the right Origin; a sanitized 500; and a grep
  that fails if "EGIS" appears in any non-test source file. 704 tests pass.
- New dependencies: none.
- Golden files: none.
- Note for Milestone 6: the release bundle must include `config/`.

### Task 1.2 — Rules in the frontend

- Summary: The API client gained `getRules()`, validated with
  `rulesResponseSchema`. The `useRules` hook loads the rules once per session
  and exposes `tagKeys` (from `deriveTagKeys`), the delimiter, the source, and
  the load state; `readyRules` gives the usable rules or nothing.
  `RulesNotice` shows:
  - a closable info notice when the example file is in use;
  - a warning that sub-system views are unavailable when the file is invalid
    (naming the file and reason) or cannot be fetched.

  Both notices are announced politely. The app renders the notice above the
  account form.
- Files: `frontend/src/api/client.ts` (+ test),
  `frontend/src/features/rules/useRules.ts` (+ test),
  `frontend/src/features/rules/RulesNotice.tsx` (+ test),
  `frontend/src/test/rulesFixture.ts`, `frontend/src/App.tsx`,
  `frontend/src/App.test.tsx`.
- Tests: tag keys come from a non-default prefix ("Fixture"); example,
  invalid, and error states; fixed error messages; the polite live region;
  hidden when loading or using the user's own file; the client rejects
  malformed rules. 714 tests pass.
- Built-app check: deferred to Task 2.4, the first task with visible canvas
  output, to cover both tasks in one build.
- New dependencies: none.
- Golden files: none.
