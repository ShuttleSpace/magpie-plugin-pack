# Stage 2.1.3 — Hunk Review of Stage 2.1 Patch

Date: 2026-12-20
Status: **HUNK REVIEW COMPLETE — remediation in progress**
Patch reviewed: `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch`
Patch SHA-256: `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f`
Base: Magpie 0.1.6863, commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f`.

Every hunk in the frozen patch was inspected before remediation. The frozen
patch is not overwritten; Stage 2.1.3 produces a new independent patch.

## Per-file hunk review

| File | Hunks | Review result |
|---|---|---|
| `internal/cli/settings_parity_test.go` | 1 | Test-only parity entry for a new GUI setting; necessary, no production effect. |
| `internal/gui/assets/pluginpages.js` | 7 | Adds lifecycle (`open`/`close`), hello timeout and sandboxed frame setup. Necessary, but assumes token URL/capability behavior; must be updated for public page locator and memory capability. |
| `internal/gui/core_budget_test.go` | 1 | Test import/budget adjustment; necessary, no production effect. |
| `internal/gui/pageservice.go` | 6 | Adds nonce endpoint and Host service proxy. Contains F-04 (no Host validation) and F-06 (decoded bind vs `RawPath` forward); must be hardened. |
| `internal/gui/pageservice_test.go` | 3 | Focused proxy/down tests; necessary, update for canonical path, Host validation, secret injection and nonce retry. |
| `internal/gui/pagesession.go` | 1 (new file) | Capability manager with TTL, nonce atomicity, revocation and lifecycle. Core design retained; add public non-secret page locator, capability lookup/header validation, nonce cleanup and ensure no token logging. |
| `internal/gui/pagesession_test.go` | 1 (new file) | Broad lifecycle/security tests; necessary, update for new public locator and add F-05/F-06/Host tests. |
| `internal/gui/pluginpage.go` | 15 | Page/panel lifecycle, token URL, open/close, reload rotation, inlining. Contains F-01/F-05 structure (token in URL, proxy Web-only); needs public locator, capability header, Desktop/Web Host proxy and UI proxy. |
| `internal/gui/pluginpage_test.go` | 2 | Test helper/status adjustments; necessary, update expected URLs. |
| `internal/gui/pluginpanel_test.go` | 3 | Panel URL/session expectations; necessary, update for public locator. |
| `internal/gui/plugins.go` | 1 | Links plugin page lifecycle to plugin list/unload; necessary, review keep/revoke with new locator. |
| `internal/gui/web_artifacts.go` | 3 | Artifact handling touch-up; necessary, verify no capability/URL leakage in artifacts and no Host header regression. |

## Finding-to-remediation map

| Finding | Root cause | Fix design | Files |
|---|---|---|---|
| F-01 | Desktop page bypasses Host and calls loopback service directly with no capability/session/nonce | Host serves page/UI under a non-secret per-instance locator; page gets a CSPRNG capability in memory via `/open`/hello, sends it in a header; Host proxy (Desktop and Web) validates session + one-time nonce + injects a per-run service secret; page never receives a loopback service URL | `pagesession.go`, `pageservice.go`, `pluginpage.go`, `pluginpages.js`, `pagebridge.js`/JS assets, Control Center `page/boot.js`, `transports.js`, `service-client.js`, `http.js`, `plugin.js` |
| F-02 | Control Center accepts `Origin: null` and returns wildcard CORS on API/SSE | Remove wildcard CORS; require service secret on `/api/*`; allow only Host-mediated requests; Origin `null` only on capability-protected Host routes, never as authentication | `http.js`, `plugin.js`, `pageservice.go`, `pluginpage.go` |
| F-03 | Ping-based adoption of any matching listener; no-op stop; duplicate start reuse | Remove adoption and probe dependency; refuse port occupation; refuse duplicate plugin start; always stop owned listener | `plugins/magpie-control-center/src/server/plugin.js`, `http.js` tests |
| F-04 | Host proxy checks Origin only | Validate Host against loopback/Wails/browser-origin host on page/service/UI routes; preserve reverse proxy origin parameter | `pluginpage.go`, `pageservice.go` tests |
| F-05 | Capability in URL path and nonce in query | Public non-secret page ID in URL; capability returned in `/open` response and kept in memory; nonce sent only in `X-Magpie-Request-Nonce` header; reject nonce query in transport | `pagesession.go`, `pluginpage.go`, `pageservice.go`, `pluginpages.js`, `transports.js`, Host/CC tests |
| F-06 | Nonce binds decoded path while proxy forwards encoded `RawPath` | Canonicalize path once; reject encoded separators/double encoding/traversal; bind nonce and forward the same canonical path with no `RawPath` | `pageservice.go`, `pagesession.go`, `pageservice_test.go`, `pagesession_test.go` |

## Review conclusion

The frozen Stage 2.1 patch had a sound session/nonce core but did not satisfy
the Desktop/Web trust matrix. Stage 2.1.3 must replace the URL-capability and
Desktop-loopback paths with a Host-mediated capability+nonce+service-secret
route, remove Control Center CORS/adoption weaknesses, canonicalize paths and
add regression/real integration evidence. Existing safe behaviors (TTL,
revocation, SSE cancellation, nonce atomic consumption, cookie stripping)
must remain.
