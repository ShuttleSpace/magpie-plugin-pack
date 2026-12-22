# Stage 6.2 — Test Report (Web AI Browser Fallback Adapter)

Date: 2026-12-22 (rework)
Commands:
- `cd plugins/magpie-nest/manager && node --test test/stage6.2-web-ai-browser-adapter.test.mjs` → **5/5 PASS**
- `cd plugins/magpie-nest && npm test` → **530/530 PASS**
- `npm run smoke:nest` → **27/27 READY**

Tests cover: Stage 5 session navigation/expression calls, typed text/reasoning deltas and done, login-required refusal, failed submit (retryable pre-acceptance), invalid snapshot protocol error, cancellation best-effort stop + cancelled event, pre-aborted signal (no browser call), post-submit timeout (non-retryable, indeterminate), wrong-engine refusal before browser access, invalid session/site validation.

Not executed: real web AI site/login/profile, real CDP browser, Desktop/Web UI, Stage 6.5/6.6.
