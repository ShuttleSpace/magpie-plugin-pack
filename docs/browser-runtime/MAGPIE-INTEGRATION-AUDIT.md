# Magpie Integration Audit — Stage 0

Status: **Stage 0 complete (read-only audit; no upstream or target source modified)**
Date: 2026-12-19
Target Magpie version: `0.1.6758` (running desktop GUI `/Applications/magpie.app/Contents/MacOS/magpie gui`; live gateway at `http://127.0.0.1:3425`).
Source reference: `yetone/magpie` tag `v0.1.6758` (fetched 2026-12-19; page/GUI files hash-verified against the tag copy in `/tmp/magpie-page-6758`).

Scope of verification:

- **Live HTTP verification** on the local desktop Magpie gateway: `/api/hello`, `/v1/models`, `/v1/magpie/accounts?models=1`, `/v1/magpie/quotas?kept=1`, `/v1/magpie/route?session=...&wait=0`, and error-path calls to `/v1/chat/completions` with an unknown model and an unknown account pin. No successful vendor chat request was sent and no vendor quota was spent.
- **Source verification** at tag `v0.1.6758`: gateway account listing/pinning, session route, page-service/manifest/bridge code, and upstream tests. Upstream Go tests were inspected, not executed.
- **Not verified in Stage 0**: actual page iframe rendering in desktop or Magpie Web, successful Chat SSE stream through a real vendor, live pin-to-off/resting/mismatch requests (avoided to prevent vendor calls), and `MAGPIE_ADDR` injection inside a live plugin host. These remain explicit Stage 1 checks.

## 1. Provider data interface

### 1.1 Discovery and live shapes

| Endpoint | Live result | Observed contract |
|---|---|---|
| `GET /api/hello` | 200 JSON | `{"name":"magpie","version":"0.1.6758"}`; exactly `name` and `version` |
| `GET /v1/models` | 200 JSON | `{ "data": [modelRow, ...] }`; 740 rows on this machine. Observed row keys: `context_length`, `context_window`, `created`, `created_at`, `display_name`, `free`, `id`, `magpie_label`, `max_context_window`, `max_input_tokens`, `max_output_tokens`, `modalities`, `native_endpoints`, `object`, `owned_by`, `pricing`, `rate`, `rateWas`, `reasoning`, `reasoning_levels`, `service_tiers`, `supported_parameters`, `supported_reasoning_levels`, `tool_call`, `type` |
| `GET /v1/magpie/accounts?models=1` | 200 JSON | `{ "object": "list", "data": [listedAccount, ...] }`; 23 rows on this machine (all `on:true`; kinds `key` and `account`; all 23 had a `models` array of strings) |
| `GET /v1/magpie/quotas?kept=1` | 200 JSON | `{ "object": "list", "data": [quotaRow, ...] }`; 23 rows. 10 rows had an `error`; 14 rows had empty `windows`; `readAt` present on 10 rows and `lastServedAt` on 9 rows (both strings when present) |
| `GET /v1/magpie/route?session=stage0-audit-nonexistent&wait=0` | 200 JSON | `{ "route": null, "seq": 0, "session": "stage0-audit-nonexistent" }`; public route response has only `route`, `seq`, `session` |

Live JSON shapes as of the test above; do not expose account `label`, `user`, `pin`, or raw quota errors in logs/reports. The actual local rows contained personal identifiers; no such values are reproduced here.

### 1.2 `/v1/magpie/accounts` source semantics

Authoritative source: `yetone/magpie` `internal/gateway/accounts_list.go` at tag `v0.1.6758`.

- `AccountsPath = provider.RemoteAccountsPath` (`accounts_list.go:25`), with the endpoint contract documented at `accounts_list.go:12-24`.
- `listedAccount` JSON fields (`accounts_list.go:27-58`):
  - `provider`, optional `providerName`
  - `id`: stable account id or key fingerprint (`KeyID`, a hash, never the raw key)
  - `pin`: `"<provider>/<id>"`, the value accepted by `X-Magpie-Account`
  - `kind`: `"account"` or `"key"`
  - `label`: display label (may be email/login/name; PII)
  - optional `user`, optional `plan`
  - `on`: whether routing may send to it (provider on and account/key on); **one that is off is still reachable by a pin** (`accounts_list.go:41-43`, `pinOff` behavior)
  - `models`: present with `?models`; see the discrepancy note below
- `?models=1|true|yes` enables models; `?models=full` returns model row objects (`accounts_list.go:74-77, 93-108`); `?provider=<id>` filters providers (`accounts_list.go:74-86`). Invalid/none simply omits models.
- Visibility/security: `accountsList` allows local requests or shared-LAN requests with the appropriate gateway credential, then applies `scopeQuotas` (`accounts_list.go:60-73, 118-121`). A key held to some accounts/models sees only its allowed scope; a key kept from quotas does not get this list.
- `on` is computed as `accountsOnNow` for accounts and `keysOn && !p.Off` for keys (`accounts_list.go:110-128, 178-191`).
- **No account authentication health field exists.** Across all live rows there was no `valid`, `expired`, `authenticated`, `healthy`, or `status` field; source likewise only carries identifiers/metadata/enabled state. `on:true` means “enabled for routing,” not “credentials verified.” UI must display enabled state and an honest “auth unverified” state unless a separate authoritative check exists.
- **Models shape discrepancy (important):** the source comment at `accounts_list.go:44-48` says model ids are sent as `"<provider>/<id>"`, but the implementation at `accounts_list.go:129-146` appends `m.ID` for `?models=1` (no provider prefix; live sample confirmed bare model IDs), while `?models=full` returns full row objects built with `p.ID+"/"+m.ID` (`accounts_list.go:101-106,136-137`). Consumers must treat `?models=1` strings as model IDs scoped by the account's `provider`, and only rely on row `id` formatting for `?models=full`. Do not concatenate prefixes blindly.

### 1.3 `/v1/magpie/quotas?kept=1` source/live semantics

Observed row fields (union across rows): `alias`, `balance`, `error`, `kind`, `last`, `lastServedAt`, `name`, `pin`, `plan`, `provider`, `readAt`, `until`, `user`, `windows`.

Observed window fields: `amount`, `aside`, `display`, `free`, `holds`, `holdsWhy`, `limit`, `name`, `outlasts`, `remaining`, `resetsAt`, `runsOut`, `runsOutAt`, `unit`, `used`. A window may be empty; `error` is a string on failed rows; timestamps are strings when present.

Contract rules for the Control Center:

- Use `GET /v1/magpie/quotas?kept=1` for passive display; do not poll the gateway continuously from the UI and do not send a pin to test an account. This is the cached/kept view; missing timestamps or `windows` do not mean “no quota/healthy.”
- Do not invent a top-level `asOf`: none was observed. Use per-row `readAt`/`lastServedAt` when present and mark unknown otherwise.
- Quota `error` is a quota snapshot error (for example sign-in expired or vendor quota fetch failure), not a generalized account-auth/status API. Display it with the row and timestamp, not as a hard login verdict for all uses.
- Scope rules same family as accounts listing (`scopeQuotas`): respect what the current caller is allowed to see.

### 1.4 Provider/model grouping rule

Use the returned metadata, not guesses: account row `provider` is authoritative for account ownership; model rows provide `owned_by` and an `id` (live sample uses `<provider>/<model>` such as `auto/step-5`). Merge with `providers:list` (IDs/names/logos only) via the page bridge. Where a model/account row lacks a field, show unknown instead of inventing it. Account `models` (`?models=1`) can be mapped to model rows by provider + bare ID; `?models=full` rows use full `<provider>/<id>` ids.

## 2. Gateway account pin mechanism (`X-Magpie-Account`)

### 2.1 Header and entry point

- Constant: `AccountHeader = "X-Magpie-Account"` (`internal/gateway/gateway.go:14085`); contract comment at `gateway.go:14077-14084`.
- Gateway reads and trims the header at request handling: `gateway.go:4669`; an empty value means unpinned Auto routing.
- Authoritative matching function: `pinTo` in `internal/gateway/fallback.go:6413-6517`; called at `gateway.go:4670-4682` before other routing candidate selection.
- The header is stripped/not sent upstream: contract comment `gateway.go:14084` (“It goes no further than magpie”); upstream test `pinned_account_test.go:58-75` asserts it is absent upstream.
- `X-Magpie-Session` is a different opaque conversation/session header (`SessionHeader` at `gateway.go:14075`; reading at `gateway.go:14087-14093`), not an account selector and not authentication.

### 2.2 Accepted pin forms and matching

From `pinTo` and helpers (`fallback.go:6413-6517`, `accounts_list.go:193-264`):

1. Listed stable pin `"<provider>/<id>"` or bare stable `id` (accounts and keys; `pinTargets`/`pinnedBy`).
2. Signed-in account user/login name, or key name, or its routing-trace id; matching is case-insensitive for names (`strings.EqualFold`) and also checks the raw header as written.
3. A non-ASCII value is sent percent-encoded (for example `encodeURIComponent`); `pinnedName` (`fallback.go:6524-6531`) decodes valid UTF-8 percent encoding and trims whitespace. Invalid/incomplete encoding is treated as the written string.
4. The pin must match a candidate for the requested model/provider plan. It does not route across providers or fall back to another account if the named one cannot serve or fails.

### 2.3 No-fallback and failure behavior

`pinTo` filters the planned candidates to the matching account/key and returns an error instead of trying another account when none is usable (`fallback.go:6450-6517`). Upstream tests `internal/gateway/accounts_list_test.go:148-206`, `pinned_account_test.go:86-191` cover listed-id pins, refusal propagation (vendor `401` returned, next key not asked), local model-list rejection without vendor call, unknown pins, resting pins, and percent-encoded names.

Observed/derived error contract when pinned:

| Condition | Gateway result | Destination / vendor call |
|---|---|---|
| Matching candidate available | Proceed with only that candidate; vendor response returned as-is | Only matching account/key; no fallback on vendor error |
| Unknown account name/id | `404` JSON error mentioning `X-Magpie-Account: no account "<want>" serves this model; its accounts are ...` (list filtered by caller scope) | No vendor call; live unknown-pin probe on a real model confirmed 404 JSON with `X-Magpie-Account` and account-list wording |
| Pin is an account offline / provider plan lacks model (`pl.left`) | `400` when account's own Magpie model list excludes model (message points to Providers → account Models / `magpie provider account-models`) or plan does not list model | No vendor call for local model-list rejection (upstream test `pinned_account_test.go:86-107`) |
| Pinned account resting | `429` with `rests until <RFC3339> (<why>); no other account is tried in its place` | No vendor call; no fallback (test `pinned_account_test.go:126-156`) |
| Pinned account capped | `429` cap error + `no other account is tried in its place` | No fallback |
| Held gateway key not allowed that account | `403` or `404` depending visibility/use (`pinScopeOf`; `notFound` hides unusable/untold accounts) | No vendor call |
| Account/key turned off (`on:false`) | For local/desktop caller (`!keyHeld && !accHeld`, `offOK=true`): `pinOff` finds it and sends the request to it alone if model list permits; for a held key with limits: `403` “is turned off in magpie, and a gateway key held to limits doesn't send to an account that is off” | Local off-account pin **may contact the vendor**; UI must not assume `on:false` blocks sending. Verify enabled state before explicit user pin |
| Model/account model mismatch | `400` `AccountHeader: account's plan doesn't list <model>` or local-list message | No vendor call for local-list rejection; do not rely on vendor refusal |
| `?`/unknown header empty | No pin; normal Auto routing | Normal routing |

Status codes are as implemented at `fallback.go:6471-6517`; message text is source-verified and partially live-verified (unknown pin/model), not all live-tested. `pinOff` is at `accounts_list.go:266-325` and `fallback.go:6504-6515`. The `offOK` flag at gateway call site `gateway.go:4675` is `!keyHeld && !accHeld`; a held key/account cannot use an off account.

`pinScopeOf` (`internal/gateway/pin_scope.go:11-95`) prevents leaking account labels/emails to held callers: callers may be told only accounts they may see; an account they may not use is answered as not found. UI/security rule: never send raw pins to logs/frontend storage; resolve server-side and keep short-lived. For default Auto chat, send no header.

### 2.4 Route/session trace visibility

- Public `/v1/magpie/route?session=...` response only exposes `route`, `seq`, `session` (live nonexistent-session probe returned those keys only); it does not expose a `pinned`/account field in that response.
- Internal routing trace has `Pinned: pinnedName(pin)` (`gateway.go:4739`) and internal `Pinned` route state, but this is not a public Chat/route contract field to rely on in the Control Center.
- `X-Magpie-Session` behavior: `sessionOf` reads the first non-empty session header (including `X-Magpie-Session`) and truncates to 128 characters (`gateway.go:14075,14087-14093`). It can be used to make conversation affinity/session identity opaque; it is not pinning and not auth. Do not put account pins in `X-Magpie-Session`.

## 3. Page Service and plugin manifest contract

### 3.1 Manifest fields verified at tag `v0.1.6758`

`internal/plugin/page.go`:

- `magpie.page` (`Window`, lines 35-57, 139-180): `title`, `titles` (language map), `icon`, `file` (`.html` inside plugin folder), `replaces` (built-in pages: `sessions`, `library`, `routing`, `usage`), `service`, `keepAlive`.
- `magpie.page.service` (`ServiceSpec`, lines 59-65): `{"port": 3477, "option": "port"}`. `port` is the loopback port; `option` names a plugin option that can move it.
- `magpie.permissions` (`PageReads`, line 101): allowed page reads are `usage:summary`, `usage:day`, `providers:list`. For the Control Center default view we need only `providers:list`.
- `magpie.actions` (`ActionSpec` lines 77-97): optional; each item opens the plugin page and tells it `{id, provider|agent}`, max 8, id `[a-z0-9][a-z0-9-]{0,39}`, menu only `provider` or `agent`. Not required for the Stage 0 baseline; no deep link or navigation contract is invented here.
- `magpie.options`: plugin options (page-chat uses `{"port":3477}`); options API enforces size/rate limits (`pluginpage.go:688-743`).

The static page is served under `/_magpie/plugin/<per-run token>/<file>` (`pluginpage.go:35-44,516`). The token is generated at Magpie start; do not hardcode it.

### 3.2 Security model

- Page iframe policy (`internal/gui/pluginpage.go:251-273`): `sandbox allow-scripts`, `default-src 'none'`, own-file scripts/styles/images/fonts/media only, `connect-src 'none'`, no frames/workers/objects/forms/base, `frame-ancestors 'self'`. It has no network access, no cookies/storage, and no `/api` access (`pluginpage.go:31-40`).
- The bridge (`internal/gui/pagebridge.js`) provides `magpie.ready` (theme/context/service/visible), `magpie.options.get/set`, `magpie.read(name,params)` only for declared `magpie.permissions`, `magpie.onVisibility`, `magpie.busy`, `magpie.openPlugin`, `magpie.onAction`. `magpie.read("providers:list")` returns only `{id,name,icon?}` from `provider.All()` (`pluginpage.go:765-791`); it contains no keys, accounts, tokens, or addresses.
- **Crucial consequence:** the static page cannot `fetch` the gateway or even probe its own service. The plugin boot page must navigate its own frame to its local service (as page-chat does: `location.replace(serviceUrl)`); the service then serves the application page that can call `fetch`/SSE on its own origin. Do not add network calls or bridge API calls that are not in `pagebridge.js`.

### 3.3 Desktop vs Magpie Web service behavior

| Aspect | Desktop (`magpie gui`) | Magpie Web |
|---|---|---|
| Page access to service | Direct `http://127.0.0.1:<port>/` from the frame; port comes from plugin option/default | Bridge `magpie.service` gives an absolute relative proxy URL under the page's token; page navigates there |
| Proxy | None; service runs on loopback only and must validate Host/Origin itself | Magpie proxies `/_magpie/plugin/<token>/_magpie/service/...` to `127.0.0.1:<port>` (`pageservice.go:119-205`) |
| Origin check | Service should enforce loopback DNS-rebinding protection; page frame Origin is `null` | Proxy rejects any `Origin` that is present and not exactly `null` with 403; cookies stripped; Set-Cookie removed; service CSP `'self'` rewritten for the proxy root; page gets sandbox CSP + `frame-ancestors 'self'`; `Referrer-Policy: no-referrer`; SSE streams unbuffered; gateway's own port refused (`servicePort` gates `gateway.Port()`) |
| Frame CSP | `pageframed.go` checks service root CSP `frame-ancestors`; desktop window origin is `wails://localhost` (macOS/Linux; `http://wails.localhost` Windows); `frame-ancestors *` is refused in WKWebView; no CSP/frame-ancestors means nothing said | Proxy adds `sandbox allow-scripts; frame-ancestors 'self'` |
| 502 behavior | Service itself decides when down | Root GET returns 502 HTML with 2s auto-refresh “The plugin's service isn't answering yet. Trying again…”; other routes 502 “the plugin's service isn't answering” |

Source: `internal/gui/pageservice.go:17-45,95-205`; `internal/gui/pageframed.go:17-42`; `internal/gui/pluginpage.go:520-545`.

The live process in this audit was desktop `magpie gui` version 0.1.6758. `/api/plugin-pages` and `/api/plugins` returned 404 on the gateway HTTP port (3425); those window APIs are not exposed on that port, so this is not evidence that page support is missing. Page rendering/proxy behavior was not visually tested in Stage 0.

### 3.4 Reference decision: `@magpie-community/page-chat`

Reference-only source: `magpie-community/plugins` `packages/chat`, package `@magpie-community/page-chat` `0.1.23`, MIT, commit `dd6efab30a595f4cf5568eafca3efc7f0450e951` (2026-12-18). It was not installed in the live Magpie plugin directory; npm did not resolve `@magpie-community/page-chat` as a public package.

Decision: **do not reuse page-chat as a dependency, server, or code copy.** Its scope includes MCP/tool execution, attachments, conversation history, its own token/CORS server, and reads Magpie settings/caller-key secret files; those violate the v1 constraints (Chat inside Control Center, tools disabled, no duplicate history, no secret-file reads). Use only verified reference patterns:

- Static boot page navigates to `magpie.service` on Magpie Web, otherwise to `http://127.0.0.1:<option port>/` on loopback; avoids probing because `connect-src 'none'` blocks it.
- Read `magpie.ready` for theme tokens and `magpie.options.get()` for port/key configuration.
- Handle SSE incrementally and abort/cancel cleanly; show honest service-not-running state instead of hanging.
- Manifest shape confirms `magpie.page.service {port, option}` and `magpie.permissions:["providers:list"]`.

Any later adaptation of MIT code must be logged in `RELEASE-AND-LICENSE-MATRIX.md` and `PATCH_MANIFEST.md`.

## 4. Chat gateway contract for future implementation

Verified in Stage 0:

- Chat endpoint path: `POST /v1/chat/completions` (OpenAI-compatible; model + messages, streaming expected by spec). Unknown model probe returned HTTP `404` JSON with `error.type = "not_found_error"` before any vendor call. Unknown pin probe returned HTTP `404` JSON error mentioning `X-Magpie-Account` and available accounts (scoped) before any vendor call.
- Default Auto mode sends no `X-Magpie-Account`. Explicit pin sends the server-resolved pin header only; never send pins for Auto, never show raw pins in frontend state/localStorage/history/logs.
- No tool execution in v1: do not send tool definitions/tool choice to the gateway; render tool-related model capability as informational only.
- Stream protocol: source contract uses SSE `data:` JSON chunks and terminates with `[DONE]` (page-chat reference parser was inspected; this is not a live successful chat verification). Implementation must handle chunk boundaries, partial UTF-8, malformed JSON, `[DONE]`, abort/cancel, and upstream error JSON before/inside stream.
- `MAGPIE_ADDR` is the host-provided gateway base address contract; do not hardcode port 3425 or scan ports. Live Stage 0 calls used `127.0.0.1:3425` directly for auditing only. The page service should use `MAGPIE_ADDR` from the plugin host; injection in an actual plugin host run was not verified in Stage 0.
- No secrets are read by the new service: no `logins.json`, `providers.json`, `caller-keys.json`, `plugin-auth.json`, or `.env`. Reuse Magpie auth only by calling the gateway with local loopback/shared auth as documented, not by reading secret files.

## 5. Stage 0 audit conclusions

**Confirmed:**

1. Live Magpie `0.1.6758` exposes `/api/hello`, `/v1/models` (740), `/v1/magpie/accounts?models=1` (23), `/v1/magpie/quotas?kept=1` (23), and `/v1/magpie/route`.
2. Account `on` means routable/enabled, not authenticated; accounts have no auth-health field. Quotas are cached snapshots with optional `readAt`/`lastServedAt`, no top-level `asOf`.
3. Pin header `X-Magpie-Account` selects only the named account/key; no fallback to another account on failure; unknown/resting/capped/model-mismatch errors are defined in source and partially live-verified. Off accounts are reachable by local pins (with vendor-call risk), blocked for held keys.
4. Page manifests and page-service security model are verified from tag source; page iframe cannot access the network, so the page must navigate to its own host service; Web uses the tokenized Magpie proxy, desktop uses loopback directly.
5. Page-chat is not reused; only reference patterns are kept.

**Unknown / not verified (Stage 1 gates):**

- Live successful chat stream and actual `X-Magpie-Account` on/off/resting/model-mismatch requests (avoided to prevent vendor charges/side effects).
- Page-service iframe rendering and proxy in a live Magpie Web/desktop plugin run; `MAGPIE_ADDR` environment injection in host service.
- Exact quota source fields beyond live shape/spec (quota Go handler not fetched; live live response is the baseline evidence).
- Lightpanda/Obscura compatibility and Playwright version pin (Stage 1+).
