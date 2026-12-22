# Stage 3.1 — Chat Bridge Contract

Date: 2026-12-21
Status: **IMPLEMENTED — contract + request/response models, 10 new tests, no I/O and no live Chat**
Predecessor: Stage 2.1.3 APPROVED by the owner (`m13598`), Stage 3 unblocked and split into 3.1–3.4
Upstream push / PR / merge / tag: **None**

## 1. Scope of 3.1

Only the contract layer, as the owner split it: "3.1 Chat Bridge Contract、请求与响应模型".
Nothing here opens a stream, resolves an account or knows a credential. 3.2 (session
management, Auto/Pinned routing, provider reuse), 3.3 (SSE/reasoning/tools/cancel/recovery)
and 3.4 (real provider chat, Desktop/Web E2E) are untouched.

| Item | File | Status |
|---|---|---|
| Request model + validation | `plugins/magpie-nest/manager/src/magpie/chat-contract.js` | New |
| Stream event model + validation | same | New |
| Response accumulator | same | New |
| SSE chunk → typed event mapping | same | New |
| Two new error codes | `src/browser-runtime/contracts/runtime-errors.js` | `CHAT_STREAM_INVALID`, `CHAT_PROVIDER_SWITCH` |
| Public exports | `src/magpie/index.js` | 6 symbols re-exported |
| Tests | `manager/test/stage3.1-chat-contract.test.mjs` | 10 tests, all pass |

## 2. Contract surface

```js
normalizeChatRequest({ model, messages, mode?, accountRef?, stream?, maxOutputTokens? })
// → frozen { model, messages[], mode: 'auto'|'pinned', accountRef, stream, maxOutputTokens }

normalizeChatStreamEvent(event)   // → frozen typed event, or CHAT_STREAM_INVALID
createChatStreamState({ mode?, accountRef? })  // → frozen initial response state
applyChatStreamEvent(state, event)             // → frozen next state
parseChatSsePayload(dataString)                // → frozen typed events from one SSE chunk
```

Request rules enforced before any byte leaves the process:

- `model` is required; a blank model fails with `MODEL_COMPATIBILITY_UNKNOWN`.
- 1–200 messages; role ∈ `system|user|assistant|tool`; `tool` messages must carry `toolCallId`.
- Content must be a string ≤ 200k chars. Multimodal parts are **refused**, not silently dropped.
- `mode`/`accountRef` go through the shared `normalizeChatAccountMode`: pinned requires a
  recognized `acct_…` reference, auto must not carry one. This is the same contract the
  existing `ChatGateway` and `AccountPinResolver` already enforce, so pinned eligibility is
  still decided before the outbound request.
- `tools` is refused with `TOOLS_DISABLED` (Stage 3.1 does not enable tool execution).
- Caller `headers` are refused: header ownership stays with the gateway, so `X-Magpie-Account`
  cannot be forged from the page.
- Secret-keyed fields anywhere in the request or its messages are refused. Token *counts*
  (`maxOutputTokens`, `prompt_tokens`, `total_tokens`, …) are allow-listed because they are
  numbers, not credentials.

Stream event rules:

| Type | Required | Notes |
|---|---|---|
| `text.delta` | non-empty `text` | appended to `state.text` |
| `reasoning.delta` | non-empty `text` | appended to `state.reasoning`, kept separate |
| `tool_call.delta` | non-negative `index`, at least one of `id`/`name`/`argumentsDelta` | merged by `index` |
| `usage` | `usage` object | token counts normalized to `null` when absent |
| `done` | — | terminal; `finishReason` optional |
| `error` | — | terminal; carries `code` + bounded message |
| `cancelled` | — | terminal; user cancel |

Terminal states are final: appending to a `done`/`cancelled`/`error` state throws.
A **provider change after the first output** throws `CHAT_PROVIDER_SWITCH` — this is the
owner's rule that no blind provider re-generation may duplicate text or re-run a tool call.
A provider change before any output is allowed, because nothing has been rendered yet.

`parseChatSsePayload` maps Magpie's OpenAI-compatible chunks (`choices[].delta.content`,
`delta.reasoning_content`, `delta.tool_calls[]`, `finish_reason`, `usage`, `error`) into the
same typed events and runs each through the same validator. `[DONE]` becomes `done`.
Malformed JSON throws `SSE_PROTOCOL_ERROR`; an upstream `error` object becomes a typed
`error` event instead of a fabricated token.

## 3. Honesty boundaries

- No network call, no SSE connection, no session store, no provider credential is involved.
  `manager/src/ui/nest-bridge.js` still returns `stage3-locked` for `chat.*`; the page UI is
  unchanged (UI is FROZEN by the owner).
- The contract does not claim that Magpie emits `provider` on every chunk. When it is absent
  the state keeps the last known provider and never invents one; the provider-switch guard
  therefore only fires on an explicit, conflicting provider id.
- `reasoning_content` is the only reasoning field mapped. If a provider uses another field
  name, it is currently **not** surfaced — that is a 3.3 decision, not something 3.1 guesses.

## 4. Verification

```
cd plugins/magpie-nest/manager && node --test test/stage3.1-chat-contract.test.mjs
→ 10 pass / 0 fail

cd plugins/magpie-nest && npm test
→ 390 pass / 0 fail   (380 before + 10 new)
```

## 5. Next

- 3.2: session store + Auto/Pinned routing reuse of `AccountPinResolver`/`ChatGateway`
  (fresh roster per pinned request, zero outbound when ineligible).
- 3.3: wire `ServiceClient.stream()` + `parseChatSsePayload` + `applyChatStreamEvent`,
  cancel via `AbortSignal`, reconnect that never re-generates after first output.
- 3.4: real provider chat and Desktop/Web E2E — gated on authorized-Fork integration.
