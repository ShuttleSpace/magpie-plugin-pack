# Stage 5.4 — Browser Session Lifecycle — Test Report

Date: 2026-12-22
Status: **8/8 new tests PASS; 495/495 Nest tests PASS; 27/27 Provider smoke READY.**

## Commands and results

```
cd plugins/magpie-nest && node --test manager/test/stage5.4-browser-session-lifecycle.test.mjs
ℹ tests 8
ℹ pass 8
ℹ fail 0
ℹ duration_ms 99.20375
```

```
cd plugins/magpie-nest && npm test
ℹ tests 495
ℹ pass 495
ℹ fail 0
ℹ duration_ms 1542.726959
```

```
npm run smoke:nest
27 channels READY (exit 0)
```

## Test coverage (`manager/test/stage5.4-browser-session-lifecycle.test.mjs`)

| # | Test | Verifies |
|---|---|---|
| 1 | session lifecycle + isolation | `createSession` queued snapshot passes `normalizeSessionStatus`; two sessions get distinct `bsess_` ids, distinct fresh `prof_` profiles, two processes and two CDP connections; `start()` idempotent; event order queued → started → ready; events/snapshots carry no token/processId/connectionId; `shutdown()` closes all and removes all listeners |
| 2 | operations + serialization | ready-gating (`SESSION_INVALID_STATE` before start / after close); URL validation (`javascript:`, relative, missing → `INVALID_REQUEST`); navigate → `Page.enable` + `Page.navigate`; evaluate/screenshot mapping; screenshot data absent from snapshots; CDP `exceptionDetails`, `errorText` → `SESSION_OPERATION_FAILED` with session back to `ready`; concurrent op while busy rejects `SESSION_INVALID_STATE`; session returns to `ready` after completion |
| 3 | close / terminate cleanup | queued session close → `closed` without launch (subsequent `start()` rejects `SESSION_INVALID_STATE`); graceful close sends `Browser.close`, releases CDP, stops process, removes listeners, idempotent second `close()` does not double-stop and ignores later process events; operations after close reject; `terminate()` skips `Browser.close`, closes with code `SESSION_TERMINATED` |
| 4 | close during starting | `start()` blocked in launch; `status=starting`; `close()` waits; both settle `closed`; process stopped, connection released, all listeners removed |
| 5 | failure + resource loss | endpoint resolution failure and handshake connect failure → `failed` with preserved code/`SESSION_START_FAILED`, process stopped, listeners removed, close moves failed → closed; process `crashed` event → `failed` code `PROCESS_CRASHED`, CDP released, `session.failed` emitted; CDP terminal `failed` event → `failed` with CDP code, process stopped |
| 6 | concurrent cancellation isolation | two sessions share nothing: A and B both have in-flight evaluates (both `busy`); `terminate()` on A rejects only A's pending op with `CDP_DISCONNECTED`, releases only A's connection, leaves B `busy`; B's op then resolves and B returns to `ready`; only A's process stopped |
| 7 | dependency/input validation | missing `processManager`/`cdpManager`/`resolveCdpEndpoint` → `INVALID_CONTRACT`; invalid/missing engineId → `INVALID_REQUEST`; bad `profileId` → `INVALID_SESSION_ID`; non-function listener → `INVALID_REQUEST` |
| 8 | real loopback CDP end-to-end | fake process manager + real Stage 5.2 `createCdpConnectionManager` + synthetic loopback CDP server: `start()` ready, `openCount()===1`; navigate/evaluate/screenshot round-trip; graceful `close()` sends `Browser.close`, releases connection (`openCount()===0`) and stops process |

## Not verified in Stage 5.4

- Real browser-engine launch, endpoint discovery and CDP session against Lightpanda / Obscura / Chrome for Testing / system Chrome — NOT RUN (fake process manager + synthetic loopback CDP server only).
- Page load/network event waiting (`Page.loadEventFired`), held-state API, per-operation progress events — not implemented.
- Health/resource monitoring (Stage 5.5), Nest Manager UI integration (Stage 5.6) — NOT RUN.
- Desktop/Web E2E, Windows/Linux hosts — NOT RUN.
