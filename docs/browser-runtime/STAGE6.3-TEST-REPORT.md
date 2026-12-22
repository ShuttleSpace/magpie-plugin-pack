# Stage 6.3 — Test Report (Universal Web AI Browser Fallback Adapter)

Date: 2026-12-22 (rework)
Commands:
- `node --test test/stage6.3-web-ai-universal-adapter.test.mjs` → **2/2 PASS**
- `cd plugins/magpie-nest && npm test` → **530/530 PASS**
- `npm run smoke:nest` → **27/27 READY**

Tests cover: missing site profile refusal, explicit profile over Stage 5 browser session with typed text deltas/done, wrong-engine refusal, pre-aborted cancellation.

Not executed: real site profile/browser login, Desktop/Web UI, Stage 6.5/6.6.
