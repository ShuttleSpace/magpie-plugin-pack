# Stage 6.5 — Test Report

Date: 2026-12-22
Scope: `STAGE6.5-IMPLEMENTATION.md`

## Commands and results

| Command | Result |
|---|---|
| `cd plugins/magpie-nest/manager && node --test test/stage6.5-chat-fallback-integration.test.mjs` | **9/9 PASS** |
| `cd plugins/magpie-nest && npm test` | **539/539 PASS** (530 prior + 9 new) |
| `npm run smoke:nest` (repo root) | **27/27 READY** |

## New tests (9)

| # | Test | Covers |
|---|---|---|
| 1 | chat fallback reports an honest unconfigured status and safe DTO | unconfigured vs configured status, no invented availability |
| 2 | service auto path falls back only after a proven pre-acceptance primary failure | 503 primary → Stage 3.3 single replay → fallback; provider tag; user+assistant stored; snapshot fallback |
| 3 | primary-only and indeterminate primary failures never switch to fallback | `primary` stays primary; thrown transport error (indeterminate) does not switch |
| 4 | explicit fallback path bypasses the primary gateway and pinned sessions refuse it | explicit fallback, pinned rejection `INVALID_REQUEST` |
| 5 | unavailable fallback leaves the primary error untouched and invalid executionPath is rejected | fail-closed when unavailable; validation |
| 6 | failover manager reports the active engine before streaming | `onEngine` callback |
| 7 | HTTP accepts executionPath and rejects unknown values | `/api/chat` validation (200/400) |
| 8 | view model describes execution paths and fallback status honestly | unknown/unconfigured/available/unavailable labels and tones |
| 9 | Chat page renders execution path and fallback status from the snapshot | static assertions on `web/app.js` wiring |

## Regression

- 530 prior Nest tests pass unchanged; 27 channel smoke unchanged.
- No new dependencies; lockfiles untouched; Stage 3.3 stream semantics, Stage 5 runtime and 27 channels untouched.

## Not executed / NOT VERIFIED

- Real browser engines / real web AI sites / real DOM selectors / real accounts.
- Real Desktop/Web UI rendering of the new execution strip (static assertions only; no screenshot E2E run).
- Stage 6.6 three-path consistency and Stage 7 release gates.

## Risks

- UI shows fallback availability from the snapshot only; the service still requires a configured failover instance to actually use fallback.
- `executionPath: "fallback"` bypasses the primary gateway deliberately; callers with pinned sessions must use `auto` or `primary`.
