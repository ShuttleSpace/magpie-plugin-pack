# Stage 6.4 — Test Report (Fallback Health, Circuit Breaker & Failover)

Date: 2026-12-22
Scope: `STAGE6.4-IMPLEMENTATION.md`

## Commands and results

| Command | Result |
|---|---|
| `cd plugins/magpie-nest/manager && node --test test/stage6.4-failover.test.mjs` | **10/10 PASS** |
| `cd plugins/magpie-nest && npm test` | **533/533 PASS** (523 prior + 10 new) |
| `npm run smoke:nest` (repo root) | **27/27 READY** |

## New tests (10)

| # | Test | Covers |
|---|---|---|
| 1 | circuit breaker opens, cools down to half-open, closes on probe success, reopens on probe failure | threshold, lazy cooldown, half-open probe limit, success/failure transitions |
| 2 | circuit breaker release frees a half-open probe slot | cancelled probe releases without counting |
| 3 | health manager starts unknown, marks healthy/unhealthy, times out | unknown default, probe success/failure, timeout code, counter reset, unregistered refusal |
| 4 | failover selects only capable, healthy, non-open engines | fail-closed selection, translated capability, health gating, capability reasons |
| 5 | failover retries the next engine only on proven pre-acceptance failure | retryable && indeterminate === false → next engine; circuit counters |
| 6 | failover never retries after output, on timeout, or on indeterminate errors | no duplicate generation; breaker opens; error propagated |
| 7 | failover does not retry a pre-output non-retryable error | timeout before output not treated as safe retry |
| 8 | open circuit skips engine; half-open probe success closes it | circuit gate, cooldown recovery, engine order restored |
| 9 | abort before start throws cancellation and does not touch circuits | fail-closed cancellation |
| 10 | manager validates adapters, capabilities and engine order | contract validation (`INVALID_CONTRACT`) |

## Regression

- 523 prior Nest tests pass unchanged; `npm test` 533/533; `npm run smoke:nest` 27/27.
- No new dependencies; lockfiles untouched; Stage 3.x chat, Stage 5 browser runtime, 27 channels, frozen Host patches untouched.

## Not executed / NOT VERIFIED

- Real OmniChat/Universal Web API processes; health/failover verified with in-process doubles only.
- Replacement of primary Nest provider path (three-path consistency is Stage 6.6); streaming normalization/tool-call safety is Stage 6.5.
- Windows/Linux behavior; Desktop/Web UI exposure.

## Risks

- Selection is intentionally strict: an engine with `unknown` health or an `open` circuit is never used; operators must run health checks before expecting fallback availability.
- Failover assumes adapters honor the Stage 6.1 `retryable`/`indeterminate` semantics; an adapter that mislabels a post-acceptance failure as retryable could cause duplicate generation.
