# Stage 5.5 — Browser Health & Resource Monitoring

Status: **IMPLEMENTED — pending Owner Review (2026-12-22)**
Scope: Workstream B items 12 (Health Monitoring) and 13 (Resource Monitoring) only. No UI integration (5.6), no Host routes, no engine launch.

## Files

| File | Change | Purpose |
|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/health-monitor.js` | New | `createBrowserHealthMonitor` composing process manager (5.1), CDP connection manager (5.2) and optional session manager (5.4) into read-only health reports |
| `plugins/magpie-nest/manager/src/index.js` | Updated | Re-exports the health monitor |
| `plugins/magpie-nest/manager/test/stage5.5-health-monitor.test.mjs` | New | 6 tests (aggregation, degraded/limit samples, fail-closed unknown, default Linux reader, timers/subscriptions, validation) |

Zero new dependencies. No shared contracts or frozen modules modified. No Host source touched.

## Model

```js
const monitor = createBrowserHealthMonitor({
  processManager,           // 5.1 list()
  cdpManager,               // 5.2 list()
  sessionManager,           // 5.4 list() (optional)
  readProcessResources,     // (pid) => { available, rssBytes } | { available:false, reason }
  limits: { maxRssBytes },  // optional, null default
  now, intervalMs, setIntervalImpl, clearIntervalImpl,
});
monitor.sample();           // immediate immutable report
monitor.subscribe(listener); // receives each report; returns unsubscribe
monitor.start({ intervalMs }); // sample now + periodic; timer unref'd; idempotent
monitor.stop();
monitor.latest; monitor.running;
```

Report shape (frozen):

```
{
  at, status, counts: { healthy, degraded, unhealthy, unknown },
  limits: { maxRssBytes },
  processes:      [{ processId, engineId, pid, state, health, resource: { available, rssBytes, reason, limitExceeded } }],
  cdpConnections: [{ connectionId, state, health, reconnectAttempts, lastErrorCode }],
  sessions:       [{ browserSessionId, status, health, code }],
}
```

- Process health: `running → healthy`; `starting/stopping → degraded`; `exited/crashed/failed → unhealthy`; other → `unknown`. `maxRssBytes` exceeded on a healthy process → `degraded` with `resource.limitExceeded: true`.
- CDP health: `open → healthy`; `connecting/reconnecting → degraded`; `disconnected/failed → unhealthy`; other → `unknown`; `released` connections are closed and excluded.
- Session health: `ready/busy/held → healthy`; `starting/queued/closing → degraded`; `failed → unhealthy`; other → `unknown`; `closed` sessions are excluded.
- Aggregate: `unhealthy` if any unhealthy; else `degraded` if any degraded; else `healthy` only when at least one healthy item and no unknown; else `degraded` if healthy + unknown; `unknown` when nothing is monitored (never claims healthy by default).
- Resource sampling: default `defaultReadProcessResources(pid)` reads `VmRSS` from `/proc/<pid>/status` on Linux only; on other platforms, missing pid, missing process or read failure it returns `{ available: false, reason: "unsupported-platform" | "no-pid" | "not-found" | "read-failed" }`. Invalid/throwing readers are normalized to `{ available:false, reason:"invalid-sample" | "read-failed" }`; unavailable resource data never marks a process unhealthy, and never invents numbers.
- Reports contain no profile directories, tokens, cookies or env; only state, health and bounded codes.
- Listener exceptions are isolated and never stop sampling. `sample()` failures inside the interval callback keep the previous `latest` report.

## Constraints preserved

- Read-only: the monitor never launches/stops processes, opens/closes connections or mutates sessions.
- Fail-closed: empty inventory → `unknown`; unknown states → `unknown`/`degraded`, never `healthy`.
- Windows/macOS resource numbers are reported unavailable rather than fabricated.

## Not done in 5.5

Nest Manager UI integration (5.6), Host routes, Desktop/Web E2E, real process resource sampling on macOS/Windows, real engine launch/CDP.
