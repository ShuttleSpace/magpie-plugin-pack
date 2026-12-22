# Stage 3.2 — Chat Sessions, Auto/Pinned Routing, Provider Reuse

Status: **IMPLEMENTED (contract + routing layer)**
Date: 2026-12-21
Owner authorization: Stage 3 unblocked and split into 3.1–3.4 (owner decision 2026-12-21).

## What this stage adds

| File | Change |
|---|---|
| `plugins/magpie-nest/manager/src/magpie/chat-sessions.js` | New: `ChatSessionStore`, `buildSessionChatRequest`, `routeChatTurn` |
| `plugins/magpie-nest/manager/src/magpie/index.js` | +3 exports |
| `plugins/magpie-nest/manager/test/stage3.2-chat-sessions.test.mjs` | New: 10 tests |

Nothing else changed. No HTTP route, no page UI, no provider login, no new dependency.

## Session store

`new ChatSessionStore({ maxSessions = 50, maxMessagesPerSession = 200, now, createId })`

- **In memory only, deliberately not persisted.** The owner rule for the pre-integration
  phase is that no real conversation is saved on an unverified Host; persistence is a
  Stage 3.4 decision, not a Stage 3.2 one.
- A session holds `conversationId`, `title`, `mode`, `accountRef`, `messages`,
  `createdAt`, `updatedAt`. It never holds a pin, a token, a header or a provider body.
- `conversationId` is produced by the existing `createConversationId` (`conv_` + 32 hex)
  and re-validated with `assertConversationId`; a caller-supplied id is never trusted.
- Bounded: `maxSessions` evicts the least recently updated session, `maxMessagesPerSession`
  keeps the last N messages. No unbounded growth from a long-running page.
- `create`, `get`, `require`, `list` (newest first), `setSelection`, `appendMessages`,
  `delete`, `clear`.

## Auto / Pinned selection

Selection rules are the existing shared contract, not a new one:

- `normalizeChatAccountMode({ mode, accountRef })` — auto carries no `accountRef`,
  pinned requires one.
- Pinned refs are additionally validated as `acct_` ids (`assertAccountRef`), so a
  malformed or foreign-domain value is refused at the boundary.
- `setSelection` switches an existing session's selection and keeps its log; switching
  back to auto drops the ref.

`buildSessionChatRequest(session, { model, messages, maxOutputTokens })` builds the
request **from the session's own selection**. A caller cannot pass a different
`accountRef` into an existing conversation, so an account switch is always an explicit
`setSelection`, never a side effect of a message.

## Routing

`routeChatTurn({ gateway, session, request, url, signal, headers })`

1. Refuses a request whose `conversationId` is not the session's (`INVALID_SESSION_ID`).
2. Refuses a pinned session with an unrecognised ref before any I/O (`ACCOUNT_UNKNOWN`).
3. Delegates to the single shared `ChatGateway#requestChat` — the only code path that
   attaches `X-Magpie-Account`, after `AccountPinResolver#resolve` has fetched a **fresh**
   roster and enforced `on === true && enabled === true` plus exact model membership.

Behaviour guarantees (all covered by tests):

| Rule | Where enforced |
|---|---|
| Auto sends no account header; Magpie decides routing | `ChatGateway` (mode `auto`) |
| Pinned attaches only the resolved canonical pin | `ChatGateway` |
| Pinned ineligible account → **zero** outbound request | `AccountPinResolver` refusal (`zeroOutbound`) |
| Pinned failure (403/404/429) → exactly one attempt, no silent account switch | `ChatGateway` `PINNED_NO_FALLBACK_STATUSES` → `PINNED_REQUEST_FAILED`, `retryable: false` |
| The pin never enters the session log or any DTO | `ChatSessionStore` shape + test |
| One gateway instance is reused across sessions (no per-session client) | `routeChatTurn` takes the shared `gateway` |

## Provider reuse

There is exactly one `ChatGateway` and one `AccountPinResolver` per service instance;
sessions carry selection only. This is what makes "reuse the existing Magpie auth and
provider registry" true rather than aspirational: no session opens its own client, and
no second login path exists.

## Verification

```
cd plugins/magpie-nest/manager && node --test test/stage3.2-chat-sessions.test.mjs
  ℹ pass 10   ℹ fail 0
cd plugins/magpie-nest && npm test
  ℹ tests 400   ℹ pass 400   ℹ fail 0
```

## Honest boundaries (not done in 3.2)

- **No HTTP/UI wiring yet.** The manager service still answers `GET` only and rejects
  request bodies; chat needs `POST` + body + a capability/nonce check, which is 3.3/3.4
  work and must be designed against the Host page-capability rules, not bolted on.
- **No persistence**, so sessions do not survive a page reload.
- **No streaming consumed yet** — `routeChatTurn` returns the gateway response; turning
  it into `text.delta` / `reasoning.delta` / `tool_call.delta` events via
  `applyChatStreamEvent` is 3.3.
- **No cancellation propagation** beyond the `signal` that is already forwarded to the
  gateway; 3.3 owns cancel/reconnect semantics.
- The Chat page still reports `stage3-locked`. Real provider data remains NOT VERIFIED.
