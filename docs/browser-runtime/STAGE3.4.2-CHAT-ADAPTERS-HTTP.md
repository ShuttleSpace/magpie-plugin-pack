# Stage 3.4.2 — Chat Stream Adapters + POST /api/chat

Status: **IMPLEMENTED — awaiting Owner Review**
Date: 2026-12-21
Owner instruction (m13980): order Desktop Stream Adapter → Web Stream Adapter → POST `/api/chat`; one shared `runChatTurn()` state machine for both transports; Chat UI (3.4.3), Mock E2E (3.4.4) and Real Provider E2E (3.4.5) are not started.

## Files

- `plugins/magpie-nest/manager/src/magpie-page/chat-stream-adapters.js` — Desktop bridge adapter, Desktop chat transport, Web tokenized transport, factory.
- `plugins/magpie-nest/manager/src/magpie-page/chat-service.js` — page-side SSE client (`createChatService`).
- `plugins/magpie-nest/manager/src/server/http.js` — `POST /api/chat` (`handleChat`).
- `plugins/magpie-nest/manager/src/server/service.js` — `createChatSession` / `listChatSessions` / `getChatSession` / `setChatSessionSelection` / `chatTurn`.
- `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` — public chat error codes.
- `plugins/magpie-nest/manager/src/server/plugin.js` — plugin entry never throws; reports `unavailable`.
- `plugins/magpie-nest/manager/page/boot.js` — requires `window.magpie.bridge.request` before navigating.

## 1. Desktop Stream Adapter

`createDesktopBridgeStreamTransport({ call, onEvent, offEvent, maxQueueBytes = 262144 })`

- Opens one stream with the audited Host contract: `service.stream.open` `{ sid, method, path, headers, body }`, then `service.stream` events `chunk` (base64) / `done` / `error`, and `service.abort` on cancel.
- Base64 is decoded strictly (complete blocks, canonical alphabet/padding); data is converted `base64 → Uint8Array → ReadableStream` so multi-byte UTF-8 characters split across chunks reassemble correctly.
- Messages that arrive before `open` resolves are buffered; a cancel that races before `open` still sends exactly one `service.abort`.
- Optional `seq` ordering is enforced (out-of-order → typed error).
- Bounded queue: exceeding `maxQueueBytes` fails with `STREAM_BACKPRESSURE` (503), never unbounded memory.
- Listeners are removed and abort is sent once on EOF, error or cancel.

`createDesktopChatStreamTransport({ bridge })` prefers the authenticated `bridge.request`, falls back to `call`.

## 2. Web Stream Adapter

`createWebChatStreamTransport({ origin, token, capability, fetchImpl })` reuses the existing tokenized proxy transport (`createWebTokenProxyTransport`), adds nonce/capability to the POST, and reads the SSE response body. A 403 is surfaced once — there is no second retry loop in Manager (the Host proxy owns the single refresh-and-retry).

## 3. POST /api/chat

Order of checks (all before any outbound provider call):

1. Route/method: only `POST /api/chat`; GET gets 405 with `Allow: POST`; other non-GET methods 405.
2. Host/Origin/`X-Magpie-Host-Secret` checks (same as every other route) — missing/wrong secret 403, never leaks.
3. `Content-Type` must include `application/json` (415), query string rejected (400), chunked bodies rejected (400), `Content-Length` must be an integer 1..65536 (413).
4. Request JSON validated by `normalizeChatHttpRequest`: `conversationId` must match the conversation-id contract, caller-supplied `mode`/`accountRef` are rejected ("the session owns the account selection"), then the existing `normalizeChatRequest`.
5. The session must exist (the route calls `service.chatTurn` and the session store requires `conversationId`).
6. The first event is pulled **before** `writeHead(200)`: a pre-output failure returns a JSON `{ error: { code, message, status } }` with a real HTTP status (e.g. 409 `ACCOUNT_UNAVAILABLE`), not a 200 stream that fails.
7. After headers are sent, a mid-stream failure emits one typed SSE `error` event with a fixed public message and ends the stream.
8. SSE frames: `id: N`, `event: <type>`, `data: <event JSON>`; `id` is a per-response counter, never a provider id.
9. Client abort (`req`/`res` close) aborts the `AbortController` passed as `signal` into `service.chatTurn`.

Public error mapping (`CHAT_ERROR_CODE_MAP`): internal/provider codes collapse to fixed public codes — `INVALID_REQUEST` 400, `AUTHORIZATION_FAILED` 403, `ACCOUNT_UNAVAILABLE` 409, `MODEL_UNAVAILABLE` 409, `PROVIDER_ERROR` 502, `CHAT_STREAM_INTERRUPTED` 502, `CHAT_PROVIDER_SWITCH` 502, `REQUEST_CANCELLED` 499, `STREAM_BACKPRESSURE` 503, `INTERNAL_ERROR` 500. Messages are fixed strings; no upstream message, token, account id or provider payload reaches the page.

## 4. Defects fixed during this stage

- **Plugin load crash** (reported verbatim by Owner): `MagpieNestManagerPlugin` threw `MAGPIE_SERVICE_SECRET is required …` and took down the whole plugin on a Host that did not inject the secret. The strictness stays in `startNestManagerPlugin` (still rejects, test kept); the exported entry now catches and returns `{ name, version, unavailable: true, reason, stop() {} }`.
- **Boot on an old Host**: `boot.js` now requires `window.magpie.bridge.request` to be a function before navigating; a Host that exposes only `window.magpie.service` sees the existing "authenticated Host Bridge required" state instead of an unstyled 401 page.
- **Chat error mapping**: public codes are now accepted as-is in `publicChatErrorCode` (previously mapped to `INTERNAL_ERROR`, returning 500 for a 400-class invalid request).
- **Chat page SSE parsing**: frames carry the full server event JSON, so the page client calls `normalizeChatStreamEvent(JSON.parse(frame.data))`, not `parseChatSsePayload` (which expects raw provider payloads).

## 5. Verification

Commands run from `plugins/magpie-nest`:

- `node --test manager/test/stage3-chat-http.test.mjs manager/test/stage3-chat-transport.test.mjs` → 13/13 pass.
- `npm test` → **432/432 pass** (431 before adding the plugin-entry unavailable test).

Known non-issues reported by Owner: `manager/test/stage1-contracts-config.test.mjs:145` (`lightpandaTelemetry: true`) is a negative config-validation assertion that never reaches the network.

## 6. Honest limits

- No Chat UI, no provider changes, no persistence; sessions are in-memory only.
- No real provider chat and no Desktop/Web live E2E in this stage (3.4.5, blocked on the authorized Host).
- The HTTP route requires the session to exist first, so a client must create a session (`createChatSession`) before `chatTurn`; 3.4.3 owns that wiring.
