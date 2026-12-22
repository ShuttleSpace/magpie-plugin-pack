# Stage 6.3 — Universal Web API Adapter (Process-Isolated Client)

Status: **IMPLEMENTED — pending Owner Review (2026-12-22)**
Scope: Workstream C item 2 (Universal Web API Adapter) only. Reuses the Stage 6.2 process client and Stage 6.1 adapter contract. No engine binary/script shipped, no Python/Bun/Playwright/DrissionPage introduced, no dependencies, no Host/channel/UI changes.

## Files

| File | Change | Purpose |
|---|---|---|
| `plugins/magpie-nest/manager/src/fallback/universal-web-api-adapter.js` | New | `createUniversalWebApiAdapter()` factory over the Stage 6.2 process client |
| `plugins/magpie-nest/manager/src/index.js` | Updated | Re-exports the Universal Web API adapter |
| `plugins/magpie-nest/manager/test/stage6.3-universal-web-api-adapter.test.mjs` | New | 4 tests |
| `docs/browser-runtime/STAGE6.3-IMPLEMENTATION.md`, `STAGE6.3-TEST-REPORT.md` | New | Stage 6.3 documents |

## Adapter

- `createUniversalWebApiAdapter({ command, args, env, cwd, spawnImpl, timeoutMs, capabilities })` → validated by `assertFallbackAdapter`.
- `engineId: "universal-web-api"`, `isolation: "process"`, sync `describeCapabilities()` (default all `unknown`), async `listModels()`, async-generator `chat(input, { signal })`.
- Same process boundary as Stage 6.2: `shell:false`, explicit env only (secret-looking keys refused), strict NDJSON framing, per-frame timeout, scoped abort (`{"type":"cancel","id"}`), fail-closed protocol errors, child exit rejects pending work.
- Wrong-engine requests (`engineId !== "universal-web-api"`) are refused with `INVALID_CONTRACT`; unsafe specs (shell/newline command, NUL args, secret env) are refused before spawn.

## Not done in 6.3

- No Universal Web API engine implementation/package is shipped or downloaded; the adapter expects the operator to provide the command.
- Health Manager / Circuit Breaker / Failover Manager (6.4), streaming normalization / tool-call safety (6.5), three-path consistency (6.6).
- No real Universal Web API process was run; only fake process doubles.
- No Desktop/Web UI exposure for fallback adapters.
