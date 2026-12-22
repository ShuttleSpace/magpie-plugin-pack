# Stage 5.6 — Nest Manager UI Integration (Browser Runtime)

Status: **IMPLEMENTED — pending Owner Review (2026-12-22)**
Scope: Workstream B item 14 (Nest Manager UI integration) only. Read-only status display; no engine install/update/remove/start/stop actions, no Host routes or patches, no Channel changes, no new dependencies.

## Files

| File | Change | Purpose |
|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/runtime-status.js` | New | `createBrowserRuntimeStatus` — safe read-only status DTO over the optional 5.1/5.2/5.4/5.5 managers |
| `plugins/magpie-nest/manager/src/index.js` | Updated | Re-exports `runtime-status.js` |
| `plugins/magpie-nest/manager/src/server/service.js` | Updated | `createControlCenterService({ browserRuntime })`; snapshot now carries a top-level `browser` status |
| `plugins/magpie-nest/manager/src/server/plugin.js` | Updated | Default wiring: `{ engineStore: createEngineStore({ config: DEFAULT_CONFIG }) }`; `browserRuntime` injectable for tests/future wiring |
| `plugins/magpie-nest/manager/src/ui/view-model.js` | Updated | New `describeBrowserRuntime(browserStatus, config)`; frozen `buildRuntimeView` untouched |
| `plugins/magpie-nest/manager/src/ui/nest-bridge.js` | Updated | `browser.listEngines()` maps snapshot `browser` status (fresh/unavailable) and keeps the `unknown` fallback when absent |
| `plugins/magpie-nest/manager/web/app.js` | Updated | Browser Runtime page renders live engine/health snapshot via `describeBrowserRuntime`; still read-only |
| `plugins/magpie-nest/manager/test/stage5.6-browser-ui-integration.test.mjs` | New | 5 tests (fail-closed DTO, safe DTO fields, service snapshot, bridge listEngines, view model + static UI assertions) |
| `docs/browser-runtime/STAGE5.6-IMPLEMENTATION.md`, `STAGE5.6-TEST-REPORT.md` | New | Stage 5.6 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Updated | Stage 5.6 delivery status |

## Status DTO (`runtime-status.js`)

```js
createBrowserRuntimeStatus({ engineStore, processManager, cdpManager, sessionManager, healthMonitor, now }) -> { snapshot() }
```

- Unconfigured (`{}`) → `{ available:false, reason:"browser runtime is not configured", at, engines:[], processes:[], cdpConnections:[], sessions:[], health:null }` — never an invented healthy/empty runtime.
- Configured → frozen `{ available:true, reason:null, at, engines, processes, cdpConnections, sessions, health }`:
  - engines: `{ id, name, management, enabled, status, version, previousVersion, pinnedVersion, reason }`
  - processes: `{ processId, engineId, state }` (no pid)
  - cdpConnections: `{ connectionId, state }`
  - sessions: `{ browserSessionId, status, code }`
  - health: `{ at, status, counts:{healthy,degraded,unhealthy,unknown} }` or `null`
- Never leaves this module: executable paths, profile dirs, pids, tokens, env, raw error messages. Manager method failures degrade to empty lists / health `unknown`.
- Manager shapes validated (`listEngines`/`list`/`sample`) → `INVALID_CONTRACT`; `now` must be a function.

## Wiring

- `manager/src/server/plugin.js` attaches the Stage 4 `engineStore` by default (`DEFAULT_CONFIG`), so the UI reflects real local engine inventory status (`installed`/`detected`/`missing`/`failed`) read-only. Process/CDP/session/health managers are **not** attached by default because no engine is launched in this stage; their counts stay `0` and health stays `unknown`.
- `service.snapshot()` adds top-level `browser`; `sources` unchanged. Snapshot failure in status composition falls back to the unconfigured (unavailable) DTO.
- `nest-bridge.js`: available → `fresh` with per-engine `live` objects; unavailable → `unavailable` + reason and `data: []`; snapshot without `browser` (legacy fixtures) keeps the Stage 2 `unknown` fallback.
- `web/app.js` `renderBrowser()`: uses `describeBrowserRuntime(snapshot?.browser ?? null)`; live engines show `已检测到 · <version>` / `已安装 · <version>` etc. and `未做运行时探测` for verification; adds a read-only 运行时健康 panel (health status, counts, process/CDP/session counts, snapshot time); live/unavailable notes are explicit; engine action button stays disabled (`操作尚未开放`).

## Boundaries preserved

- Read-only UI: no install/update/uninstall/verify/start/stop calls; existing `STAGE_LOCKED` bridge methods unchanged.
- No inline styles/event attributes/external URLs in `web/app.js`; no direct network calls from the page.
- Frozen `buildRuntimeView` and Stage 2 baseline tests unchanged.
- No 27-channel changes, no Host source/patch changes, no dependency/lockfile changes.

## Not done in 5.6

- No interactive installation, update, rollback, launch or stop UI (Stage 4 real distribution is still PENDING; artifact trust defaults to deny).
- No Host web service route changes beyond the local `/api/snapshot` payload extension.
- No Desktop/Web live QA for this stage; covered by Node unit/static tests only.
- No real browser engine detection/launch verification; engine store detection is exercised via mocks in tests.
