# Stage 5.5 — Health & Resource Monitoring — Test Report

Date: 2026-12-22
Status: **6/6 new tests PASS; 501/501 Nest tests PASS; 27/27 Provider smoke READY.**

## Commands and results

```
cd plugins/magpie-nest && node --test manager/test/stage5.5-health-monitor.test.mjs
ℹ tests 6
ℹ pass 6
ℹ fail 0
ℹ duration_ms 64.294292
```

```
cd plugins/magpie-nest && npm test
ℹ tests 501
ℹ pass 501
ℹ fail 0
```

```
npm run smoke:nest
27 channels READY (exit 0)
```

## Test coverage (`manager/test/stage5.5-health-monitor.test.mjs`)

| # | Test | Verifies |
|---|---|---|
| 1 | healthy aggregation | deterministic `at` from injected `now`; process/connection/session healthy counts; released connection and closed session excluded; frozen report/arrays; resource sample normalized (`limitExceeded:false`) |
| 2 | degraded + resource honesty | `starting`/`reconnecting`/`starting` session → `degraded`; `maxRssBytes` exceeded → process `degraded` with `limitExceeded:true`; unavailable sample keeps process health; throwing reader → `read-failed`; invalid rss → `invalid-sample`; `lastErrorCode` surfaced |
| 3 | fail-closed unhealthy/unknown | crashed process + failed CDP + failed session → `unhealthy` with counts; empty inventory → overall `unknown` (not healthy); healthy + unknown state → `degraded` |
| 4 | default Linux reader | parses `VmRSS` kB → bytes from `/proc/<pid>/status`; non-Linux → `unsupported-platform`; null pid → `no-pid`; ENOENT → `not-found`; missing VmRSS → `not-found`; EACCES → `read-failed` |
| 5 | timers/subscription | `start()` samples immediately and registers injected interval (default/override ms), idempotent while running; timer callback samples and notifies listeners; throwing listener isolated; `stop()` clears timer and is idempotent; unsubscribe removes listener |
| 6 | validation | missing/invalid dependencies → `INVALID_CONTRACT`; bad `limits.maxRssBytes`, out-of-range `intervalMs`, non-function listener → `INVALID_REQUEST`; defaults exposed |

## Not verified in Stage 5.5

- Real engine processes, real resource numbers on macOS/Windows (reported `unsupported-platform`), Windows/Linux hosts.
- Nest Manager UI integration (Stage 5.6), Host routes, Desktop/Web E2E — NOT RUN.
- Long-running stability / resource trend history — only latest report is kept (by design).
