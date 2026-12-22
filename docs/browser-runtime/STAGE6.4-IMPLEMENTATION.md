# Stage 6.4 — Fallback Health, Circuit Breaker & Failover

Status: **IMPLEMENTED — pending Owner Review (2026-12-22)**
Scope: Workstream C items 5–7 (Health Manager, Circuit Breaker, Failover Manager) only. Pure in-process composition over Stage 6.1 contracts and Stage 6.2/6.3 adapters. No engine binary/script shipped, no dependencies, no 27-channel/Host/UI changes.

## Files

| File | Change | Purpose |
|---|---|---|
| `plugins/magpie-nest/manager/src/fallback/circuit-breaker.js` | New | `createCircuitBreaker()` — closed/open/half-open with lazy cooldown |
| `plugins/magpie-nest/manager/src/fallback/health-manager.js` | New | `createFallbackHealthManager()` — explicit probe results, timeout, unknown default |
| `plugins/magpie-nest/manager/src/fallback/failover-manager.js` | New | `createFailoverManager()` — capability/health/circuit selection + safe failover |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Updated | Adds `FALLBACK_NO_ENGINE_AVAILABLE` |
| `plugins/magpie-nest/manager/src/index.js` | Updated | Re-exports the three Stage 6.4 modules |
| `plugins/magpie-nest/manager/test/stage6.4-failover.test.mjs` | New | 10 tests |
| `docs/browser-runtime/STAGE6.4-IMPLEMENTATION.md`, `STAGE6.4-TEST-REPORT.md` | New | Stage 6.4 documents |

## Circuit Breaker

- `createCircuitBreaker({ engineId, failureThreshold = 3, successThreshold = 1, cooldownMs = 30000, halfOpenMaxCalls = 1, now })`.
- `closed` opens after `failureThreshold` consecutive failures; after `cooldownMs` it becomes `half-open`; half-open admits at most `halfOpenMaxCalls` probes, closes after `successThreshold` successes, and reopens on a probe failure.
- `allow()` reserves a half-open probe slot; `release()` frees it without counting success or failure (used on cancellation/consumer abort).
- Lazy transitions (no timers); injectable clock for deterministic tests.

## Health Manager

- `createFallbackHealthManager({ now, timeoutMs = 5000, engines })` where each engine entry is a probe function or `{ probe }` / `{ adapter }` (default probe = `adapter.listModels()`).
- Every engine starts `unknown`; `check(engineId)` records `healthy` or `unhealthy` with `lastCheckedAt`, `lastSuccessAt`, `consecutiveFailures`, `lastErrorCode`; probe timeout maps to `FALLBACK_ADAPTER_TIMEOUT`.
- `get()`/`list()` are snapshots; `checkAll()` probes registered engines sequentially. Unregistered engines report `unknown` and cannot be checked (`INVALID_REQUEST`).
- No fabricated healthy default and no auto-recovery implied by a missing probe.

## Failover Manager

- `createFailoverManager({ adapters, healthManager, circuits, engineOrder, requiredCapabilities = ["chat", "streaming"], failureThreshold, successThreshold, cooldownMs, halfOpenMaxCalls, now })`.
- Eligibility is fail-closed: adapter configured, every required capability is `supported` or `translated`, health status is `healthy`, circuit is not `open`. `selectEngine()` throws `FALLBACK_NO_ENGINE_AVAILABLE` when none qualifies.
- `chat(request, { requiredCapabilities, engineOrder, signal })`:
  - aborted signal before start → `REQUEST_CANCELLED`, circuits untouched;
  - automatic failover only when **no event was yielded** and the error is proven pre-acceptance (`FALLBACK_ADAPTER_UNAVAILABLE`, or `retryable === true && indeterminate === false`); failures after the first event, timeouts, retryable-but-indeterminate errors and non-retryable errors propagate without switching engines;
  - success closes/resets the circuit; failures open/degrade it; cancellation releases any half-open probe;
  - the last pre-acceptance error is rethrown if every candidate fails; events stream through unchanged (normalization is Stage 6.5).
- `snapshot()` reports per-engine health, circuit state, capability profile, eligibility and reasons.

## Not done in 6.4

- Streaming normalization and tool-call safety (6.5), three-path consistency tests (6.6).
- No wiring into `/api/chat`, ChatGateway, or Provider Routing (not requested in this sub-stage), no UI exposure.
- No real OmniChat/Universal Web API process exists; health probes and adapters are tested with in-process doubles only.
