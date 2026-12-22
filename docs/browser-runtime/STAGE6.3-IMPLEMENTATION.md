# Stage 6.3 — Universal Web AI Browser Fallback Adapter (Nest-native)

Status: **REWORKED 2026-12-22 per Owner correction (m16752)** — pending Owner Review.
The external-process Universal Web API shell was removed. This adapter reuses the Nest web AI browser engine over a **caller-supplied site profile**, so the universal page-interaction capability is migrated into Nest rather than copying the external project.

## Files

- `manager/src/fallback/web-ai-universal-adapter.js` — `createWebAiUniversalAdapter({ browserSession, site, capabilities, ... })`; requires an explicit site profile (object; otherwise `INVALID_CONTRACT`), `engineId: "web-ai-universal"`, `isolation: "process"`.
- `manager/test/stage6.3-web-ai-universal-adapter.test.mjs` — 2 tests (explicit profile + session-driven stream; wrong-engine refusal + pre-abort cancel).
- Removed: `universal-web-api-adapter.js`, old stage 6.3 test.
- Contract update: `FALLBACK_ENGINE_IDS = ["web-ai-browser", "web-ai-universal"]`; `FALLBACK_LOGIN_REQUIRED` error code added; Stage 6.1 test IDs updated.

## Limits / NOT VERIFIED

- No real universal site profile validated; caller must supply selectors/scripts.
- No chat route/UI wiring; health/failover are Stage 6.4.
