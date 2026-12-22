# Stage 5.6 — Test Report (Nest Manager UI Integration)

Date: 2026-12-22
Scope: `STAGE5.6-IMPLEMENTATION.md`

## Commands and results

| Command | Result |
|---|---|
| `cd plugins/magpie-nest/manager && node --test test/stage5.6-browser-ui-integration.test.mjs` | **5/5 PASS** |
| `cd plugins/magpie-nest && npm test` | **506/506 PASS** (501 prior + 5 new) |
| `npm run smoke:nest` (repo root) | **27/27 READY** |

## New tests (5)

| # | Test | Covers |
|---|---|---|
| 1 | runtime status is honestly unavailable when unconfigured and validates managers | `available:false` DTO, frozen, empty lists, `health:null`, `INVALID_CONTRACT` on bad manager shapes/`now` |
| 2 | runtime status snapshot exposes only safe bounded fields | safe engine/process/CDP/session/health fields, frozen, no paths/pids, throwing managers degrade to empty/`unknown` |
| 3 | service snapshot includes browser status with empty default and injected runtime | default `browser.available === false`; injected runtime available with engine + health; works while upstream fetch fails |
| 4 | bridge browser.listEngines reflects fresh and unavailable snapshot status | `fresh` with `live` engine data and no `executablePath`; `unavailable` reason + empty data + warning |
| 5 | browser view model reports live engines and the page stays read-only | `describeBrowserRuntime` live/unavailable outputs; static `web/app.js` assertions: uses snapshot browser, health panel text, disabled action text, no inline styles/handlers/URLs/external paths |

## Regression

- Existing `stage2-ui-view-model.test.mjs` assertion that `buildRuntimeView` reports all engines `Unknown`/`Unverified` and `note` matching `/not available in Stage 2/`: still passes (function unchanged).
- Existing `stage2-nest-bridge.test.mjs`: snapshot fixture without `browser` keeps `unknown` freshness; `browser.start()` still rejects `STAGE_LOCKED`.
- Existing `stage2-upstream-service.test.mjs`: snapshot `sources` assertions unchanged; new top-level `browser` key is additive.

## Not executed / NOT VERIFIED

- No Desktop/Web live QA for Stage 5.6; no screenshot evidence.
- No real browser engine detection/launch exercise; engine store behavior covered by mock managers only.
- No interactive install/update/start/stop UI (intentionally out of scope).
- Real provider/Host E2E (Stage 3.4.5) remains BLOCKED on the authorized Fork.

## Risks

- `plugin.js` now constructs the Stage 4 engine store with `DEFAULT_CONFIG` during plugin start; engine store is read-only by default, but its local detection behavior is new to the plugin lifecycle and has only been exercised via the existing tests in Node.
- The health panel shows counts from attached managers; with the default wiring only the engine store is attached, so health is `unknown` and process/CDP/session counts are `0`. This is honest, not a runtime claim.
