# Stage 5.1 — Browser Process Manager

Status: **IMPLEMENTED — pending Owner Review (2026-12-22)**
Scope: Workstream B items 8 (Browser Process Manager) only. No CDP, no capability detection, no session lifecycle, no UI changes.

## Files

| File | Change | Purpose |
|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/process-manager.js` | New (639 lines) | `createBrowserProcessManager`, `sanitizeChildEnv`, `normalizeLaunchArgs`, `OWNER_TOKEN_ENV`, `MANAGED_ENGINES` |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Updated | Adds `ENGINE_ARTIFACT_UNTRUSTED`, `PROCESS_NOT_FOUND`, `PROCESS_LAUNCH_FAILED`, `PROCESS_LAUNCH_TIMEOUT`, `PROCESS_LIMIT_REACHED`, `PROCESS_STOP_FAILED` |
| `plugins/magpie-nest/manager/src/index.js` | Updated | Re-exports the process-manager module |
| `plugins/magpie-nest/manager/test/stage5.1-process-manager.test.mjs` | New | 9 tests |

Zero new runtime dependencies. No Host source modified. No engine artifact downloaded or bundled.

## Launch pipeline (fail-closed)

`launch()` refuses unless every gate passes, in order:

1. `browserRuntime.enabled` and per-engine policy enabled (`ENGINE_DISABLED`).
2. Engine is managed by the process manager — `system-chrome` is detect-only (`ENGINE_UNSUPPORTED`).
3. Artifact trust anchor `isArtifactTrusted(engine, version)` returns true (`ENGINE_ARTIFACT_UNTRUSTED`); default is `false`, so nothing real launches in Stage 5.1.
4. Installed active version exists (`ENGINE_NOT_INSTALLED`).
5. Store integrity verification passes (`ENGINE_VERIFICATION_FAILED`) — executable bytes are re-hashed before every launch.
6. Concurrency limit `browserRuntime.limits.maxBrowsers` (`PROCESS_LIMIT_REACHED`).
7. Profile path containment — profiles live only under `<runtimeRoot>/profiles/<profId>`; explicit paths outside the root or naming the system Chrome profile are rejected (`OWNERSHIP_VIOLATION`), profile IDs are validated (`INVALID_SESSION_ID`).
8. Spawn without a shell: `spawn(executable, args, { shell:false, detached:true, stdio:["ignore","pipe","pipe"] })`, array args validated (no non-strings, NUL or control characters), ownership token injected as `NEST_BROWSER_OWNER_TOKEN` and winning over any caller value.
9. `startupTimeoutMs` (from `browserRuntime.limits.startupTimeoutMs`) bounds the wait for the `spawn` event; a timeout kills the process group (`PROCESS_LAUNCH_TIMEOUT`).

Child environment is an allowlist (`sanitizeChildEnv`): `PATH`, `HOME`, `USER`, `LANG`, `TZ`, platform essentials and `NEST_BROWSER_OWNER_TOKEN`; caller env keys must match `^[A-Z_][A-Z0-9_]*$`; secrets such as `NEST_TEST_SECRET` / `HTTP_PROXY` are not inherited.

## Process lifecycle

- **Ownership record**: one JSON file per process at `<runtimeRoot>/processes/<processId>.json` with mode `0600` (directory `0700`), holding the PID, engine, version, token and profile directory. The token never appears in `snapshot()`, events, errors or logs; `ContractError` messages pass through `redactSecrets`.
- **Events**: `{ type: "process", event, process }` with `event` in `started`, `stopping`, `exited`, `crashed`, `failed` delivered to `subscribe()` listeners; `snapshot()` returns copies without tokens.
- **Stop**: `stop(processId)` marks the process stopping (emits `stopping`), sends `SIGTERM` to the process group (POSIX), waits `stopTimeoutMs`, escalates to `SIGKILL` when needed, removes the record and the owned profile directory; the exit monitor then emits `exited`. Unknown IDs raise `PROCESS_NOT_FOUND`.
- **Exit monitoring**: a clean exit (code 0) becomes `exited`; a non-zero exit or signal becomes `crashed` with `exitCode` / `reason` and emits `crashed`. Both clear the ownership record.
- **Restart**: `restart(processId)` stops the old process and launches a new one in the same profile directory.
- **Shutdown**: `shutdown()` stops every live process (used by tests and Host unload paths).
- **Orphan reaping**: `reapOrphans()` scans leftover records. A dead PID is cleared; an alive PID is signalled only when `verifyOwnership(record)` returns `true` (host default reads the process environment for the owner token, POSIX `ps eww`); ownership `false` (foreign process) is cleared without signalling; ownership `unknown` is kept and reported `unverified`; unparsable records are counted `invalid` and left untouched. Result: `{ checked, cleared, killed, stale, unverified, invalid, errors }`.

## Security notes

- No `shell: true`, no string-concatenated command lines.
- CDP is not started, bound, or exposed in Stage 5.1.
- `system-chrome` is never launched and no system Chrome profile path is ever written.
- Artifact trust defaults to deny, matching the Stage 4 owner note that untrusted/unlicensed artifacts cannot be installed or launched automatically.

## Not done in 5.1

CDP connection (5.2), capability probing (5.3), browser session/context lifecycle (5.4), health/resource monitoring (5.5), Nest Manager UI integration (5.6), real engine binaries, Windows process-group handling.
