# Nest Control Center UI & Bridge Implementation

Date: 2026-12-20
Scope: `plugins/magpie-control-center` service page (`web/`), page boot branding (`page/`), and page-side bridge (`src/ui/nest-bridge.js`).

## What changed

- Replaced the Control Center service page with the supplied Nest Control Center design direction: dark sidebar, local `鹊巢 / Nest` brand, exact upstream icon copied from `plugins/magpie-nest/icon.svg`, sticky topbar, and six views: 总览 (Overview), Providers, Chat, Browser Runtime, 活动记录 (Activity), 设置 (Settings).
- Added a typed page-side `NestBridge` (`src/ui/nest-bridge.js`) that wraps the existing transports, snapshot controller and ViewModel builders. It does not call providers, accounts or quotas directly; it only maps the existing service snapshot and local page preferences.
- Wired page actions to real bridge methods:
  - manual refresh, auto-refresh selector, connection/result banners, provider search/filter, provider detail modal;
  - provider/account summaries from the cached snapshot;
  - local activity log with credential redaction and clear action;
  - local page preferences (theme, compact density, refresh interval) through the approved settings bridge;
  - Chat and Browser Runtime controls stay visibly gated/disabled for Stage 3+.
- Replaced demo/preview content with live-bound rendering; removed inline style/event handlers and all external URLs to satisfy the page CSP.
- Updated `page/index.html` title/heading and copied the upstream Nest icon to `page/icon.svg` and `web/icon.svg`; `package.json` manifest title/description/icon now identify Nest.

## Bridge surface

`createNestBridge({ transport, storage, now })` exposes `initialize`, `dispose`, `refresh`, `getState`, `on`, stage-locked Chat/Browser methods, and:

- `system.getStatus()`
- `providers.list()` / `providers.get(providerId)`
- `accounts.list(providerId)` / `accounts.get(accountRef)`
- `models.list(providerRef, accountRef)`
- `quotas.list(accountRef)`
- `activity.list({ kind, level })` / `getActivity()` / `clearActivity()` / `logActivity(level, kind, message)`
- `settings.get()` / `settings.update(patch)`
- `startEvents()` for the existing read-only SSE route

Read data methods return `{ data, freshness, source, warnings }`. Freshness is derived from snapshot provenance and becomes `stale` when the snapshot controller is stale after a failed refresh. Authentication remains unknown without independent evidence; credentials are never exposed to the page. Locked Chat/Browser mutating methods reject with `STAGE_LOCKED`; their list methods report unavailable/unknown honestly.

## Security and honesty constraints

- Desktop and Web transports remain separate: `createPageTransport()` uses the existing Host bridge/transport selection and never falls back to loopback.
- No direct network calls from the page; `fetch`, SSE, WebSocket usage stays in existing transport modules.
- Chat sending/streaming and browser engine install/start/remove remain disabled and return `STAGE_LOCKED`.
- Live Desktop/Web visual QA for the redesigned UI was **NOT RUN** in this environment; existing page/HTTP security tests, new bridge/static-CSP tests, and a local headless Chrome mock render pass.
- Live UI/DOM rendering against a real Magpie Host is still required before marking the visual redesign PASS.

## Key files

- `plugins/magpie-control-center/web/index.html`
- `plugins/magpie-control-center/web/app.js`
- `plugins/magpie-control-center/web/styles.css`
- `plugins/magpie-control-center/web/icon.svg`
- `plugins/magpie-control-center/page/index.html`
- `plugins/magpie-control-center/page/icon.svg`
- `plugins/magpie-control-center/src/ui/nest-bridge.js`
- `plugins/magpie-control-center/package.json`
- `plugins/magpie-control-center/test/stage2-nest-bridge.test.mjs`
