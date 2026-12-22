# Stage 6.5 — Chat Fallback Integration & UI Execution Path

Date: 2026-12-22

## Scope

Wired the Stage 6 fallback chain (`web-ai-browser` / `web-ai-universal`) into the existing Nest Chat path and surfaced the active execution path and fallback status in the Manager Chat UI, per owner request: "同时在UI 显示当前执行路径和 fallback 状态".

The Stage 3.3 stream state machine, `/api/chat` route semantics, Stage 5 browser runtime and all 27 provider channels were left unchanged.

## Design

- **Single request option `executionPath`** (`auto` default, `primary`, `fallback`) flows from Chat UI → `chat-service.sendMessage` → `POST /api/chat` → `service.chatTurn`.
  - `primary`: current Stage 3.3 `ChatGateway` + `runChatTurn` only.
  - `fallback`: bypasses the primary gateway and uses the configured fallback facade.
  - `auto`: runs primary; switches to fallback **only** when the primary produced no output and failed with a proven pre-acceptance retryable, non-indeterminate error (`runChatTurn` still performs its existing single replay first).
- **Pinned sessions never use fallback**: `service.chatTurn` rejects `executionPath: "fallback"` for pinned sessions with `INVALID_REQUEST`, and `auto` never switches for pinned sessions.
- **New `createChatFallback` facade** (`manager/src/fallback/chat-fallback.js`):
  - `status()` returns a safe, read-only DTO: `configured`, `available`, `at`, `reason`, `engines[]` (`engineId`, `configured`, `eligible`, `reasons`, `health`, `circuit`).
  - `available()` only true when configured and at least one engine is eligible.
  - `chat()` tags content-bearing events with `provider: "fallback:<engineId>"` so the UI and stored messages record the actual path.
- **Failover manager** exposes `onEngine(engineId)` before streaming so the facade can tag events mid-stream.
- **Snapshot** includes `fallback` (honest `unconfigured` state when no failover is supplied).
- **Chat UI**:
  - New control in the Chat toolbar: execution path selector (`自动（主通道失败后降级）` / `仅主通道` / `仅备用引擎`), persisted in the existing chat config map.
  - New execution strip above the toolbar: current execution path (live stream provider or last assistant message provider) and fallback status badge with engine detail.
  - Each assistant message with a `provider` shows an execution-path badge (`备用引擎 · <engine>` or the primary provider id).
  - Sending with `fallback` on a pinned session is blocked client-side with a notice.
  - Fallback status is never presented as available unless the snapshot says so.

## Files

| File | Change |
|---|---|
| `plugins/magpie-nest/manager/src/fallback/chat-fallback.js` | New — safe fallback status facade and chat delegation |
| `plugins/magpie-nest/manager/src/fallback/failover-manager.js` | Updated — `onEngine` callback |
| `plugins/magpie-nest/manager/src/magpie/chat-stream.js` | Updated — raw error event carries `retryable`/`indeterminate` (HTTP strips internal metadata) |
| `plugins/magpie-nest/manager/src/magpie-page/chat-service.js` | Updated — validates and sends `executionPath` |
| `plugins/magpie-nest/manager/src/server/http.js` | Updated — validates `executionPath` in `POST /api/chat` |
| `plugins/magpie-nest/manager/src/server/service.js` | Updated — fallback facade, snapshot `fallback`, auto/primary/fallback chatTurn logic |
| `plugins/magpie-nest/manager/src/server/plugin.js` | Updated — passes `fallback` to service |
| `plugins/magpie-nest/manager/src/index.js` | Updated — re-exports chat-fallback |
| `plugins/magpie-nest/manager/src/ui/view-model.js` | Updated — `describeFallbackStatus`, `describeExecutionPath` |
| `plugins/magpie-nest/manager/web/app.js` | Updated — path selector, execution strip, message path badges, request option |
| `plugins/magpie-nest/manager/web/styles.css` | Updated — execution strip styles |
| `plugins/magpie-nest/manager/test/stage6.5-chat-fallback-integration.test.mjs` | New — 9 tests |

## Honest limitations

- Fallback engines are not configured in the shipped plugin by default: `snapshot.fallback` reports `configured: false` and Chat falls back to the existing primary error.
- Web AI sites, real login state, and real browser/CDP execution remain **NOT VERIFIED**.
- No persistence: sessions remain in-memory.
