# Milestone 4 Progress

NEXT: 0.1 Fixture account generator in the repo

## Run summary

(Written at the end of the run.)

## Task log

### Setup — plan alignment

- `docs/plan-m4.md` already existed (written and reviewed before this run).
  It was aligned with the run brief rather than rewritten:
  - Task 2.1 now flags unresolved ConnectsTo references as `review` notes,
    not violations.
  - New Task 5.0 adds a dedicated fixture scan with orphaned, untagged,
    exempt, tags-unknown, context, compliant, and non-compliant resources,
    with exact-set goldens.
  - Task 5.1 re-evaluates both scans under the second (Acme) rules file.
- "Hot reload without rescan" is met by E2 (as confirmed): a Reload action
  plus re-reading on page load, with no file watcher.
