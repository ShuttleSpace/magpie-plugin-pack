# Stage 2 — Control Center UI & Host Integration

Date: 2026-12-20
Repository: `magpie-plugin-pack` (branch `local` @ `967da85d173bf5393de81a745ab6782ef8e0501a`)
Status: **PARTIAL — Host token security requirement is blocked by Magpie 0.1.6863 behavior**
Scope: Magpie custom Tab integration, read-only Control Center UI, Desktop/Web embedding checks. No Chat request/stream, browser download/install/launch, account mutation, dependency, lockfile, or existing HUD/Nest source change was made.

## Delivered scope

- Control Center is a private Magpie plugin package at `plugins/magpie-control-center/`.
- `package.json:30-50` declares the official fields used by Magpie: `magpie.page` (`title`, zh titles, `file: page/index.html`, `icon`, `service: {port: 3487, option: "port"}`), `magpie.permissions: ["providers:list"]`, and `magpie.options.port`. No invented manifest field, permission, API path, or Bridge method is used.
- `index.mjs:1` exports only `MagpieControlCenterPlugin`; `src/server/plugin.js:83-90` starts the loopback service and returns its service handle.
- Six page views are present in `web/index.html:29-34`: Overview, Providers (with Provider Detail), Chat, Browser Runtime, Activity, Settings. Stage 3+ controls are visibly disabled and labelled (`web/app.js:477-555`, `570-585`).
- Real read-only data only: `/api/snapshot` joins Magpie `GET /api/hello`, `/v1/models` (full), `/v1/magpie/accounts?models=1` through `AccountPinResolver`, and `/v1/magpie/quotas?kept=1`; `/api/session-route?session=…` is an on-demand read-only lookup. No mock data is substituted for live data.
- Stage 1 DTO/data-result semantics are preserved: `fresh`, `stale`, `unavailable`, `unknown`; independent quota windows; `on === true` only maps to Enabled; authentication evidence is explicitly Unknown; no total across quota windows is invented.
- No frontend code sends `X-Magpie-Account`, cookies, pins, tokens, or credentials; the gateway client (`src/server/upstream.js:82-130`) sends only `accept: application/json` to loopback and never forwards browser headers upstream.

## New modules and responsibilities

| File(s) | Responsibility |
|---|---|
| `package.json`, `index.mjs` | Magpie manifest and single plugin export |
| `page/index.html`, `page/boot.js`, `page/boot.css`, `page/icon.svg` | Bridge-only boot page: reads `window.magpie.ready/options/read("providers:list")` and `window.magpie.service`, then navigates to Desktop loopback or Web proxy URL; no inline script; handles invalid service URLs, non-loopback hosts and 5s timeout |
| `src/server/plugin.js` | Port validation, lifecycle, same-version EADDRINUSE probe/adopt, exit cleanup; avoids displacing an unrelated listener |
| `src/server/http.js` | Loopback-only HTTP server (`127.0.0.1`), strict Host/Origin checks, forbidden inbound credential headers, read-only GET/HEAD/OPTIONS routes, static allowlist, CSP, API JSON/SSE, max 8 SSE streams, heartbeat, graceful stop |
| `src/server/service.js` | Read-only service facade over `createMagpieClient`; caches last public DTOs so later failure yields `stale`, initial failure yields `unavailable`; public quota projection omits private pin |
| `src/server/upstream.js` | `MAGPIE_ADDR` loopback normalization, bounded/read-only Gateway JSON GET, strict `/v1/...` or `/api/...` path validation, timeouts, 8 MiB cap, redacted errors |
| `src/ui/transport-adapter.js` | Chooses Desktop loopback transport or Web token-proxy transport from the page location |
| `src/ui/view-model.js` | Read-only view models for Overview, Providers/detail, Quotas, Browser Runtime inventory (all engines Unknown/unverified), Activity redaction/bounds, Settings preferences, boot hash parser |
| `src/ui/controller.js` | Sequence-gated refresh controller with timeout, stale-on-failure state, subscription cleanup and shutdown |
| `web/index.html`, `web/app.js`, `web/styles.css`, `web/icon.svg` | Vanilla UI without third-party frameworks: six views, manual/auto refresh, accessible labels, status badges, search/filter, browser-runtime read-only inventory, bounded local preferences, Activity panel |
| `test/stage2-*.test.mjs` | 34 Stage 2 tests covering controller, HTTP/security, page boot contract, plugin manifest, UI view model, upstream client/service |
| `src/magpie-page/*`, `src/browser-runtime/contracts/*`, `src/magpie/*`, `src/config/*` | Existing Stage 1 shared contracts/transports; unchanged except reused by Stage 2 server/UI |

## Actual Host Integration call chain

1. Magpie loads `plugins/magpie-control-center/index.mjs` and calls its single export with plugin options.
2. `MagpieControlCenterPlugin` → `startControlCenterPlugin` resolves `options.port` (default 3487) → `createControlCenterServer` binds `127.0.0.1:<port>`.
3. The page manifest serves `page/index.html` under Magpie's sandboxed page policy. `page/boot.js` waits for the bridge, reads theme, optional port and provider catalogue metadata, then:
   - **Desktop:** navigates to `http://127.0.0.1:<port>/?source=magpie-page#boot=…` (loopback service);
   - **Magpie Web:** uses the bridge-provided `window.magpie.service` tokenized URL plus `?source=magpie-page#boot=…`.
4. The service UI calls `createPageTransport`:
   - Desktop → `createDesktopLoopbackTransport` → direct loopback `/api/...`;
   - Web → `createWebTokenProxyTransport` → `/_magpie/plugin/<page-token>/_magpie/service/api/...` on the Web origin. Magpie's `servePageService` proxies to the same loopback service after Host Origin/Cookie policy handling.
5. `http.js` → `createControlCenterService` → `createMagpieClient` (loopback `MAGPIE_ADDR` or `127.0.0.1:3425`) → read-only Magpie API endpoints listed above. `http.js:22-34` serves HTML with `default-src 'none'`, `connect-src 'self' http://127.0.0.1:<boundPort>`, no `unsafe-inline`, no eval. `page/index.html` remains under Magpie's boot CSP with `connect-src 'none'`; the boot page never fetches, it only navigates.
6. SSE `/api/events` returns `event: ready` with `retry: 5000` plus 15s heartbeat comments; the browser-side `ServiceClient` (`src/magpie-page/service-client.js`) handles SSE framing, Last-Event-ID reconnect and shutdown.

## Desktop live integration evidence

Environment: temporary Magpie 0.1.6863 desktop host/profile with this plugin loaded; local gateway `127.0.0.1:3425`; temp service on `127.0.0.1:3487`; no host source or global config was modified; temporary host processes were stopped after verification.

| Check | Observed |
|---|---|
| Plugin registration / host call chain | Magpie 0.1.6863 launched plugin host and exported single function started the loopback service on 3487 |
| Six navigation entries | Overview, Providers, Chat, Browser Runtime, Activity, Settings rendered in the real embedded Desktop page |
| Real DTOs | Overview/Providers/quota views used real Magpie gateway snapshot fields (`hello`, models, accounts, quotas); no mock data path |
| Providers / Provider Detail | Grouping, Enabled/Unknown mapping, Model Availability, Authentication Unknown, quota rows with read timestamps; no pin/token/cookie displayed |
| Chat / Browser Runtime | Chat skeleton has disabled Composer/Send and no network request; Browser Runtime lists engines as Unknown/unverified with no install/launch controls |
| Loopback service | `http.js` served static UI and `/api/snapshot`, `/api/events`, `/api/session-route`; CSP/Host/Origin checks observed in live requests |
| Reload/reconnect | Page reload and host restart were exercised against the same loopback contract; matching service adoption/lifecycle is also covered by unit tests |

## Web live integration evidence

Environment: temporary Magpie Web `0.1.6863` on `127.0.0.1:3491` with the plugin package; headless Chrome accessed the real Web page and iframe; tokens are redacted in this document.

| Check | Observed |
|---|---|
| Web boot | Boot page used bridge `window.magpie.service`; loaded service UI through Magpie token proxy path on port 3491 |
| Real DTOs and six views | The same six views rendered in the Web-embedded page with real gateway data; no error placeholder for normal snapshot |
| Web token proxy service | Proxy URL under `/_magpie/plugin/<redacted-token>/_magpie/service/` answered static/API requests; direct browser requests to the proxy without Host page token context are not used by our client |
| Web SSE | Proxy forwarded `/api/events` as `text/event-stream`; initial SSE chunk was `retry: 5000` + `event: ready`; CSP was rewritten by Magpie while preserving sandbox policy |
| Page reload | Chrome `Page.reload` reloaded the Magpie page; iframe again loaded Control Center; in the same Magpie process the token path was unchanged (see security blocker below) |
| Cleanup | Temporary Web plugin host, temp Chrome, and temporary Desktop processes were stopped; user's existing Magpie gateway process was not stopped |

## Security verification and Host blocker

What passed:

- Bad/absent page token or malformed service path is rejected by Host/token guard; our `createWebTokenProxyTransport` and `http.js` reject invalid tokens, traversal and cross-origin paths where they are authoritative.
- `http.js:146-160` requires loopback Host, allows no Origin or `"null"` (sandboxed page) or the exact loopback service origin/Wails origin, rejects Cookie/Authorization/Proxy-Authorization/X-Magpie-Account, and rejects request bodies.
- Origin alone is not treated as trust: a valid page token/path and transport prefix are still required; Web page requests need `Origin: null` at Magpie's proxy.
- Credential headers are never forwarded upstream (`upstream.js:101-105`), and errors are redacted (`upstream.js:133-139`); Activity has bounded redaction (`src/ui/view-model.js:351-392`).
- CSP is not loosened to make UI work: boot page keeps `connect-src 'none'`; served HTML allows only its own loopback service; `sandbox allow-scripts; frame-ancestors 'self'` policy is preserved by the Host proxy/security helper.

**Blocking Magpie Host limitation (not fixable in plugin):**

- Source read: `/tmp/magpie-6854/internal/gui/pluginpage.go:54-68` creates one process-wide random `pageSecret`; `pageToken(spec)` is deterministic `hex(HMAC-SHA256(pageSecret, spec))[:16]`.
- `/tmp/magpie-6854/internal/gui/pluginpage.go:369-394` (`servePluginPage`) validates only token equality against the current page/panel and serves the page/service path; it has **no token TTL/expiry, no one-time use, no issued-at/session ID binding, and no per-tab/nonce invalidation**. `/tmp/magpie-6854/internal/gui/pageservice.go:119-132` handles Host Origin/Cookie policy but does not add token lifetime/session checks.
- Live evidence on Magpie 0.1.6863: after reloading the page in the same process, the iframe token path was identical to the previous token; the old token still returned HTTP 200 for the service ping, and the new page continued using the same token. This confirms replay is possible within the process lifetime; restarting Magpie would rotate the secret, but there is no per-page expiry or cross-page isolation.
- Therefore Stage 2 requirements “校验 Token 的有效期、用途和页面会话关联；防止 Token 重放和跨页面复用” cannot be satisfied or truthfully tested inside this plugin. Our package does not construct or expose Host tokens and cannot patch `internal/gui`.
- **Minimal Host patch proposal (must be implemented in Magpie before claiming token security):** issue a fresh cryptographically random token for each page instance/load instead of deterministic per-spec HMAC; store server-side token metadata `{plugin, spec, pageInstanceId, issuedAt, expiresAt}`; validate expiry, purpose (`page-service` vs page asset), and page instance in `servePluginPage`/`servePageService`; invalidate the prior page token on reload/close/regeneration; and reset a session-bound token only through a documented Host bootstrap flow. Because sandboxed frames use opaque origins, an explicit Host-issued per-page session/nonce is needed; simply changing the CSP or client transport would not fix snapshot/replay.

## Known limitations and next-stage dependencies

- Stage 2 is **PARTIAL**, not PASS or PASS WITH BLOCKERS, because the Host token security requirement above is unmet (and was discovered only after live source/runtime verification). The UI/Host integration itself is implemented and exercised; token expiry/replay/cross-page protection remains a Magpie upstream blocker.
- No live Chat request/stream or vendor account authentication test was performed; Stage 3 Chat is disabled by design. `Browser Runtime` actions, downloads, installs, launches and account mutations are not implemented (Stages 4–5).
- Desktop and Web tests were executed with a temporary Host profile and real Magpie 0.1.6863, not by committing a Host patch; Go host tests were NOT RUN (no Go checkout in target repo).
- Root `npm test` did not finish within 180 s because of the pre-existing HUD pageservice hang/2 failures; see `STAGE2-TEST-REPORT.md`. This is not a new failure in this package; no HUD/Nest source was edited.
- No dependency installation, lockfile change, Git commit/push/PR/tag, or upstream modification was performed.
