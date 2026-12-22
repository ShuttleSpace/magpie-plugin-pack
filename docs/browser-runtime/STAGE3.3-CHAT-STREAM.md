# Stage 3.3 — SSE Streaming, Reasoning, Tool Calls, Cancel, Recovery

Status: **PASS — STREAM LAYER ONLY** (owner decision 2026-12-21)
Date: 2026-12-21
Owner authorization: Stage 3 unblocked (owner decision 2026-12-21); 3.3 owns stream consumption, reasoning/tool-call deltas, cancel and error recovery.

## What this stage adds

| File | Change |
|---|---|
| `plugins/magpie-nest/manager/src/magpie/chat-stream.js` | New: `runChatTurn` (async generator), `toAssistantMessage` |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | +1 code: `CHAT_STREAM_INTERRUPTED` |
| `plugins/magpie-nest/manager/src/magpie/index.js` | +2 exports |
| `plugins/magpie-nest/manager/test/stage3.3-chat-stream.test.mjs` | New: 17 tests (9 stream + 3 retry-boundary + 6 finish-drain + 1 pre-existing) |
| `plugins/magpie-nest/manager/src/magpie/chat-contract.js` | `[DONE]` carries `protocol:true`; state tracks `usageUnavailable` |
| `plugins/magpie-nest/manager/src/magpie/chat-gateway.js` | `retryable:true` only for proven pre-acceptance failures (ECONNREFUSED/ENOTFOUND/EAI_AGAIN/ENETUNREACH/ERR_CONNECTION_REFUSED or gateway 503/504) |

It reuses `parseSseStream` (`src/magpie-page/service-client.js`), `parseChatSsePayload`,
`applyChatStreamEvent` and `normalizeChatStreamEvent` from 3.1, and `ChatGateway` from
the existing gateway. No new parser, no new client, no new dependency.

## Behaviour

`runChatTurn({ gateway, session, request, url, headers, signal, store })` is an async
generator yielding `{ event, state }` — one typed event plus the folded response state
after it. That shape lets a page render deltas as they arrive while a caller can also
just read the last item.

| Requirement | Implementation |
|---|---|
| Text deltas | `text.delta` → `state.text` concatenated |
| Reasoning deltas | `reasoning.delta` → `state.reasoning` kept **apart** from the answer; only `reasoning_content`/`reasoning` is read, never inferred from content |
| Tool-call deltas | `tool_call.delta` merged by `index`: `id`/`name` filled once, `arguments` concatenated |
| Usage | `usage` event normalized to `promptTokens`/`completionTokens`/`totalTokens` |
| Completion | `done` carries `finishReason`; a finish frame is **held** until `[DONE]`, EOF, a bounded 500 ms drain grace period, or an interruption. Trailing `usage` is captured before `done`; if usage never arrives, `done` still fires with `usageUnavailable:true` — never an infinite wait |
| Error | upstream `error` frame → `error` event with code+message; the turn is not stored |
| Cancel | an aborted `signal` aborts the outbound request (via `ChatGateway`) and yields `cancelled`; nothing is stored |
| Disconnect | auto-replay only when the gateway proves the request was never accepted (`error.retryable === true`: socket refused or gateway 503/504). Accepted-but-no-output is **indeterminate** — no replay, `CHAT_STREAM_INTERRUPTED` (no Exactly Once claim without an idempotency key). After any output: `CHAT_STREAM_INTERRUPTED` and stop — never restarted |
| Provider switch | delegated to 3.1: a provider change after the first token throws `CHAT_PROVIDER_SWITCH`, no regeneration |
| Non-streaming answer | a JSON body is mapped through the same event rules, so callers have one code path |

Storing: only a `done` turn is appended to the session (via `ChatSessionStore`), as a
single assistant message carrying `content`, optional `reasoning`, `toolCalls`, `usage`
and `provider`. A failed or cancelled turn is never stored, so the log never contains
half an answer that a retry would then duplicate.

## Verification

```
cd plugins/magpie-nest/manager && node --test test/stage3.3-chat-stream.test.mjs
  ℹ pass 17   ℹ fail 0
cd plugins/magpie-nest && npm test
  ℹ tests 417   ℹ pass 417   ℹ fail 0
node scripts/site-check.mjs
  官网与开源规范校验通过（35 项）
```

Two real defects were found by the tests and fixed:

1. `done` closed the turn immediately, so a trailing `usage` frame was rejected as
   "stream already done". The finish frame is now held and re-emitted after the stream
   ends.
2. The non-streaming branch read `response.text()` without checking the body type, so a
   connection that died mid-stream produced a `TypeError` instead of a typed error event.
3. Owner review (m13842) found two remaining boundaries: pre-first-token retry could
   duplicate a vendor call accepted before the first token, and a held finish frame could
   wait forever for `usage`. Retry now requires an explicit `retryable:true` flag from the
   gateway; the finish drain is bounded by `DRAIN_GRACE_MS` (500 ms), and EOF/`[DONE]`/
   interruption all flush `done` with `usageUnavailable` when usage is missing. Six drain
   scenarios were added: finish+usage, no usage, immediate EOF, delayed usage,
   never-closing connection, interrupted connection.

## Honest boundaries (not done in 3.3)

- **No HTTP route and no page UI.** The manager service still accepts `GET` only and
  rejects request bodies; exposing chat over HTTP needs `POST` + body + the Host page
  capability/nonce path. Before implementing, Stage 3.4.1 must audit the existing Host
  Capability, Nonce and SSE contract (owner decision m13842) — no parallel auth scheme.
- **No reconnect after partial output by design** — a resumed stream would need a
  server-side resume cursor that Magpie does not expose yet.
- **No persistence**, so a session log lives only as long as the service process.
- **No tool execution.** Tool calls are streamed and merged; actually running a tool is
  governed by `allowToolExecution` (currently required to be `false`) and is out of scope.
- Real provider streams remain **NOT VERIFIED**; all tests use synthetic SSE bodies.
