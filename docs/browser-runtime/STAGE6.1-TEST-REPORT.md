# Stage 6.1 — Test Report (Fallback Contract, Capability & Model Mapping)

Date: 2026-12-22
Scope: `STAGE6.1-IMPLEMENTATION.md`

## Commands and results

| Command | Result |
|---|---|
| `cd plugins/magpie-nest/manager && node --test test/stage6.1-fallback-contracts.test.mjs` | **7/7 PASS** |
| `cd plugins/magpie-nest && npm test` | **513/513 PASS** (506 prior + 7 new) |
| `npm run smoke:nest` (repo root) | **27/27 READY** |

## New tests (7)

| # | Test | Covers |
|---|---|---|
| 1 | fallback engine ids and capability vocabulary are frozen and bounded | frozen ids/vocabulary/adapter methods, `process` isolation constant |
| 2 | provider capability mapping covers the 27 Nest providers and fails closed | 27 unique ids, frozen profiles, evidence present on claims, chat/streaming supported, vision unknown, exact 7 translated tool providers, `reasoning` spot checks, unknown provider all-unknown, bad capability throws |
| 3 | fallback capability entries require evidence for claims and reject unknown evidence | evidence requirement, unknown-with-evidence rejection, evidenceKind/size validation, partial normalization |
| 4 | fallback request reuses the chat contract and never enables tools | engineId validation, frozen result, secrets refused, `tools` refused with `TOOLS_DISABLED`, empty messages refused |
| 5 | fallback stream events are the typed Stage 3.1 events only | text/reasoning/done pass, unknown event type refused, extra fields dropped |
| 6 | model registry maps models to provider capabilities with model overrides and no guessing | model override wins incl. explicit unknown, provider inheritance, unknown model/provider fail closed, contextWindow/maxOutputTokens, dedupe + validation errors, supports/status helpers |
| 7 | fallback adapter contract requires process isolation and typed capabilities | `assertFallbackAdapter` accepts valid process adapter; rejects in-process/isolation missing, unknown engine, missing method, bad capability shape/claim without evidence |

## Regression

- Existing 506 Nest tests unchanged and passing; Stage 3.1/3.3 chat modules untouched (`chat-contract.js` only imported).
- 27 channel smoke unchanged.

## Not executed / NOT VERIFIED

- No runtime probing of provider/model capabilities; statuses are source-audit only (no live vendor or adapter process).
- No OmniChat / Universal Web API adapter implementation or process-isolation launch.
- No health/circuit-breaker/failover behavior (Stage 6.2+).
- No Desktop/Web UI exposure of fallback capabilities.
- Stage 3.4.5 remains BLOCKED on the owner-authorized Host Fork.

## Risks

- Provider capability map encodes source-audit observations; if a provider's source changes, the map must be updated. Unknown/missing entries fail closed, so a stale map under-claims rather than over-claims.
- Model registry starts empty by design; capability resolution for real models relies on provider mapping until roster/model entries are supplied.
