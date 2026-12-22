# Stage 2.1 — Test Report

Date: 2026-12-20
Status: **OWNER REVIEW — automated targeted Host tests, concurrency/race checks, affected GUI regression, Web live security matrix and Stage 2.1.1 native Desktop regression passed; Owner review and authorized-fork integration tracked in `STAGE2.1.2-OWNER-REVIEW.md`. Stage 3 blocked.**
Patch: `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch` (SHA-256 `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f`, 12 files, +1706/-68)

## 1. Exact commands and outputs

| Command | Exit | Result / evidence |
|---|---:|---|
| `cd /tmp/magpie-6863 && go test ./internal/gui -run 'TestPageSession\|TestPluginPage' -count=1` | 0 | `ok github.com/yetone/magpie/internal/gui 3.616s`; final run after duplicate-navigation guard (`/tmp/magpie-stage21/final-targeted-go.log`) |
| `cd /tmp/magpie-6863 && go test ./internal/gui -count=1` | 1 | 169.347s; only historical failures: `TestProxyCheckSaysAProxyPassedBy` (`proxycheck_test.go:100`, HTTP 502/Proxy asked 0), `TestKiroCrewSessionAPI` (`sessions_kirocrew_test.go:63`), `TestSessionReadsRoutes` (`sessions_reads_test.go:55`); same three fail in pristine log `/tmp/magpie-stage21/pristine-gui-full.log`; final log `/tmp/magpie-stage21/final-gui-full.log` |
| `cd plugins/magpie-control-center && npm test` | 0 | **72 tests, 72 pass, 0 fail, 0 skipped, 0 cancelled**; duration 133.424625 ms; log `/tmp/magpie-stage21/final-package-test.log`; run after final `transports.js` decoded-path fix and test assertion |
| `patch --dry-run -p1` against clean 0.1.6863 `internal/` copy | 0 | all 12 patch files applied cleanly to `/tmp/magpie-patch-check` |

### Stage 2.1.1 re-run (native Desktop unlocked, 2026-12-20)

| Command | Exit | Result / evidence |
|---|---:|---|
| `cd /tmp/magpie-6863 && go test ./internal/gui -count=1 -v -run '<12 PageSession/plugin-page lifecycle tests>'` | 0 | 12/12 PASS in 3.163s; `evidence/stage2.1.1/go-targeted-tests.log` |
| `cd /tmp/magpie-6863 && go test -race ./internal/gui -count=1 -run '<7 lifecycle/nonce/HTTP tests>'` | 0 | Race detector clean (`ok ... 5.403s`); `evidence/stage2.1.1/go-race-tests.log` (macOS linker-version warnings only) |
| `cd plugins/magpie-control-center && npm test` | 0 | 72 tests, 72 pass, 0 fail, 0 skipped; `evidence/stage2.1.1/control-center-tests.log` |
| Fresh temp tree: `git apply --check` + `patch -p1 --dry-run` against pristine 0.1.6863 | 0 | 12 files apply cleanly; applied tree matches tested source (`diff -qr`, excluding pristine `src.tgz`) |
| Native isolated Desktop app (patched exact source build, temporary profile) | 0 | Native Wails Control Center rendered real DTOs, reload, plugin disable/re-enable, quit/relaunch; screenshots/logs/identity in `evidence/stage2.1.1/`; details `STAGE2.1.1-DESKTOP-VERIFICATION.md` |

GitHub Actions / upstream Magpie full `go test ./...` was not run; only the affected Host package and Control Center package were in scope. Root repo `npm test` was not rerun because the known pre-existing HUD pageservice timeout/hang and Stage 1/2 baseline are unchanged; no HUD/Nest files changed.

## 2. Required acceptance matrix (spec section 5)

| # | Test | Result | Evidence |
|---:|---|---|---|
| 1 | Same page reload | PASS | `TestPluginPageReloadRotatesSessionHTTP`; live `cdp-iframe-location-reload.out`: token changed, old snapshot 404, new snapshot 200 |
| 2 | Replay old token after reload/close | PASS | reload HTTP test; live close token 404 (`cdp-cc-sse-close.out`); old token after Host restart 404 (`live-ttl-replay.out`) |
| 3 | Token expires past TTL | PASS | `TestPluginPageSessionExpiryHTTP`; live `live-ttl-replay.out`: `token after TTL hello 404` |
| 4 | Access after page close/navigation | PASS | `TestPluginPageSessionLifecycleAndNonceHTTP`, `TestPluginPageServiceNavigationRotatesSessionHTTP`; live close `{"closed":true}`, closed token status 404 |
| 5 | Page A token accesses page B | PASS | `TestPluginPageSessionTwoPagesAndUnload`; manager identity isolation tests |
| 6 | Token for service A used on service B | PASS | Manager `active` checks spec/kind/service ID; service/scope change revokes session (`TestPageSessionManagerCapabilityLifecycle`) |
| 7 | Wrong/missing permission | PASS (scope binding) | Session records declared `Reads` permission set; permission change replaces session and old token inactive (`TestPageSessionManagerCapabilityLifecycle`); no evidence of unreviewed permission grant was claimable because Magpie permissions are manifest-declared, not user-granted |
| 8 | Two pages open simultaneously | PASS | `TestPluginPageSessionTwoPagesAndUnload`; each page gets independent token/session |
| 9 | SSE long connection | PASS | Existing page-service SSE test plus live `live-ttl-replay.out`: SSE delivered events while held open; revocation closed after ~10,003 ms |
| 10 | SSE reconnect | PASS | `live-sse-reconnect.out`: first connect 200, reconnect with fresh nonce 200, use nonce 200; package service-client reconnect tests |
| 11 | Old session reconnect | PASS | `live-sse-reconnect.out`: reuse old nonce 403 `invalid or reused request nonce`; restart/TTL old token 404; `TestPageSessionRestartIsolatesTokens` |
| 12 | Magpie process restart | PASS | `TestPageSessionRestartIsolatesTokens`; live `old token after Host restart: 404` |
| 13 | Token in logs | PASS | `TestPageSessionLogRedaction` checks raw token/nonce absent in logs/errors; live outputs redacted for report |
| 14 | Desktop Loopback regression | **PASS** | Stage 2.1.1 native isolated Desktop retake: `01-restarted-control-center.png`, `02-providers.png`, `03-chat-disabled.png`–`09-after-reload.png`, `10-final-live.png`; real DTOs visible, reload rotates connections/fresh snapshot, plugin disable closes page/tab/loopback port and re-enable reopens, quit/relaunch restores fresh UI; `STAGE2.1.1-DESKTOP-VERIFICATION.md` |
| 15 | Web Token Proxy regression | PASS | Live headless Chrome Web run (`cdp-iframe-location-reload.out`, `cdp-cc-sse-close.out`, `live-*.out`): real UI loaded through proxy, CSP/Origin/Cookie preserved, reload/refresh/reconnect/close behavior verified |
| 16 | Page refresh regression | PASS | Live UI refresh and top reload produced new token/session and loaded body with new snapshot (`cdp-iframe-location-reload.out`: old 404/new 200); package controller/page-boot tests |

## 3. Additional security evidence

- **Atomic nonce replay/concurrency**: `TestPageSessionNonceAtomicAndBinding` verifies concurrent one-winner consumption; live replay (`live-ttl-replay.out`) produced exactly one 200 and one 403 `invalid or reused request nonce`; Go `-race` subset clean (`evidence/stage2.1.1/go-race-tests.log`).
- **Nonce binding/origin/path**: nonce bound to session + method + canonical decoded path + expiry; wrong method/path/cross-session/expired/encoded-slash/double-encoding/suffix nonce rejected (`TestPluginPageServiceNonceBindingEdgePaths`); Origin `null` is a sandbox marker and fails closed without a valid capability; JS transport sends decoded relative path and rejects forbidden nonce query/header.
- **Lifecycle cleanup**: expired sessions/nonces are pruned and active streams are cancelled on revocation (`TestPageSessionManagerPrunesExpiredState`, SSE tests); log redaction covers raw token/nonce absence (`TestPageSessionLogRedaction`).
- **Missing/expired/revoked capability**: HTTP lifecycle/expiry tests and live statuses 404/403.
- **Token rotation/refresh**: reload, service-root navigation, `/api/plugin-pages/open`, close, plugin unload, permission/scope change, Host restart covered.
- **Concurrent tab isolation**: two-page session test; independent tokens.
- **Secret scan/cleanup**: final docs/reports contain no raw account labels, cookies, pins, Authorization values, page tokens or nonces. Live logs used redacted 64-hex values; isolated Stage 2.1.1 profile/cookies/app copy/logs under `/tmp/magpie-stage211` were removed after evidence copy, and no temporary Desktop/Web/Bun processes remain; the user's Magpie process was untouched.

## 4. Historical baseline failures (not caused by Stage 2.1)

Full GUI package regression on patched source had exactly the same 3 failing tests as pristine 0.1.6863:

- `TestProxyCheckSaysAProxyPassedBy` — `proxycheck_test.go:100`: `HTTP 502 Proxied:false`, proxy asked 0 times.
- `TestKiroCrewSessionAPI` — `sessions_kirocrew_test.go:63`.
- `TestSessionReadsRoutes` — `sessions_reads_test.go:55`.

Stage 2/1 repository historical failures remain documented in `BASELINE-TEST-RESULTS.md` and `STAGE2-TEST-REPORT.md`; they were not suppressed or modified.

## 5. NOT RUN / limitations

- Native Desktop boundary: the patched Wails page uses in-process page serving + direct loopback transport (`127.0.0.1:3495`); the reserved request-nonce proxy is exercised by the `web=true` Web matrix and Go tests, not by external replay against Wails. `Cmd+W` hides the window while WebContent stays alive (not a page-close revocation); plugin disable/unload, app quit and Go/Web explicit close tests cover lifecycle revocation.
- Upstream Magpie `go test ./...`: NOT RUN (full repo suite; affected package was run).
- Root `magpie-plugin-pack` `npm test`: NOT re-run after Stage 2.1; known baseline HUD pageservice hang/timeout remains.
- Upstream git branch/commit application: patch is stored under `docs/browser-runtime/patches/`; no upstream push/PR/merge/tag was performed.
- No Chat or vendor request was sent to test Stage 3; Stage 3 remains blocked.

Stage 2.1 final status: **OWNER REVIEW** (Stage 2.1.1 native Desktop evidence and supplemental race/security checks complete; Owner review and authorized-fork integration pending under `STAGE2.1.2-OWNER-REVIEW.md`). Stage 2 UI remains PARTIAL; Stage 3 remains blocked.
