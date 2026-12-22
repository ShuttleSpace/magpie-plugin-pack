# Stage 6.6 — Three-Path Consistency Tests

Date: 2026-12-22
Status: IMPLEMENTED — pending Owner Review
Scope: Workstream C item 10 (consistency of the three execution paths: primary Nest provider path, `web-ai-browser`, `web-ai-universal`). Tests only plus one failover guard fix.

## What was verified

1. **Normalized stream contract**: primary (`ChatGateway` + `runChatTurn` over SSE), `web-ai-browser` and `web-ai-universal` adapters produce the same normalized event sequence (`reasoning.delta`, `text.delta`, `done`) and the same final `ChatStreamState` (text, reasoning, finishReason, status).
2. **Request boundary**: all three paths refuse tools (`TOOLS_DISABLED`) and secret-bearing message fields (`INVALID_CONTRACT`).
3. **Cancellation**: aborting mid-stream ends primary with a `cancelled` event, and both browser adapters with a `cancelled` event and normalized status `cancelled`; no assistant turn is stored.
4. **No duplicate generation**: a proven pre-acceptance browser failure switches to the second engine once; an indeterminate read failure after acceptance never switches; abort before start reports `REQUEST_CANCELLED` and leaves circuits closed.

## Defect found and fixed

`plugins/magpie-nest/manager/src/fallback/failover-manager.js` treated every `FALLBACK_ADAPTER_UNAVAILABLE` as proven pre-acceptance. The browser engine also raises that code with `indeterminate: true` when reading the response fails after submission, so failover would switch engines and risk duplicate generation. Guard now requires `indeterminate !== true`.

## Files

| File | Change |
|---|---|
| `plugins/magpie-nest/manager/src/fallback/failover-manager.js` | Updated — indeterminate `FALLBACK_ADAPTER_UNAVAILABLE` is no longer a safe failover trigger |
| `plugins/magpie-nest/manager/test/stage6.6-three-path-consistency.test.mjs` | New — 5 tests |
| `docs/browser-runtime/STAGE6.6-TEST-REPORT.md` | New |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Updated |

## Not verified

- Real browser engines / real web AI sites / real provider accounts.
- Desktop/Web UI E2E.
- Stage 7 release gates.
