# Stage 6.2 — Web AI Browser Fallback Adapter (Nest-native)

Status: **REWORKED 2026-12-22 per Owner correction (m16752)** — pending Owner Review.
Direction change: the earlier external-process/JSON-line adapter (OmniChat shell, gone) was rejected. The fallback capability is Nest's own browser automation of web AI pages — migrated interaction logic, not an embedded or copied OmniChat project.

## Files

- `manager/src/fallback/web-ai-site-profiles.js` — Nest-owned site profiles (chatgpt/claude/gemini/perplexity) with DOM selectors and page scripts (`loginCheck`, `submit`, `read`, `stop`), plus `createDomSiteProfile` for custom sites. No external project code; selectors are unverified descriptors.
- `manager/src/fallback/web-ai-browser-engine.js` — `createWebAiBrowserEngine({ engineId, browserSession, site, capabilities, models, pollIntervalMs, responseTimeoutMs, sleep, now })`. Uses the Stage 5 browser session handle (`navigate`/`evaluate` over CDP, browser runs in its own managed process). Explicit login check (`FALLBACK_LOGIN_REQUIRED`), prompt submit, snapshot polling with text/reasoning deltas, best-effort stop on cancel, typed Stage 3.1 events only. Navigation/pre-submit failure is retryable pre-acceptance; timeout/read/submit-outcome-unknown is non-retryable + indeterminate; logout never switches site.
- `manager/src/fallback/web-ai-browser-adapter.js` — `createWebAiBrowserAdapter(options)` factory with `engineId: "web-ai-browser"`, `isolation: "process"` (managed browser process).
- `manager/test/stage6.2-web-ai-browser-adapter.test.mjs` — 5 tests with an in-process fake Stage 5 session.
- Removed: `omnichat-adapter.js`, `process-client.js`, old stage 6.2 test (external process framing).

## Limits / NOT VERIFIED

- Real web AI sites (login/profile cookies, DOM selectors, streaming controls) NOT exercised; only a fake session/profile fixture.
- No Playwright library dependency; CDP capabilities come from the Stage 5 browser runtime.
- No chat route/UI wiring; failover integration is Stage 6.4.
