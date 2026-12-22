# Stage 5.1 — Browser Process Manager — Test Report

Date: 2026-12-22
Status: **9/9 new tests PASS; 476/476 Nest tests PASS; 27/27 Provider smoke READY; no leaked fixture processes.**

## Commands and results

```
cd plugins/magpie-nest && node --test manager/test/stage5.1-process-manager.test.mjs
ℹ tests 9
ℹ pass 9
ℹ fail 0
ℹ duration_ms 573.668792
```

```
cd plugins/magpie-nest && npm test
ℹ tests 476
ℹ pass 476
ℹ fail 0
```

```
npm run smoke:nest
27/27 channels READY (exit 0)
```

```
(pgrep -fl "nest-process-test" || echo "no leaked fixtures")
no leaked fixtures
```

## Test coverage (`manager/test/stage5.1-process-manager.test.mjs`)

Platform: darwin arm64. POSIX-only fixture tests carry `{ skip: process.platform === "win32" }`; Windows process-group handling was NOT exercised.

| # | Test | Verifies |
|---|---|---|
| 1 | child environment is allowlisted | `PATH`/`HOME`/caller allowlisted vars kept, `NEST_TEST_SECRET`/`HTTP_PROXY` dropped, reserved token cannot be overridden, invalid env key rejected |
| 2 | launch arguments | non-array/non-string/NUL/control-char args rejected; shell metacharacters stay a single argv element |
| 3 | launch is fail-closed | runtime disabled → `ENGINE_DISABLED`; engine policy disabled → `ENGINE_DISABLED`; `system-chrome` → `ENGINE_UNSUPPORTED`; trust default → `ENGINE_ARTIFACT_UNTRUSTED`; trust false → `ENGINE_ARTIFACT_UNTRUSTED`; not installed → `ENGINE_NOT_INSTALLED`; tampered binary after install → `ENGINE_VERIFICATION_FAILED` |
| 4 | synthetic engine launch | real spawned synthetic script: array args, `shell:false`, `detached:true`, minimal env, token injected, isolated `0700` profile under runtime root, ownership record `0600` present, no `token` in snapshot, two launches get distinct profiles, stop clears record and emits `exited`, shutdown drains live processes |
| 5 | exit monitoring | exit 0 → `exited`; exit 3 → `crashed` with `exitCode:3` and reason `unexpected-exit`; record removed; `crashed` event emitted |
| 6 | stop escalation and restart | synthetic process ignoring `SIGTERM` is killed after 150 ms (`SIGKILL` path); restart yields a new `processId`/`pid` in the same profile directory; unknown `stop` → `PROCESS_NOT_FOUND` |
| 7 | profile containment | explicit profile path outside runtime root, the system Chrome profile path and the profiles root itself all rejected (`OWNERSHIP_VIOLATION`); invalid profile ID rejected; valid IDs map under runtime root; `maxBrowsers:2` → third launch `PROCESS_LIMIT_REACHED`; stop is idempotent; relaunch after stop works |
| 8 | launch timeout | fake child that never emits `spawn` is killed with `SIGKILL` at 40 ms and raises `PROCESS_LAUNCH_TIMEOUT`; live count returns to 0 |
| 9 | orphan reaping | injected `processExists`/`killImpl`/`verifyOwnership`: dead PID cleared, owned alive PID signalled `SIGTERM` then cleared, foreign PID cleared with no signal, ownership-unknown PID kept, invalid JSON kept and counted |

## Not verified in Stage 5.1

- Real engine binaries (synthetic scripts only; artifact trust defaults to deny).
- Windows/macOS differences beyond the darwin test host (job objects, `taskkill`, signal semantics).
- CDP endpoints, browser contexts, capability detection, session lifecycle, health/resource monitoring, UI — later sub-stages 5.2–5.6.
