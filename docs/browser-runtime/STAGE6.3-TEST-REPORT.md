# Stage 6.3 — Test Report (Universal Web API Adapter)

Date: 2026-12-22
Scope: `STAGE6.3-IMPLEMENTATION.md`

## Commands and results

| Command | Result |
|---|---|
| `cd plugins/magpie-nest/manager && node --test test/stage6.3-universal-web-api-adapter.test.mjs` | **4/4 PASS** |
| `cd plugins/magpie-nest && npm test` | **523/523 PASS** (519 prior + 4 new) |
| `npm run smoke:nest` (repo root) | **27/27 READY** |

## New tests (4)

| # | Test | Covers |
|---|---|---|
| 1 | Universal Web API adapter is a separate process and streams typed events | spawn isolation (`shell:false`, explicit env, no `process.env`), `listModels`, typed `text.delta` / `usage` events via Stage 6.1 normalization |
| 2 | cancellation is scoped and defaults fail closed | AbortSignal sends cancel only for its request id, yields `cancelled`; default capability map all `unknown` |
| 3 | rejects unsafe specs and wrong-engine requests | shell/newline command, secret env key, wrong `engineId` refused with `INVALID_CONTRACT` |
| 4 | fails closed on protocol errors and timeouts | invalid NDJSON frame triggers `FALLBACK_ADAPTER_PROTOCOL_ERROR` and kills the child; per-frame timeout triggers `FALLBACK_ADAPTER_TIMEOUT` |

## Regression

- 519 prior Nest tests pass unchanged; Stage 3.1/3.3 chat modules untouched.
- 27 channel smoke unchanged.
- No new dependencies; package lockfiles untouched.

## Not executed / NOT VERIFIED

- Real Universal Web API engine process (no engine present and none authorized); protocol compliance tested only with process doubles.
- Windows/Linux spawn behavior (only macOS exercised).
- Health/circuit breaker/failover, streaming normalization/tool-call safety, three-path consistency.
- Stage 3.4.5 is DROPPED (owner decision 2026-12-22: plugin-only rule forbids modifying Magpie source; Host patch integration will not be executed).

## Risks

- Same as Stage 6.2: the external engine must implement the documented JSON-line protocol; non-conforming engines fail closed.
- The Universal Web API engine is not provided; callers must supply a command and explicit environment.
