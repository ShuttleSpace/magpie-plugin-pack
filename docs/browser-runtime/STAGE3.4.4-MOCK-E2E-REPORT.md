# Stage 3.4.4 — Mock E2E Report

Status: **APPROVED (Owner Review, 2026-12-22) — PASS, MOCK E2E ONLY** (Node layer 12/12, headless Chrome real-browser layer 5/5, Nest 450/450, smoke 27/27). Approved for Stage 3.4.5 planning and authorized Host integration preparation; NOT approved for production deployment, real account usage or unverified Host integration. Stage 3.4.5 (Real E2E) is WAITING on the authorized Host Fork (remote/branch must come from the Owner) — see `STAGE3.4.5-REAL-E2E-PLAN.md`.

Plan: `STAGE3.4.4-MOCK-E2E-PLAN.md`. Scope: deterministic mock upstream only — no real Magpie Host, no real provider account, no user Magpie process (`PID 42960` on 3513 untouched), no 27-channel source, no frozen patch, no Stage 3.1/3.2/3.3 state machine and no `/api/chat` core route semantics changed.

## 1. Result summary

| Check | Result |
|---|---|
| `cd plugins/magpie-nest && npm test` | **450/450 pass** (438 before + 11 Mock E2E tests + 1 retry-evidence test added at Owner Review) |
| `node --test test/stage3.4.4-mock-e2e.test.mjs` (manager) | **12/12 pass** (deterministic mock upstream; re-run after adding the retry-evidence test) |
| `node test/stage3.4.4-browser-e2e.mjs` (manager, headless Google Chrome 158 over CDP) | **5/5 pass**, exit 0 |
| `npm run smoke:nest` (root) | **27/27 READY**, unchanged |
| Real Magpie Host / Desktop WebView / real provider E2E | **NOT VERIFIED** (out of scope, blocked on authorized Fork) |

## 2. Files

| File | Change |
|---|---|
| `plugins/magpie-nest/manager/test/fixtures/stage3.4.4-harness.mjs` | New: deterministic mock upstream (`startMockGateway`), manager stack (`startManagerStack`), Desktop high-level / low-level bridges with base64 `sid`/`seq` chunks, Web tokenized proxy (`startWebProxy`: capability + single-use nonce + forbidden-header checks) |
| `plugins/magpie-nest/manager/test/stage3.4.4-mock-e2e.test.mjs` | New: 11 Node E2E tests (Chat UI bridge surface → transport → HTTP → service → gateway → runChatTurn → mock provider → SSE → stream state) + 1 retry-evidence test added at Owner Review (gateway 503 → `retryable: true`, `indeterminate: false`; accepted response not classified as pre-acceptance failure) |
| `plugins/magpie-nest/manager/test/stage3.4.4-browser-e2e.mjs` | New: real-browser Fetch layer driving headless Chrome over CDP (no extra dependencies); exit 2 when Chrome is absent from the machine |
| `plugins/magpie-nest/manager/src/magpie-page/chat-stream-adapters.js` | **Defect fix found by this E2E**: abort/release cleanup in `createTrackedChatTransport` (see §3) |

No `src/magpie/chat-stream.js`, `chat-contract.js`, `chat-gateway.js`, `chat-service.js`, `src/server/http.js` route semantics, `web/app.js`, `lib/**` or Host patch was modified.

## 3. Defect found and fixed during 3.4.4

The cancel-mid-stream E2E failed at first against the accepted 3.4.2 adapter code: `createDesktopChatStreamTransport` (bridge.request branch) and `createWebChatStreamTransport` removed their abort listener in a `finally` that ran as soon as the HTTP headers arrived, so `controller.abort()` after the first token no longer cancelled the underlying fetch; the server kept generating and storing the assistant reply. Fixed with one shared helper `createTrackedChatTransport(base, kind)` that keeps the abort listener attached until the response body is done/cancelled/errored and tracks active requests for `activeCount`. Exports and `kind` values of both adapters are unchanged.

Second finding from the real-browser layer: Chrome Fetch sends an `Origin` header on same-origin `POST` (Node's fetch does not). The test proxy fixture rejected *any* `Origin`, which would have failed every real browser Web chat POST. Aligned the fixture with the audited Host rule (`internal/gui/pageservice.go` `serviceOriginAllowed`): accept the proxy's own origin, reject `null` and any other origin. The Node test that asserts `Origin: https://evil.example` → 403 still passes.

## 4. Node E2E layer — 11 tests

| # | Test | Scenario matrix rows covered |
|---|---|---|
| 1 | Normal chat through Desktop high-level, Desktop low-level base64 (`sid`/`seq`, multibyte split) and Web tokenized transports: reasoning deltas separate, two tool calls merged by index (preview only, one upstream request), text concatenated across the UTF-8 split (`你好，世界🙂！`), finish reason `stop`, usage `11/7/18` | 1, 6, 7, 8 |
| 2 | Session switch, per-session selection isolation, rename, history restore through a fresh bridge (service memory), delete | 2, 3 |
| 3 | Shared provider concurrent sessions: cancel A → A stores only its user turn and no usage, B completes with its own text/usage, no message mixing, separate AbortControllers/stream states, both upstream requests closed | 9, 15 |
| 4 | Deleting a streaming session cancels its stream first (`service.abort`), then `DELETE` | 4 |
| 5 | Cancel while waiting for the first SSE event (`nest/mock-hold`): abort returns < 700 ms, upstream closed, no headers/turn stored | 9 + inherited 3.4.2 item 1 |
| 6 | Pre-acceptance failure (`nest/mock-prefail`): failure arrives as an SSE error event `PROVIDER_ERROR`, provider called exactly twice (one bounded replay), no assistant stored; mid-stream disconnect (`nest/mock-interrupt`): SSE error `CHAT_STREAM_INTERRUPTED`, partial text `部分输出` reached the UI, provider called once (never replayed), no retry state exists for the interrupted turn | 10, 11 |
| 7 | Pinned account unavailable: error surfaced, no fallback account; `nest/mock-pinned-403` never replayed; auto sessions send no pin header | 12 |
| 8 | Capability/nonce/header/body boundaries: bad capability 403 on nonce and service path; missing nonce 403; nonce replay 403 (first use 200 SSE); `X-Magpie-Account` / `X-Magpie-Host-Secret` / `Cookie` / foreign `Origin` 403; direct manager without secret 403; query 400; wrong content-type 415; `Content-Length` 0 → 413, 70000 → 413, chunked → 400; invalid JSON 400; `mode`/`accountRef` smuggling 400; rejected requests never reach the provider | 13 + inherited 3.4.2 item 2 |
| 9 | Malicious model output (`nest/mock-xss`) stays raw text: `parseMarkdown` emits only paragraph/heading/list/quote/code blocks, `parseInline` only text/code/strong/em tokens, no `href`/HTML keys | 5 |
| 10 | Manager service unavailable fails closed (`listSessions` freshness `unavailable` + warning, `createSession` rejects); `plugins/magpie-nest/index.mjs` without `MAGPIE_SERVICE_SECRET` returns the `unavailable` descriptor, `stop()` is inert, no port bound; with secret it starts, stops, restarts on the same port | 14 + inherited 3.4.2 item 4 |
| 11 | Page close (`bridge.dispose()`) cancels the active turn, `activeCount === 0`, upstream closed, no assistant stored; Host shutdown mid-stream (`nest/mock-slow` after first delta) → `CHAT_STREAM_INTERRUPTED`, provider called once, `activeCount === 0` | 14 |

Design notes confirmed by the E2E: HTTP status is decided before the first SSE event (pre-first-event failures return real HTTP errors — a Host shutdown before the first event surfaces as `CHAT_REQUEST_FAILED`, a safe-retry classification; after the first token the same shutdown surfaces as `CHAT_STREAM_INTERRUPTED` and is never replayed); the session owns the account pin (`mode`/`accountRef` in the POST body are rejected).

## 5. Real-browser Fetch layer — 5 checks (headless Chrome 158, CDP)

| Check | What it proves | Output |
|---|---|---|
| Desktop page fetch POST `/api/chat` | Real browser Fetch sends a JSON body with `Content-Length` (chunked is refused by the server), SSE is readable via `res.text()`: create 201, chat 200, `text/event-stream; charset=utf-8`, 1178 bytes with done/reasoning/text | PASS |
| Oversized JSON body (70 125 bytes) | Real browser Fetch declared `Content-Length` > limit → **413** (a chunked body would be 400); provider not called | PASS |
| Host-served page HTML + CSP | The real `index.html` + manager `Content-Security-Policy` served the way the Host serves a Desktop page blocks cross-origin fetch (`TypeError`) while the other local origin is reachable | PASS |
| Real browser `AbortController` mid-stream | First chunk arrives, `abort()` makes `reader.read()` reject with `AbortError`, upstream closes, session stores only the user turn | PASS |
| Web proxy origin fetch | `X-Magpie-Page-Capability` + single-use `X-Magpie-Request-Nonce`: nonce 200, create 201, chat 200 SSE, replay 403, bad capability 403, missing nonce 403 | PASS |

This covers the inherited 3.4.2 item "HTTP body boundaries with real Fetch". Desktop base64/`sid`/`seq` timing is covered by the Node low-level bridge layer (test 1) and missing-secret lifecycle by test 10; neither was re-run inside Wails.

## 5a. Owner Review (2026-12-22) and long-term constraints

Owner review: **Stage 3.4.4 APPROVED — PASS, MOCK E2E ONLY** (Node 12/12, Chrome 5/5, Nest 450/450, smoke 27/27; real Magpie Host and real Provider NOT VERIFIED). The abort-propagation defect fixed in `createTrackedChatTransport` (§3) was accepted as a real engineering find.

Two constraints remain binding for 3.4.5:

1. **Retry evidence**: a pre-first-token retry is allowed only when the gateway proves the request was not accepted (`retryable: true` on the internal error — connection refused before send or gateway 503/504). Absence of output is never sufficient. The added E2E test `retry evidence — only a proven pre-acceptance failure carries retryable: true` asserts `{code: CHAT_REQUEST_FAILED, status: 503, retryable: true, indeterminate: false}` for `nest/mock-prefail`; `runChatTurn`'s `retryPermitted()` requires `error.retryable === true` and never infers retry from `produced()`. Re-verify against the real Host gateway in 3.4.5.5.
2. **Browser evidence scope**: the headless-Chrome checks prove real Chrome Fetch/Abort/CSP behaviour against a Host-rule-simulated proxy fixture; they are NOT acceptance of the real Magpie WebView (Wails WebKit / Windows WebView2). 3.4.5.3/3.4.5.4 must run inside the real Desktop and Web hosts.

## 6. NOT executed / honest limits

- **Real Magpie Host, authorized-Fork build, Desktop Wails WebView (WKWebView) and Windows WebView2**: NOT VERIFIED. Real-browser checks used headless Google Chrome 158 on macOS, not the Wails WebView engines; the real Host proxy was simulated by the fixture (Host rules mirrored from `internal/gui/pageservice.go`).
- **Real provider accounts / provider authentication**: NOT VERIFIED. All provider traffic went to the local mock upstream.
- **Tool execution**: not implemented by design (tool calls are displayed only).
- **Session persistence across Magpie restart**: not implemented (in-memory store, documented in 3.4.3); "reload" means a new bridge reading the running service's memory.
- **Root repository `npm test`**: not re-run as a whole; unchanged pre-existing HUD failure (`list_quotas` notice) remains unrelated to this stage.

## 7. Commands

```
cd plugins/magpie-nest && npm test
# ℹ tests 450 / ℹ pass 450 / ℹ fail 0

cd plugins/magpie-nest/manager && node --test test/stage3.4.4-mock-e2e.test.mjs
# ℹ pass 12 / ℹ fail 0

cd plugins/magpie-nest/manager && node test/stage3.4.4-browser-e2e.mjs
# 5/5 real-browser checks passed (exit 0; set CHROME_BIN to override the Chrome path; exit 2 when Chrome is absent)

npm run smoke:nest
# 27/27 READY (unchanged)
```
