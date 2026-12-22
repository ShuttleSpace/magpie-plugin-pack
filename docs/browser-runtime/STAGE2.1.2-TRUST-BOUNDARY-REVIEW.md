# Stage 2.1.2 — Desktop/Web Trust-Boundary Review

Date: 2026-12-20
Status: **REVIEW RECORDED — owner disposition required; Step 4 integration is NO-GO while findings remain unresolved. Stage 2.1 stays OWNER REVIEW; Stage 2 stays PARTIAL; Stage 3 stays BLOCKED.**
Scope: read-only trust-boundary review required by Step 2 of `STAGE2.1.2-OWNER-REVIEW.md`. No Host patch, Control Center source, test, dependency, lockfile or runtime configuration was changed by this review.

## 1. Reviewed inputs

| Input | Value |
|---|---|
| Frozen Host patch | `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch` |
| Patch SHA-256 | `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f` |
| Base Magpie source | 0.1.6863, commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f` |
| Host source reviewed | exact extracted base plus the frozen patch, `/tmp/magpie-6863` (`internal/gui/pagesession.go`, `pageservice.go`, `pluginpage.go`, `web.go`, `assets/pluginpages.js`, tests) |
| Control Center reviewed | `plugins/magpie-control-center/page/boot.js`, `src/server/http.js`, `src/server/plugin.js`, `src/magpie-page/transports.js`, `src/magpie-page/service-client.js`, `src/magpie-page/web-security.js` |
| Verification evidence cited | Existing Stage 2.1/2.1.1 reports and tests; not re-run in this read-only review |

The two paths are intentionally separate security models:

- **Desktop:** Host serves the page assets; the page then navigates its sandboxed iframe to the plugin's own loopback service. There is no Host service proxy on this path.
- **Web:** the browser reaches the plugin service only through the Host token proxy `/_magpie/plugin/<capability>/_magpie/service/...`; Host owns the session, nonce and SSE lifecycle.

## 2. Decision summary

The Web token-proxy boundary is substantially implemented: capability issuance/revocation, one-time nonce consumption, method/path binding, SSE cancellation, cookie/NONCE stripping and server-log redaction are present and have focused tests. However, the Desktop path does not meet the owner's stated matrix, and two concrete exposure paths remain:

| ID | Severity | Finding | Blocks Step 4? |
|---|---|---|---|
| F-01 | **HIGH** | Desktop Control Center service has no page capability, no page-instance session and no request nonce; Host's service proxy is `web`-only. Loopback + Control Center Host/Origin checks are the only gates. | Yes |
| F-02 | **HIGH** | Control Center accepts `Origin: null` and responds with `Access-Control-Allow-Origin: *`; an opaque-origin sandboxed iframe on another site can read the loopback read APIs in browsers that permit loopback fetches. | Yes |
| F-03 | **MEDIUM** | Port-occupation handling adopts an unauthenticated ping-matching listener and gives the adopted handle a no-op `stop()`; duplicate instances are not refused and unload can leave the old listener running. | Yes |
| F-04 | **MEDIUM** | Host Web service proxy does not validate the `Host` header; a valid capability works with an arbitrary Host. | Yes |
| F-05 | **MEDIUM** | The Web transport places nonces in the request URL query, and the capability is itself a URL path segment; server logs are redacted, but browser network diagnostics/history can retain them. | Owner decision / follow-up |
| F-06 | **LOW** | Nonce path binding uses the decoded path while the proxy forwards the encoded `RawPath`; encoded-slash equivalence is deliberate in the tests, but upstream path normalization could disagree. | Owner decision / follow-up |

**Verdict:** do not apply the patch to an authorized fork yet. Steps 1 (full 12-file hunk review), 3–7 remain open; this report completes the Step 2 *analysis*, not the owner's sign-off.

## 3. Desktop threat model and authentication flow

### 3.1 Assets and actors

Assets exposed by the Control Center loopback service are read-only provider/account/quota/model/route/session-route metadata and the event stream (`/api/snapshot`, `/api/events`, `/api/session-route`). No mutating endpoint exists: non-GET/HEAD/OPTIONS requests return 405.

Actors: the legitimate Control Center page; another local process; a malicious web page or sandboxed iframe able to reach loopback; a process that wins port 3487 before the plugin; DNS-rebinding content; an old page instance after close/unload.

### 3.2 Observed flow

1. Host serves the plugin page under a per-page capability and `sandbox="allow-scripts"` (`internal/gui/assets/pluginpages.js:95-135`; `internal/gui/pluginpage.go:474-497`). This capability protects Host page assets and Host bridge APIs.
2. `page/boot.js:105-120` navigates the iframe to `http://127.0.0.1:<port>/` when `window.magpie.service` is absent.
3. Host explicitly refuses `/_magpie/service/` when `web` is false (`internal/gui/pluginpage.go:413-415`), so Desktop service calls do not pass through Host capability/session/nonce checks.
4. The Control Center server (`src/server/http.js:135-153`) checks only `Host`, `Origin`, forbidden credential headers and request bodies. It binds `127.0.0.1` (`src/server/http.js:289-315`).
5. `src/magpie-page/transports.js:69-97` is a direct loopback fetch transport with no nonce or session token.

### 3.3 Actual guarantees

| Check | Result | Evidence |
|---|---|---|
| Loopback-only bind | **PASS** for IPv4; no wildcard/non-loopback bind | `src/server/http.js:309` binds `127.0.0.1`; no IPv6 listener is opened |
| Page capability required for service | **FAIL** | Service is direct loopback; Host service proxy returns 404 when `!web` (`internal/gui/pluginpage.go:413-415`) |
| Request nonce / replay protection | **NONE** | Desktop transport sends no nonce (`src/magpie-page/transports.js:69-97`); Host nonce endpoint exists only under the Web service path |
| Host check | **PASS only inside Control Center** | `hostAllowed` accepts only `127.0.0.1:<port>`, `localhost:<port>`, `[::1]:<port>` (`src/server/http.js:89-93,146-149`) |
| Origin check | **NOT identity** | `originAllowed` accepts missing Origin and `"null"` (`src/server/http.js:81-87`), exactly the opaque/sandbox and non-browser cases |
| Cookie isolation | **PASS** for API credentials, with caveat | Control Center rejects Cookie/Authorization/pins (`src/server/http.js:12,154-157`); direct fetch uses `credentials: "omit"`. A loopback navigation can still be rejected with 400 if another localhost service left a cookie for the shared hostname |
| Page/session lifecycle | **FAIL** | No per-page session exists for the service; closing the Host page revokes only the Host page capability, not the loopback service. The service stays reachable to any client that knows the port |
| SSE revocation | **NO SESSION TO REVOKE** | `/api/events` is read-only and closes on client disconnect, but has no page/session binding or server-side revocation event |
| Local-process trust model | **NOT ISOLATED** | Missing Origin is accepted; any local process can call the read APIs without a capability |

**Conclusion:** Desktop meets loopback binding and has a Host header check inside the Control Center server, but does not meet the matrix's Page Capability identity, per-page lifecycle or nonce requirements. This is a real trust gap, not merely an untested Web feature.

## 4. Web threat model and authentication flow

### 4.1 Assets and actors

Assets are the same read-only service data plus the Host proxy route. Actors: an unauthenticated remote browser client; a signed-in Magpie Web user; a sandboxed page frame with an opaque origin; a hostile sandboxed page from another site; another local process; a DNS-rebinding request; a stale page instance after reload/close/unload/restart.

### 4.2 Observed flow

1. The signed-in Host API issues a page capability for a page/panel identity (`/api/plugin-pages` / `open`; `internal/gui/pluginpage.go:203-225,763-815`).
2. `webGuard` lets `pluginPagePrefix` through without the Web cookie because the sandboxed frame carries no cookie (`internal/gui/web.go:302-308`). The capability in the path, checked by `servePluginPage`, is the page identity.
3. Host serves the page with a sandbox CSP; the page navigates/reloads to `/_magpie/plugin/<capability>/_magpie/service/`. Reload/navigation rotates the capability (`internal/gui/pluginpage.go:427-443,479-493`).
4. `servePageService` accepts only `Origin: null` (or no Origin for non-browser clients), checks the live session, and requires a fresh nonce for non-safe methods or `Accept: text/event-stream` (`internal/gui/pageservice.go:161-213`). The nonce endpoint is reserved under the service path and is never forwarded.
5. `consumeNonce` runs under the manager mutex, deletes the nonce before comparing, and checks spec/kind/service/spec/method/path/expiry (`internal/gui/pagesession.go:331-358`). The proxy strips Cookie, the nonce header and the nonce query before forwarding (`internal/gui/pageservice.go:248-260`).
6. Revocation cancels in-flight requests and SSE through `sess.done` (`internal/gui/pageservice.go:220-234`; `internal/gui/pagesession.go:117-142`). Reload/close/unload/expiry/restart isolation are covered by focused tests.

### 4.3 Actual guarantees

| Check | Result | Evidence / caveat |
|---|---|---|
| Browser reaches service only through Host token proxy | **PASS** | Browser is given `/_magpie/plugin/<capability>/_magpie/service`; Host service proxy is enabled only for Web (`internal/gui/pluginpage.go:413-415`) |
| Capability required, old/expired/revoked fail closed | **PASS** | CSPRNG 32-byte capability (`internal/gui/pagesession.go:81-88`), live-session check in `servePluginPage`, TTL/revocation; tests cover old token, expiry, two pages/unload and restart isolation |
| Nonce atomic / one-use | **PASS** | Mutex-protected consume; `TestPageSessionNonceAtomicAndBinding` (32 concurrent consumers, one winner); mismatch consumes the nonce |
| Nonce binding | **PASS** | Session/spec/service/method/path/expiry inside `consumeNonce`; path is the decoded `upPath`; encoded/double-encoded edges covered by `TestPluginPageServiceNonceBindingEdgePaths` |
| Nonce stripped before upstream | **PASS** | Query and `X-Magpie-Request-Nonce` both deleted before forwarding (`internal/gui/pageservice.go:248-260`) |
| SSE fresh nonce / lifecycle | **PASS at Host** | `Accept: text/event-stream` requires a nonce at connect/reconnect (`internal/gui/pageservice.go:197-210`); open stream is cancelled by `sess.done` (`:220-234`); no per-frame nonce. Control Center reconnects by issuing a fresh request through the transport |
| Origin `null` treated as marker, not identity | **PASS at Host** | Non-null Origin 403; Origin null still requires live capability + nonce; missing Origin allowed for non-browser callers; the capability is the identity |
| Host Header validation | **FAIL** | `servePageService` checks Origin but not `r.Host`; `webGuard` bypasses cookie auth by path prefix. A valid capability works with an arbitrary Host |
| Cookie stripping | **PASS** | Proxy deletes `Cookie` and `Set-Cookie` (`internal/gui/pageservice.go:259,265`); Control Center rejects inbound credential headers |
| Token/nonce in URLs/logs/diagnostics | **PARTIAL** | Server logs redact token/nonce (`TestPageSessionLogRedaction`); errors are generic. But the transport puts the nonce in `_magpie_nonce` query (`src/magpie-page/transports.js:137-168`) and the capability is a URL path segment; browser network diagnostics/history may retain them |
| Page/session lifecycle | **PASS at Host** | Reload rotates; close revokes identity; unload/keep revokes absent plugins; permission/scope change revokes/reissues; Host restart creates a new manager and old capabilities fail. Different page/panel identities do not share sessions |

**Conclusion:** the Host Web path satisfies the core capability/nonce/SSE/Cookie boundary. Remaining Web findings are Host-header validation (F-04), URL-retained capability/nonce exposure (F-05), and canonical path ambiguity (F-06). These do not make the Desktop findings disappear, and they do not justify marking Stage 2.1 PASS.

## 5. Checklist results (Step 2)

### Desktop checklist

| Item | Result | Finding / note |
|---|---|---|
| Loopback-only bind | **PASS** | `127.0.0.1` only; no wildcard |
| Another local process cannot use the service port without page capability | **FAIL** | No capability; `Origin` may be omitted; read APIs open to loopback clients (F-01) |
| Page capability required to serve page and obtain nonce | **FAIL for service** | Host page assets have a capability; the Desktop service is not reached through Host's service path and has no nonce endpoint (F-01) |
| Port occupation detected; duplicates refuse; stop closes listener | **FAIL** | Matching ping is adopted; duplicate instance is not refused; adopted `stop()` is a no-op (F-03) |
| Old page cannot reconnect after close/unload/app quit/Host restart | **FAIL / PARTIAL** | Host page token fails, but the loopback service remains available until its process stops; adopted listener can survive plugin unload; page close does not revoke service access (F-01, F-03) |
| Host, Origin, Cookie and Capability checks are independent layers | **FAIL** | Service has Host + Origin, but no capability/session layer; `Origin: null` and missing Origin pass; Origin is not authentication (F-01, F-02) |

### Web checklist

| Item | Result | Finding / note |
|---|---|---|
| Browser reaches only token proxy and Host nonce endpoint | **PASS** | Direct loopback is not exposed to the browser; `web=true` proxy is the route |
| Nonce atomic, bound to session/method/decoded path/expiry, one-use, stripped | **PASS with caveat** | Atomic and stripped; canonical path equivalence F-06 needs owner decision |
| SSE fresh nonce at connect/reconnect; session-bound; revoked/expired terminates; no per-frame nonce | **PASS** | Host tests and proxy code cover this |
| Origin `null` is marker, not identity; cross-origin/missing/revoked fail closed | **PASS at Host** | Non-null 403; capability + nonce required; missing Origin allowed for non-browser clients (with valid capability) |
| No raw token/nonce in URLs retained in reports/errors/logs/diagnostics; forbidden caller nonce rejected | **PARTIAL** | Server logs/errors clean; client transport uses query nonce; capability path is present in browser URLs/diagnostics (F-05) |
| Host Header validation | **FAIL** | Not enforced on Host service proxy (F-04) |

### Shared checklist

| Item | Result | Note |
|---|---|---|
| Manifest permission/scope, reload/navigation, duplicate pre-load probes, two-page isolation, SSE behavior covered by focused tests | **PASS (reviewed from existing tests)** | Tests exist and prior evidence records pass; this review did not re-run them |
| Pristine-identical GUI failures remain documented; no weakened assertions | **PASS** | Existing reports list `TestProxyCheckSaysAProxyPassedBy`, `TestKiroCrewSessionAPI`, `TestSessionReadsRoutes`; no code changed in this review |
| Unresolved concerns recorded with severity/follow-up | **PASS** | Findings F-01–F-06 below; Step 7 must remain blocked until disposition |

## 6. Finding register

All upstream paths below are relative to the exact Magpie 0.1.6863 source at base commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f` with the frozen patch; repository paths refer to this repo.

### F-01 (HIGH) — Desktop service lacks page capability, session and nonce

- **Locations:** `plugins/magpie-control-center/page/boot.js:105-120`; `plugins/magpie-control-center/src/magpie-page/transports.js:69-97`; `plugins/magpie-control-center/src/server/http.js:135-153`; upstream `internal/gui/pluginpage.go:413-415`; upstream `internal/gui/pageservice.go:161-213`.
- **Observation:** The Desktop page is served with a Host capability, but then navigates itself directly to `127.0.0.1:<port>`. Host refuses its service path when `web` is false, so the Desktop service never sees a page session or nonce. The Control Center server has no capability concept.
- **Impact:** Any local process, or any page able to reach loopback, can read `/api/snapshot`, `/api/events` and `/api/session-route` without obtaining a Host capability. Closing the Host page does not invalidate access to the loopback service. This does not satisfy the Desktop row of the owner's matrix.
- **Required follow-up:** Decide whether Desktop service access must have per-page capability/session (matrix says Page Capability). If yes, issue a per-page-instance capability from Host/Control Center, bind it to the page session TTL and close/unload/quit lifecycle, and require it on API requests; add tests for missing/old/revoked capability. Do not force Web and Desktop onto one transport; a separate Desktop handshake is acceptable. If the owner instead accepts a local-process trust model, record an explicit exception and update the matrix/status; do not leave the matrix claiming capability protection.

### F-02 (HIGH) — `Origin: null` plus wildcard CORS exposes loopback read APIs to opaque-origin pages

- **Locations:** `plugins/magpie-control-center/src/server/http.js:17-19,64-70,81-87,162-169,178-251`; `plugins/magpie-control-center/src/server/http.js:209-214` (SSE CORS).
- **Observation:** `originAllowed` returns true for `Origin: null` and `Access-Control-Allow-Origin: *` is sent on JSON/SSE responses. `hostAllowed` accepts `127.0.0.1:<port>`. A sandboxed iframe on any website has an opaque origin and can send `Origin: null`; browsers that allow loopback fetches (PNA is not a security boundary) can read the responses without credentials. The same `Origin: null` path is also why the legitimate sandboxed Desktop page works.
- **Impact:** Cross-site reading of provider/account/quota/session metadata from a running Control Center, plus up to eight long-lived SSE streams (`MAX_SSE_STREAMS`) from an unauthenticated page. This is a concrete browser threat, not only local-process trust.
- **Required follow-up:** Do not treat `Origin: null` as sufficient. Require a per-page capability/session (F-01) on API/SSE requests, and scope CORS to the authenticated bootstrap where possible; remove blanket wildcard CORS for read APIs. Add a negative test: a sandboxed/opaque-origin request without a valid capability must not receive service data. Keep compatibility with the legitimate sandboxed Desktop frame via an explicit bootstrap/capability flow.

### F-03 (MEDIUM) — Desktop port adoption trusts unauthenticated ping and leaves adopted listener running

- **Locations:** `plugins/magpie-control-center/src/server/plugin.js:43-76`; `plugins/magpie-control-center/src/server/http.js:289-349`.
- **Observation:** On `EADDRINUSE`, the plugin probes `/api/ping` and adopts any listener reporting `{ok:true, service:"magpie-control-center", version}`. `/api/ping` is unauthenticated. The adopted handle's `stop()` is `async stop() {}`, so plugin unload/Host restart does not close that listener. A duplicate plugin start on the same port returns/reuses the handle instead of refusing. The pre-existing service could be stale or a local process that won the port.
- **Impact:** A spoofed/stale service can be adopted; the lifecycle requirement "duplicate instances refuse; stopping plugin/app closes the loopback listener" is not met; old code/data can survive unload and restart.
- **Required follow-up:** Refuse adoption unless ownership can be proven (e.g., process identity/authenticated probe or an explicit single-owner lock); make `stop()` close a listener owned by this plugin; if adoption is retained, record its PID/owner and provide a real shutdown path. Add tests for occupied-port spoof, duplicate start, and unload after adopted start.

### F-04 (MEDIUM) — Host Web service proxy does not validate Host

- **Locations:** upstream `internal/gui/pageservice.go:161-167` (Origin check only); upstream `internal/gui/web.go:302-308` (cookie guard bypass for `pluginPagePrefix`); upstream `internal/gui/pluginpage.go:400-444` (token/session gate).
- **Observation:** `servePageService` does not inspect `r.Host`. A request with a valid capability/session and `Origin: null` is accepted with any Host header. `webGuard` bypasses the cookie check for the whole plugin page prefix.
- **Impact:** The checklist requires Host validation as an independent layer. A leaked capability can be used through an arbitrary Host/DNS-rebinding name; Host validation is not identity, but it is missing defense in depth.
- **Required follow-up:** Validate `r.Host` on the Host page/service routes against the configured loopback/Web host (matching the Control Center's `hostAllowed` intent), and add 403 tests for wrong Host while preserving reverse-proxy `Host` handling. Do not claim Host validation is authentication.

### F-05 (MEDIUM) — Capability and nonce are retained in browser-visible URLs

- **Locations:** `plugins/magpie-control-center/src/magpie-page/transports.js:137-168` (nonce query); upstream `internal/gui/pageservice.go:199-206,248-260` (Host accepts header and query, strips before forward); upstream `internal/gui/pluginpage.go` capability path redirects; `plugins/magpie-control-center/test/*` redaction tests.
- **Observation:** The capability is a path segment by protocol design. Control Center's Web transport appends `_magpie_nonce` to the fetch URL even though Host already accepts `X-Magpie-Request-Nonce`. Host strips both before forwarding and its logs redact both (verified by existing tests), but browser network diagnostics, request URLs, and potentially retained history still contain them. Reports/screenshots must also be checked for raw values.
- **Impact:** Violates the strict "no raw token or nonce in URLs retained in reports, errors, logs, or diagnostics" target for the client-side URL/diagnostic surface; increases impact if a user shares diagnostics or a URL.
- **Required follow-up:** Move nonce transport to a header where fetch streaming is used (Host already supports it), verify SSE reconnect still works, and add a transport test asserting no `_magpie_nonce` query is emitted. For the capability path, record an explicit owner decision/risk acceptance or define a non-URL bootstrap/handshake; do not claim URL exposure is eliminated while the path design remains.

### F-06 (LOW) — Canonical decoded path vs forwarded RawPath ambiguity

- **Location:** upstream `internal/gui/pageservice.go:172-179,243-247`; upstream `internal/gui/pagesession.go:331-358`; upstream `internal/gui/pagesession_test.go` (`TestPluginPageServiceNonceBindingEdgePaths`).
- **Observation:** Nonces are bound to `upPath` after `PathUnescape`, while the proxy preserves the original encoded path in `URL.RawPath` when it differs. A nonce issued for `/api/a/b` is accepted for `/api/a%2Fb` (the test documents this), and the encoded form is forwarded. Double-encoding and mismatched paths are rejected, and a literal `..` path redirects through ServeMux.
- **Impact:** If the upstream plugin service treats `%2F` differently from `/`, the same nonce can authorize a path the issuer did not intend. This is lower because a capability holder can request paths directly, but it weakens path binding.
- **Required follow-up:** Decide whether encoded separators are equivalent; if not, reject encoded `/`/`\` (and other separator ambiguity) before issuing/consuming, or bind both canonical and raw forms and forward only one canonical form. Add tests for upstream path interpretation.

## 7. Residual limits and required next actions

- This review did not re-run tests, re-verify patch SHA/hash, or perform the full 12-file hunk review (Step 1). Existing evidence remains as recorded; this report adds a read-only boundary analysis.
- No code or patch edits were made. The canonical patch and its SHA remain unchanged.
- Step 3/4/5/6/7 remain open. In particular, Step 4 (authorized fork apply) should wait for owner disposition on F-01–F-04 and a decision on F-05/F-06.
- Stage 2.1 remains **OWNER REVIEW**, Stage 2 remains **PARTIAL**, and Stage 3 remains **BLOCKED**. Nest Control Center design workstream remains separate and unchanged.

Owner disposition fields to fill after reviewing findings:

| Field | Value |
|---|---|
| Owner decision on F-01/F-02 (Desktop capability vs explicit loopback exception) | |
| Owner decision on F-03 (port ownership/lifecycle) | |
| Owner decision on F-04/F-06 (Host/path hardening) | |
| Owner decision on F-05 (URL capability/nonce retention) | |
| Required follow-up version / patch SHA | |
| Reviewer signature / date | |
