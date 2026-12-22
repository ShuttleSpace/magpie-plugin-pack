# Stage 5.4 — Browser Session Lifecycle

Status: **IMPLEMENTED — pending Owner Review (2026-12-22)**
Scope: Workstream B item 11 (Session Lifecycle) only. No health/resource monitoring (5.5), no UI integration (5.6), no Host routes changed.

## Files

| File | Change | Purpose |
|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/session-manager.js` | New | `createBrowserSessionManager` composing Stage 5.1 process manager, Stage 5.2 CDP connection manager and endpoint resolver |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Updated | Added `SESSION_INVALID_STATE`, `SESSION_START_FAILED`, `SESSION_OPERATION_FAILED` |
| `plugins/magpie-nest/manager/src/index.js` | Updated | Re-exports the session manager |
| `plugins/magpie-nest/manager/test/stage5.4-browser-session-lifecycle.test.mjs` | New | 8 tests: lifecycle/isolation, operations, close/terminate, close-during-starting, failure/resource loss, concurrent cancellation isolation, dependency validation, real loopback CDP end-to-end |

Zero new runtime dependencies. No engine artifact downloaded or launched. No Host source modified.

## Model

```js
const manager = createBrowserSessionManager({
  processManager,        // Stage 5.1: launch/stop/subscribe
  cdpManager,            // Stage 5.2: connect/send/release/subscribe
  resolveCdpEndpoint,    // ({engineId, engineVersion, processId, profileId, profileDirectory}) => ws://127.0.0.1:...
});
const session = manager.createSession({ engineId: "chrome-for-testing" }); // queued
await session.start();             // launch process → resolve endpoint → connect CDP → ready
await session.navigate({ url });   // http(s) only
await session.evaluate({ expression });
await session.screenshot({ format: "png" });
await session.close();             // graceful (Browser.close best effort + release + stop)
await session.terminate();         // immediate (no Browser.close)
manager.get(id) / manager.list() / manager.subscribe(listener) / await manager.shutdown();
```

- Every session gets a fresh `prof_` profile id by default (explicit `profileId` opts into sharing) and its own process + CDP connection. Cross-session state is never shared.
- Session handle satisfies `assertBrowserSession` (all six `SESSION_METHODS`); snapshots satisfy `normalizeSessionStatus` and add only a safe `code` field. Snapshots/events never carry tokens, process/connection ids, profile directories or screenshot data.
- Lifecycle transitions go through `transitionSessionLifecycle` (`queued → starting → ready → busy/held → closing → closed/failed`). A queued session closed before start is cancelled and exposed as `closed`.
- Events emitted through `createRuntimeEvent`: `session.queued`, `session.started`, `session.ready`, `session.closed`, `session.failed` (detail limited to allowed session keys + `code`).
- Operations are serialized per session (`ready → busy → ready`); a concurrent operation on the same session rejects `SESSION_INVALID_STATE`. Different sessions operate concurrently and independently.
- `navigate` allows absolute `http:`/`https:` URLs only; rejects `javascript:`, relative/missing URLs and reports CDP `errorText` as `SESSION_OPERATION_FAILED`. `evaluate` rejects empty/oversized expressions and CDP `exceptionDetails`. `screenshot` allows only `png`/`jpeg`.
- Failure paths:
  - start failure (launch/endpoint/connect) → `failed` + `session.failed`, partial process stopped, partial CDP connection released, watchers removed;
  - process `exited`/`crashed`/`failed` or CDP terminal `failed` while active → `failed` with `PROCESS_EXITED`/`PROCESS_CRASHED`/`PROCESS_FAILED` or CDP code, CDP connection released/process stopped, watchers removed;
  - `close()` during `starting` waits for start to settle, then closes and cleans up;
  - `close`/`terminate` are idempotent; closing an already-closed session returns its snapshot. A failed stop during close moves the session to `failed` and rejects.
- `close` is graceful (`Browser.close` sent best-effort before release/stop); `terminate` skips the CDP close and stops immediately. Both release the CDP connection and stop the process.

## Constraints preserved

- No session shares an `AbortController`, stream state, process or CDP connection: cancelling/closing session A rejects only A's pending operation (via CDP release); session B's in-flight operation keeps running and resolves.
- Fail-closed: operations on non-`ready` sessions reject; resource loss fails the session rather than silently recreating it; no automatic replay of CDP commands.
- No capability claim or Playwright compatibility added in this stage.

## Not done in 5.4

Health/resource monitoring (5.5), Nest Manager UI integration (5.6), real engine launch/CDP (NOT RUN; loopback CDP server + fake process manager only), Host routes/Desktop/Web E2E.
