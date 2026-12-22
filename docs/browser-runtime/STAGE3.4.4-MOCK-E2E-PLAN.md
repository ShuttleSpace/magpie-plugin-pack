# Stage 3.4.4 — Mock E2E Plan

Status: **APPROVED (Owner Review, 2026-12-22) — PASS, MOCK E2E ONLY** (Node 12/12, headless Chrome 5/5, Nest 450/450, smoke 27/27); report `STAGE3.4.4-MOCK-E2E-REPORT.md`. Stage 3.4.5 (Real E2E) is WAITING — planning/preparation authorized (`STAGE3.4.5-REAL-E2E-PLAN.md`), execution blocked until an authorized Host Fork is integrated and Host commit/build SHA re-bound.

## 1. Goal

Prove the full Chat loop closes deterministically without touching a real Host or a real Provider account:

```
Chat UI (web/app.js) → NestBridge → Desktop / Web Transport → POST /api/chat
  → Control Center Service → ChatGateway → runChatTurn → Mock Provider
  → SSE Stream → ChatService → NestBridge events → Chat UI rendering
```

## 2. Hard limits

1. Do not modify the Stage 3.3 stream state machine (`src/magpie/chat-stream.js`, `chat-contract.js`, `chat-gateway.js`).
2. Do not modify the accepted `/api/chat` route semantics (`src/server/http.js`, `src/magpie/chat-service.js`).
3. No new SSE parser, no new ChatGateway, no new AccountPinResolver.
4. Do not touch the 27 Provider Channels (`lib/**`).
5. No real provider accounts, no tool execution, no Host Capability/Nonce bypass.
6. Frozen Host patches (`docs/browser-runtime/patches/*.patch`) are not modified.
7. Do not connect to the user's running Magpie process or auto-start Stage 3.4.5.
8. Every failure keeps its real error record; no test deletion and no weakened assertions.

## 3. Test layers

| Layer | Transport under test | Environment |
|---|---|---|
| `manager/test/stage3.4.4-mock-e2e.test.mjs` | Desktop high-level `bridge.request` + `createHostBridgeTransport`; Desktop low-level `service.stream.open` base64/`sid`/`seq` + `createDesktopBridgeStreamTransport`; Web tokenized proxy `createWebTokenProxyTransport` (real HTTP nonce + capability checks) | Node + real localhost sockets |
| `manager/test/stage3.4.4-browser-e2e.mjs` | Real Chromium Fetch from the served page through a Mock Host bridge endpoint to the real manager HTTP service | Node driving headless Google Chrome over CDP (no extra deps) |

Both layers share the deterministic mock upstream in `manager/test/fixtures/stage3.4.4-harness.mjs`.

## 4. Deterministic Mock Provider

Mock model ids (all under one mock upstream `http://127.0.0.1:<port>`):

| Model | Behaviour |
|---|---|
| `nest/mock-chat` | reasoning deltas → two tool calls merged across deltas → text split across a multibyte UTF-8 boundary → `finish_reason:stop` → usage tail frame → `[DONE]` |
| `nest/mock-xss` | streams `<img src=x onerror=...>`, `<script>`, `[x](javascript:alert(1))` as plain text deltas |
| `nest/mock-slow` | 3 text chunks with pauses; records abort/close so cancellation is observable |
| `nest/mock-hold` | sends SSE headers then holds forever until the upstream request is closed (first-event wait abort test) |
| `nest/mock-interrupt` | one text delta then destroys the upstream socket (interrupted after first token) |
| `nest/mock-prefail` | HTTP 503 JSON (retryable upstream failure; automatic retry once) |
| `nest/mock-pinned-403` | HTTP 403 when `X-Magpie-Account` is present (pinned account rejected, no fallback) |

The mock also serves `/api/hello`, `/v1/models`, `/v1/magpie/accounts?models=1`, `/v1/magpie/quotas?kept=1` from `src/magpie/fixtures/stage0.js` so the manager service boots through its real parser path.

## 5. Scenario matrix

| # | Category | Scenario | Expected |
|---|---|---|---|
| 1 | Chat | normal chat | full message rendered, reasoning separate, both tool calls merged, usage + finish shown |
| 2 | Session | multi-session switch | history, title, provider/model config per session do not bleed |
| 3 | Session | reload with in-memory store | sessions restored from service memory via `GET /api/chat/sessions*` (documented as memory-only) |
| 4 | Delete | delete a streaming session | stream cancelled first (`service.abort`), then DELETE; session gone |
| 5 | Markdown | malicious HTML / URL | no executed script, no injected element, URL stays inert text |
| 6 | Reasoning | reasoning deltas | reasoning in its own field/block, never merged into content |
| 7 | Tool Call | multiple tool-call deltas | merged by index, shown with preview-only label, never executed (no follow-up upstream request) |
| 8 | Usage | usage tail frame after finish | usage kept and surfaced with finish reason |
| 9 | Cancel | user stop | only the target session aborts; upstream request for that session closes |
| 10 | Interrupted | disconnect after first token | status interrupted, partial output kept, no auto replay |
| 11 | Retry | pre-acceptance failure | HTTP-level failure before first event → one safe retry only (UI banner), SSE error event → no retry banner |
| 12 | Pinned | account unavailable | error surfaced, no fallback to another account; 403 pinned → no replay |
| 13 | Capability | invalid / replayed nonce | Web proxy refuses (403), no manager call, fail closed |
| 14 | Lifecycle | Host disconnect / dispose | all streams cleaned up, listeners removed, abort sent |
| 15 | Concurrency | shared provider, two sessions, cancel A | A aborted, B completes, no message mixing, separate usage, separate AbortController and stream state |

## 6. Inherited 3.4.2 follow-ups

| Follow-up | Handling in 3.4.4 |
|---|---|
| Client disconnect while waiting for first SSE event | `nest/mock-hold`: abort client → server `chatTurn` aborts immediately, upstream request closes, no headers leak |
| HTTP body boundaries with real Fetch | Chrome Fetch test: real POST `/api/chat` body is accepted (correct Content-Length); Node raw-socket tests cover chunked rejection, duplicate/missing/oversized `Content-Length`, and actual body larger than declared |
| Desktop base64 / `sid` / seq | Low-level Desktop bridge test pumps the real manager SSE response as base64 chunks with `sid` and `seq`, including a multibyte split and abort |
| Missing `MAGPIE_SERVICE_SECRET` | Plugin module `plugins/magpie-nest/index.mjs` in unavailable stub mode: verify `stop()`/destroy lifecycle and no listener bound |

## 7. Exit criteria

- All scenarios above pass with deterministic timing (no real provider, no network outside localhost).
- `cd plugins/magpie-nest && npm test` and root `npm run smoke:nest` stay green.
- `docs/browser-runtime/STAGE3.4.4-MOCK-E2E-REPORT.md` records coverage, concurrency result, inherited follow-up disposition, and everything NOT executed.
