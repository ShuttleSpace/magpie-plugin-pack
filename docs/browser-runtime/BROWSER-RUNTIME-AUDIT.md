# Browser Runtime Audit — Stage 0

Status: **Stage 0 complete (audit only; no application source changed)**
Date: 2026-12-19
Target branch: `local` at `967da85d173bf5393de81a745ab6782ef8e0501a`

This audit records the current browser entry points in `omnichat-harness` and `hermes-web-clis`, the constraints in `magpie-plugin-pack`, and the planned separation between browser-site sessions and Magpie provider accounts. It does not claim browser-engine compatibility; that belongs to Stage 1+.

## 1. Repositories and baseline state

| Repository | Revision | State observed |
|---|---|---|
| `magpie-plugin-pack` (target) | `local` @ `967da85d` | Clean before these docs; workspaces are `plugins/*`; root and plugins have no `node_modules`; existing plugins declare zero third-party runtime dependencies |
| `omnichat-harness` | `main` @ `30b8b24` | Bun 1.3.13, Node v24.22.0; `packageManager` declares `bun@1.3.14`; no `node_modules`; Playwright `^1.44.0` declared (lock: 1.60.0) |
| `hermes-web-clis` | `main` @ `ee0f9bb` | Python CLI bundle only; no web UI files; MIT license |

The target repository has no browser engine, provider page automation, named browser profiles, or page-service implementation for the Control Center yet. Magpie is a host/plugin host, not a browser automation dependency.

## 2. OmniChat browser entry points

### 2.1 Launch and lifecycle

| Concern | Current implementation | Evidence |
|---|---|---|
| Browser launch | `BrowserPool.initialize()` launches Playwright `chromium` once; `getLaunchOptions()` defaults channel to `chrome` (CLI `--browser`, env `OMNI_BROWSER`, then `'chrome'`); headless unless `BROWSER_HEADLESS=false` | `omnichat-harness/packages/browser/src/BrowserPool.ts:37-58`, `packages/browser/src/StealthConfig.ts:60-86` |
| Server startup | `apps/server/src/index.ts` creates the singleton pool with `BROWSER_POOL_SIZE` (default 5), session path and encryption key, then eagerly calls `browserPool.initialize(ALL_PROVIDER_IDS)` before serving | `apps/server/src/index.ts:34-47` |
| Shutdown | SIGTERM/SIGINT calls `browserPool.shutdown()` and exits | `apps/server/src/index.ts:78-86` |
| Health loop | Pool checks every 2 minutes for `dead` contexts and re-initializes them | `packages/browser/src/BrowserPool.ts:157-169` |
| Health API | `GET /health` reports provider statuses and `browser: { running, contexts, statuses }` or `null` | `apps/server/src/routes/health.ts` |

### 2.2 Contexts, profiles, pages, sessions

- `ManagedBrowserContext` wraps one Playwright context per provider ID (`packages/browser/src/BrowserContext.ts:26-47`).
- `BrowserPoolOptions.maxContexts` exists (`BrowserPool.ts:8-13`) but is never checked or enforced.
- Context creation uses `browser.newContext(...)` with a random stealth profile (`USER_AGENTS`, viewports, timezones from `StealthConfig.ts:39-46`). There are **no named profiles**, no persistent profile directory, no profile locking, and no remote/CDP attach mode.
- One `activePage` is kept warm per context and returned by `getPage()` (`BrowserContext.ts:106-118`); `newPage()` creates an unpooled page. Provider requests are serialized per provider by `BaseProvider.acquireLock()` (`packages/providers/src/base/BaseProvider.ts:31-50,109-120`), but `newConversation()` and `healthCheck()` call `newPage()` without that lock (`BaseProvider.ts:122-133,161-175`).
- Session persistence is a single encrypted `storageState` file per provider: `<sessionStoragePath>/<providerId>.enc`, using AES-256-GCM with `iv:tag:data` hex (`BrowserContext.ts:42-46,154-166,211-244`). Key material is the configured string padded/truncated to 32 characters (`BrowserContext.ts:43`), not a KDF.
- `saveAllSessions()` runs on shutdown; `close()` also saves; `reset()` clears the saved file and creates a new profile. `clearSavedSession()` calls `require('fs')` inside an ESM/TypeScript module (`BrowserContext.ts:171-176`) and is a likely runtime failure point.
- No process ownership/PID file, no browser executable verification, no port allocation, no attach endpoint, and no multi-profile isolation exist in OmniChat. `scripts/session-init.ts` is an interactive terminal flow that opens a headed browser, waits for ENTER, and saves one encrypted `storageState` per provider (`omnichat-harness/scripts/session-init.ts:23-35,60-105`).

### 2.3 Provider page APIs and error surface

- Browser-backed providers: ChatGPT, Claude Web, Gemini, Perplexity (`packages/providers/src/*Provider.ts`). They extend `BaseProvider` and use Playwright `Page` directly.
- `BaseProvider` defines `ensureLoggedIn`, `submitPrompt`, `createNewConversation`, `navigateToConversation`, `detectRateLimit`, `ask`, `healthCheck`, `recover`, `reset` (`packages/providers/src/base/BaseProvider.ts:17-175`). It exposes no generic page/navigation/screenshot/table API to a UI.
- Login/readiness errors are provider-specific thrown errors (for example, a not-logged-in error directing the user to `session:init`); `initialize()` marks the provider `unavailable`, and `ask()` wraps `_ask` with 3 retries and exponential backoff (`BaseProvider.ts:75-90,109-120`; `packages/browser/src/HumanDelay.ts:60-80`).
- The current automation deliberately includes anti-detection behavior (`StealthConfig.ts:60-155`, including automation flags, `navigator.webdriver`, plugin/chrome shims, and randomized human delays in `HumanDelay.ts`). This is existing OmniChat behavior; the Control Center runtime must not copy or expand stealth/bypass behavior as a new feature.

### 2.4 Browser data and database gap

- SQLite schema has `providers`, `sessions`, `tasks`, `subtasks` (`packages/db/src/schema/index.ts`); no browser-profile table or page-session table was observed.
- Browser auth state is therefore filesystem-based (`data/sessions/*.enc`), not inspectable or selectable as named profiles. The Control Center must introduce profile metadata separately from Magpie's provider accounts and never write browser cookies into Magpie account/auth storage.

## 3. Hermes baseline and migration inventory

`hermes-web-clis` is a Python CLI/tool repository, not a web application. It contains **no HTML, CSS, JS/TSX/Vue UI files** and therefore no existing Channels, Chat, Running Tasks, Memory, Logs, or Tasks Settings pages to migrate. Those Control Center views are greenfield.

What exists and can be used as reference only:

| Component | Contract observed | Relevance / boundary |
|---|---|---|
| `scripts/page_server.py` (610 lines) | Per-platform local HTTP server (`--platform`, `--port`, optional `--headed`), daemonized with a PID file; persistent Chromium via Playwright `launch_persistent_context(profile_dir, ...)`; endpoints `/health`, `/query`, `/query/new`, `/status` | Shows the value of a persistent profile and an explicit service health/error surface. It uses headed persistent contexts and anti-detection flags; it is not a multi-profile Control Center service and is not reused as a dependency |
| `scripts/cdp_server.py` (149 lines) | Manages Chrome with remote debugging on port 9223; profile at `~/.hermes/chrome-cdp-profile/profile`, PID at `server.pid`; `start/stop/status/login/restart` | Shows process/PID/health considerations; uses a single fixed profile and fixed CDP port, which must not be copied as-is |
| `scripts/capture_ff_session.py`, `verify_account.py` | Browser-cookie/session capture and account verification helpers | Reference only for session lifecycle pitfalls; cookies must never cross into Magpie's provider credentials |
| CLI HTTP/HTTP2 implementations | Direct HTTP paths for some providers | Outside the browser-runtime scope; not a source of browser-engine code |

License: MIT (Copyright 2026 lesterppo). No source code was copied into the target repository. Reference-only; if any code is later adapted, record it in `RELEASE-AND-LICENSE-MATRIX.md` and `PATCH_MANIFEST.md`.

## 4. Target repository constraints relevant to browser runtime

- `AGENTS.md` requires zero third-party runtime dependencies for `plugins/magpie-nest` and `plugins/magpie-hud`; root workspaces are `plugins/*`. A browser runtime with Playwright must not silently add dependencies to those plugins; Stage 1 must decide an isolated workspace/package and record it in the manifest.
- Magpie's page sandbox has `connect-src 'none'`, no storage, no cookies, and no direct access to Magpie `/api` (`internal/gui/pluginpage.go:31-40,251-273`). Browser automation and gateway calls must run in the plugin's host page service, never in the page iframe.
- Browser website sessions are a separate domain from Magpie provider accounts and from chat conversations. The spec's three-domain rule remains: (1) Magpie provider auth via gateway and optional `X-Magpie-Account`; (2) opaque chat `X-Magpie-Session`; (3) browser profile cookies/storage in a managed profile. Never copy cookies/tokens between domains.

## 5. Data-flow diagram (planned, Stage 0 verification)

```text
Control Center page (sandboxed iframe; bridge only; no network)
        |
        |  magpie.ready / options / read("providers:list")
        v
Magpie window bridge + plugin page service manifest (host service on 127.0.0.1)
        |
        |  MAGPIE_ADDR (no hard-coded port, no auth-file reads)
        v
Magpie Gateway
  GET  /api/hello
  GET  /v1/models
  GET  /v1/magpie/accounts?models=1
  GET  /v1/magpie/quotas?kept=1
  GET  /v1/magpie/route?session=...
  POST /v1/chat/completions (stream; optional X-Magpie-Account only on explicit pin)
        |
        v
Magpie-managed provider accounts (OAuth/API key/plugin sign-in; never exported)

Separate browser runtime service (future stages)
        |
        +--> Playwright Chromium/Chrome  |  Lightpanda  |  Obscura
        +--> named website profiles (cookies/storage isolated)
```

The browser runtime does **not** supply credentials to Magpie's providers and is not on the chat data path in v1.

## 6. Planned touch list for later stages (not modified in Stage 0)

No source files were changed in Stage 0. Planned areas to identify under the new plugin/package in Stage 1:

- `docs/browser-runtime/` — this audit set and later implementation evidence.
- New page manifest + static bootstrap page (must follow verified `magpie.page` / `magpie.page.service` fields; no invented fields).
- Page service process (loopback only, lifecycle/shutdown, health/error contract, gateway client, no secrets read).
- Browser runtime module and named-profile store (engine adapters, profile lock/ownership, session isolation, cleanup).
- Tests for gateway pin semantics, page-service proxy/origin/streaming, profile isolation, process ownership, installer/license checks.
- Root/plugin documentation and test runner integration, subject to repository ownership rules and `PATCH_MANIFEST.md`.

Exact file/function paths are intentionally not invented before Stage 1 selects the plugin layout.

## 7. Unknowns and limits of this audit

- No OmniChat browser providers were launched against live vendor sites in Stage 0; no login, cookies, or accounts were touched.
- No Lightpanda or Obscura compatibility test was run. Their availability and version pin are unknown until Stage 1.
- Magpie Web proxy and desktop page rendering were source-verified, not visually exercised. The live process was the desktop Magpie GUI (`magpie gui`, version 0.1.6758); its gateway HTTP port returned 404 for `/api/plugin-pages` and `/api/plugins`, which are not exposed on that port, not evidence that the page contract is absent.
- Existing baseline test failures in `magpie-plugin-pack` are recorded in `BASELINE-TEST-RESULTS.md`; they are pre-existing and unrelated to Stage 0.
