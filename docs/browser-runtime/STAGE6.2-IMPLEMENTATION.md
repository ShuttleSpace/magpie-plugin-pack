# Stage 6.2 — OmniChat Adapter (Process-Isolated Client)

Status: **IMPLEMENTED — pending Owner Review (2026-12-22)**
Scope: Workstream C item 1 (OmniChat Adapter) only, over the Stage 6.1 adapter contract. No engine binary/script shipped, no Python/Bun/Playwright/DrissionPage introduced, no dependencies, no Host/channel/UI changes, no process started beyond tests.

## Files

| File | Change | Purpose |
|---|---|---|
| `plugins/magpie-nest/manager/src/fallback/process-client.js` | New | Reusable JSON-line process client for both fallback engines (`shell:false`, explicit env only, strict framing, timeouts, cancel) |
| `plugins/magpie-nest/manager/src/fallback/omnichat-adapter.js` | New | `createOmniChatAdapter()` factory over the process client |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Updated | Adds `FALLBACK_ADAPTER_UNAVAILABLE`, `FALLBACK_ADAPTER_TIMEOUT`, `FALLBACK_ADAPTER_PROTOCOL_ERROR`, `FALLBACK_ADAPTER_EXITED` |
| `plugins/magpie-nest/manager/src/index.js` | Updated | Re-exports `process-client.js`, `omnichat-adapter.js` |
| `plugins/magpie-nest/manager/test/stage6.2-omnichat-adapter.test.mjs` | New | 6 tests, including one real Node child process |
| `docs/browser-runtime/STAGE6.2-IMPLEMENTATION.md`, `STAGE6.2-TEST-REPORT.md` | New | Stage 6.2 documents |

## Process boundary

- Spawned with `shell: false`, argument array only (no shell string), `stdio: pipe`.
- Child receives **only** the caller-provided `env`; `process.env` is not inherited and secret-looking keys (`token|secret|password|passwd|api*_key|access*_key|cookie|authorization`) are refused with `INVALID_CONTRACT`.
- Command must be a non-empty single-line string; args are bounded strings without NUL (max 64 args, 4096 chars each); `cwd` optional.
- stdout framing: one JSON object per line, hard line cap 1 MiB; invalid JSON, unknown frame types, mismatched frame shapes or oversized output trigger fail-closed (`FALLBACK_ADAPTER_PROTOCOL_ERROR`), reject all pending work and SIGTERM the child.
- stderr is drained and never surfaced in errors.
- Process exit rejects pending requests with `FALLBACK_ADAPTER_EXITED`; child start failure yields `FALLBACK_ADAPTER_UNAVAILABLE`.
- `close()` rejects pending work and terminates the child.

## Protocol (documented contract for the external engine)

```
-> {"id": 1, "method": "listModels", "params": {}}
-> {"id": 2, "method": "chat", "params": {model, messages, mode, ...}}
-> {"type": "cancel", "id": 2}
<- {"type": "result", "id": 1, "result": ["model-a"]}
<- {"type": "event", "id": 2, "event": {type: "text.delta", text: "..."}}
<- {"type": "end", "id": 2}
<- {"type": "error", "id": 2, "error": {code, message, retryable, indeterminate}}
```

- `chat` parameters/events pass Stage 6.1 normalization (`normalizeFallbackRequest`, `normalizeFallbackStreamEvent`), so only typed Stage 3.1 events cross the boundary and secrets/tools are refused.
- AbortSignal sends `{"type":"cancel","id":<requestId>}` and ends the stream with a `cancelled` event; other streams are untouched.
- Per-frame timeout (default 30 s, `unref`ed) sends cancel and fails the request with `FALLBACK_ADAPTER_TIMEOUT`; late frames for unknown ids are ignored.
- Engine error frames map to `ContractError(code, message, { retryable, indeterminate })` with bounded message (500 chars).

## OmniChat adapter

- `createOmniChatAdapter({ command, args, env, cwd, spawnImpl, timeoutMs, capabilities })`; validated by `assertFallbackAdapter`.
- `engineId: "omnichat"`, `isolation: "process"`, sync `describeCapabilities()` from validated `capabilities` (default all `unknown`), async `listModels()` (frozen bounded model-id strings), async-generator `chat(input, { signal })`.
- Requesting another engine id through the OmniChat adapter throws `INVALID_CONTRACT`.

## Not done in 6.2

- No OmniChat engine implementation/package is shipped or downloaded; the adapter expects the operator to provide the command.
- Universal Web API adapter (6.3), Health Manager / Circuit Breaker / Failover Manager (6.4), streaming normalization / tool-call safety (6.5), three-path consistency (6.6).
- No real OmniChat process was run; only fake process doubles and a real Node child fixture.
