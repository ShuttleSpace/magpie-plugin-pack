# Stage 3.4.1 — Host Chat Transport Contract Audit

Status: **AUDITED — no POST wiring performed**
Date: 2026-12-21
Owner decision: m13842 — before any chat POST route, audit the existing Host Capability, Nonce and SSE transport contract; do not invent a parallel auth system.

## Sources of truth (read-only)

- Stage 2.1.3 security patch in this repo: `docs/browser-runtime/patches/stage2.1.3-security-magpie-0.1.6863.patch` (sha256 `be0804c5334488f0def91caef1ce978c9fe20fa1d0219b42396dbde2a5e8c640`).
- Audited Magpie tree: `/tmp/s213-work` (pristine 0.1.6863 + the three-artifact chain, byte-identical to the tested tree).
- Manager transport in this repo: `plugins/magpie-nest/manager/src/magpie-page/transports.js`.

## 1. Capability

- `X-Magpie-Page-Capability` is injected by the Host into the page's plugin-page entry and is **never** put in a URL (`/tmp/s213-work/internal/gui/pagesession.go:36-38`, `pluginpage.go:75,108`).
- Host `serviceFetch` refreshes the entry on the first attempt, then injects the capability into every non-static service request (`/tmp/s213-work/internal/gui/assets/pluginservice.js:33-48`).
- Caller-supplied `cookie`, `origin`, `proxy-authorization`, `x-magpie-account`, `x-magpie-request-nonce`, `x-magpie-page-capability`, `x-magpie-host-secret` are stripped before forwarding (`pluginservice.js:41-44`). The page cannot forge or escalate auth.
- Host proxy gate: static GET/HEAD subresources may carry `Origin: null`; API, nonce and all state-changing requests require the capability (`/tmp/s213-work/internal/gui/pageservice.go:218-243,312-322`).
- A single 403 triggers exactly one capability refresh + retry (`pluginservice.js:74-78`). Do not implement a second retry loop in Manager.

## 2. Request Nonce

- Nonce endpoint: `<service-root>/_magpie/nonce?method=<METHOD>&path=<canonical path>`; nonce shape is 64 lowercase hex; TTL 60 s (`pagesession.go:31-39`, `pluginservice.js:52-62`).
- Required for **every** non-GET/HEAD/OPTIONS request **and** for any request whose `Accept` contains `text/event-stream` (`pluginservice.js:49-50`; `pageservice.go:342-346`). Therefore a Chat POST over SSE needs exactly one nonce covering `method=POST`, `path=/api/chat` (or the final route path).
- Nonce is bound to the page session, method and canonical path and is one-use; it is sent in `X-Magpie-Request-Nonce` only, never in the query string (`pageservice.go:327-332,346-353`). Manager's `createWebTokenProxyTransport` already rejects `_magpie_nonce` in the path (`src/magpie-page/transports.js:163-168,196-199`).
- Canonical path rejects encoded separators (`%2f`, `%5c`), double encoding (`%25`), dot segments and backslashes before nonce binding and forwarding (`pageservice.go:246-260`). Route path must be a literal root-relative path like `/api/chat`.

## 3. POST body and headers

- Host bridge sends a **string** body (`pluginservice.js:64`); send JSON via `JSON.stringify`, not `Blob`/`FormData`.
- Request must set `Accept: text/event-stream` so the Host knows to obtain a stream nonce.
- `credentials: "omit"`, `cache: "no-store"`, `redirect: "manual"` are enforced by the Host (`pluginservice.js:69`). Manager's web transport uses equivalent `redirect: "error"` (`src/magpie-page/transports.js:178-199`).
- No token/nonce/account pin in the URL, no raw pin in the page. Account selection stays in the POST body as an opaque `accountRef` already validated by `assertAccountRef` in `chat-sessions.js`.

## 4. SSE transport

- Desktop: `service.stream.open` with a `sid`; the Host reads `res.body` and `post`s base64 chunks as `service.stream` events, then `done`/`error`; `service.abort` aborts the `AbortController` for that `sid` (`/tmp/s213-work/internal/gui/assets/pluginservice.js:107-136`, `pluginpages.js:145-150`).
- Web: the Manager's `createWebTokenProxyTransport` performs a plain `fetch` through the Host tokenized page-service proxy with capability+nonce headers and returns the native `Response`; the existing `parseSseStream` can consume `response.body` directly (`src/magpie-page/transports.js:125-205`).
- **Gap:** `createHostBridgeTransport` currently exposes only `request(path, init)` (`src/magpie-page/transports.js:66-84`). It does **not** expose `service.stream.open` / `service.abort`. Before 3.4.2, add a Desktop stream adapter that maps `sid` → base64 chunks into a `ReadableStream` compatible with `parseSseStream`, and maps cancel to `service.abort`. Do not use `EventSource`: it cannot send a POST body and would bypass the nonce path.
- Page lifecycle: a non-`keepAlive` page is stopped after idle, which calls `stopStreams(p)` and closes the page session (`pluginpages.js:125-139`). A live Chat stream must be treated as user-visible activity; the UI/renderer must keep the page active or finish the stream before the idle window, and must surface interruption instead of silently restarting.

## 5. What 3.4.2 may and may not reuse

Reuse as-is:
- `plugins/magpie-nest/manager/src/magpie/chat-contract.js` (typed events, request model)
- `plugins/magpie-nest/manager/src/magpie/chat-sessions.js` (session authority, Auto/Pinned selection, `routeChatTurn`)
- `plugins/magpie-nest/manager/src/magpie/chat-gateway.js` (`ChatGateway`, account pin resolver)
- `plugins/magpie-nest/manager/src/magpie/chat-stream.js` (`runChatTurn`, bounded drain, no indeterminate replay)
- `plugins/magpie-nest/manager/src/magpie-page/transports.js` (web token proxy, path/header validation)

Forbidden: a new SSE parser, a new chat HTTP client, a new account pin resolver, direct vendor calls, tokens/nonces in URLs, raw pins in the frontend, provider switch after first token, replay of an accepted-but-no-output POST, tool execution, changes to the 27 channels.

## 6. Audit conclusion

The Host already provides the required Capability + single-use Nonce + stream/cancel machinery. No auth redesign is needed. Two implementation gaps must be closed in 3.4.2:
1. Desktop `service.stream.open` / `service.abort` bridge adapter (base64 → `ReadableStream`), because today's `createHostBridgeTransport` has only `request`.
2. Manager HTTP `POST /api/chat` must write a JSON string body with `Accept: text/event-stream` and must not add its own retry/auth layer.

Until the authorized Fork integration and final build verification are complete, no real Host Chat E2E may run and no production sessions may be saved.
