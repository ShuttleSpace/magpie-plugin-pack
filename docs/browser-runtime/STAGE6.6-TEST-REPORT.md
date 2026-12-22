# Stage 6.6 — Test Report

Date: 2026-12-22
Scope: `STAGE6.6-IMPLEMENTATION.md`

## Commands and results

| Command | Result |
|---|---|
| `cd plugins/magpie-nest/manager && node --test test/stage6.6-three-path-consistency.test.mjs` | **5/5 PASS** |
| `cd plugins/magpie-nest/manager && node --test test/stage6.6-three-path-consistency.test.mjs test/stage6.4-failover.test.mjs` | **15/15 PASS** |
| `cd plugins/magpie-nest && npm test` | **544/544 PASS** |
| `npm run smoke:nest` (repo root) | **27/27 READY** |

## New tests (5)

| # | Test | Covers |
|---|---|---|
| 1 | all three execution paths emit the same normalized stream contract | primary SSE vs browser vs universal: event order, text, reasoning, finishReason, status |
| 2 | all three paths refuse tools and secret-bearing fields at the boundary | `TOOLS_DISABLED`, `INVALID_CONTRACT` |
| 3 | cancellation ends every path as a cancelled stream without storing an assistant turn | primary mid-stream abort + browser/universal cancelled event |
| 4 | pre-acceptance browser failures switch once; indeterminate read failures never switch | register bug: `FALLBACK_ADAPTER_UNAVAILABLE` + `indeterminate: true` must not fail over |
| 5 | failover abort before start reports cancellation and does not open circuits | `REQUEST_CANCELLED`, circuit untouched |

## Regression

- Stage 6.4 failover tests still pass (10/10) after the guard change.
- 539 prior Nest tests pass unchanged; smoke unchanged; no dependencies/lockfiles changed; no 27-channel files touched; no Host patches touched.

## Not executed / NOT VERIFIED

- Real browser engines/web AI sites, real primary providers, Desktop/Web E2E, Stage 7.
