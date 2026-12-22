# Stage 6.2 — Test Report (OmniChat Adapter)

Date: 2026-12-22
Scope: `STAGE6.2-IMPLEMENTATION.md`

## Commands and results

| Command | Result |
|---|---|
| `cd plugins/magpie-nest/manager && node --test test/stage6.2-omnichat-adapter.test.mjs` | **6/6 PASS** |
| `cd plugins/magpie-nest && npm test` | **519/519 PASS** (513 prior + 6 new) |
| `npm run smoke:nest` (repo root) | **27/27 READY** |

## New tests (6)

| # | Test | Covers |
|---|---|---|
| 1 | OmniChat adapter speaks the JSON-line protocol over a spawned process | spawn command/args/`shell:false`/explicit env only, `listModels`, streaming chat events typed, frozen models, close → SIGTERM |
| 2 | abort cancels only the targeted stream and yields cancelled | AbortSignal during stream emits cancel frame for that request id, yields `cancelled`, no cross-talk |
| 3 | adapter validation rejects secrets, shells and bad capabilities | secret env keys, newline command, empty command, NUL args, arg count, bad capability claim, unknown capability, unknown engine, default all-unknown, in-process refusal |
| 4 | protocol violations fail closed and cannot wedge pending requests | invalid JSON, unknown/raw SSE event frame, child exit → reject with `FALLBACK_ADAPTER_PROTOCOL_ERROR` / `FALLBACK_ADAPTER_EXITED` and child killed |
| 5 | engine error frames map to safe ContractError and timeout cancels the request | error frame code/retryable mapping, timeout → `FALLBACK_ADAPTER_TIMEOUT` + outgoing cancel frame |
| 6 | process client works over a real Node child and rejects wrong-engine requests | real `node:child_process.spawn` with `process.execPath -e`, NDJSON round-trip, close shuts child down, wrong engineId refused |

## Regression

- 513 prior Nest tests pass unchanged; Stage 3.1/3.3 chat modules untouched.
- 27 channel smoke unchanged.
- No new dependencies; package lockfiles untouched.

## Not executed / NOT VERIFIED

- Real OmniChat engine process (no engine binary present and none authorized); protocol compliance tested only with process doubles and a Node fixture.
- Windows/Linux spawn behavior (only macOS exercised).
- Universal Web API adapter, health/circuit breaker/failover, streaming normalization, tool-call safety, three-path consistency.
- Stage 3.4.5 remains BLOCKED on owner-authorized Host Fork.

## Risks

- The OmniChat engine must implement the documented JSON-line protocol; a non-conforming or silent engine fails closed (protocol error/timeout) but the operator must supply a compatible command (absolute path recommended since PATH is not inherited).
- No restart/backoff loop in this stage; a crashed child stays down until `start()` is called again or 6.4 adds supervision.
