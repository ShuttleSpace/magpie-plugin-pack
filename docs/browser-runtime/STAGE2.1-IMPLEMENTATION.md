# Stage 2.1 — Magpie Host Page-Capability Security Implementation

Date: 2026-12-20
Status: **OWNER REVIEW — security implementation, automated/Web verification and Stage 2.1.1 native Desktop verification evidence completed; Owner review/integration is tracked in `STAGE2.1.2-OWNER-REVIEW.md`. The Host patch is still a repository patch file applied only to a temporary exact-source tree, not an upstream Magpie git branch. Stage 3 remains blocked.**
Stage 3 remains **BLOCKED**.
Spec: `docs/browser-runtime/STAGE2.1-HOST-SECURITY-SPEC.md`

## 1. Exact Source Admission (checkpoint A)

Source admission **PASS**. No binary was patched.

| Item | Evidence |
|---|---|
| Installed binary | `/Applications/magpie.app/Contents/MacOS/magpie` |
| Binary SHA-256 | `c94b2e9c94158372426d87842920f729976f694b3f005cdbda7a2851051d6035` |
| Version / BuildInfo | `go1.26.8`, module `github.com/yetone/magpie v0.1.6863`, tags `production,packedassets,grpcnotrace` |
| VCS revision | `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f`, `vcs.time=2026-12-20T02:48:56Z`, **`vcs.modified=false`** |
| Release source | GitHub release tag `v0.1.6863` resolves to the same commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f` |
| Source archive | `/tmp/magpie-6863.tar.gz` SHA-256 `1f606ceea06e11084e00cb28b35ba4f4b6b7aadacbe681a74504468a01945609` |
| Extracted source | `/tmp/magpie-6863`; pristine comparator `/tmp/magpie-6863-pristine` |
| Disclosed modification | Release build had `vcs.modified=false`; no uncommitted build modification was present in the binary's BuildInfo. The patch below was applied only to the temporary exact-source tree for verification. |

Because the exact release commit, tag, archive checksum and binary BuildInfo agree, implementation proceeded under the Stage 2.1 source policy.

## 2. Host Patch Delivered

Patch file: `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch`
SHA-256: `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f` (2,153 lines)
Base: Magpie `0.1.6863`, commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f`
Apply check: both `git apply --check` and `patch --dry-run -p1` exit 0 on pristine extracted 0.1.6863; applying to a fresh tree gives source identical to the tested `/tmp/magpie-6863` tree (`diff -qr`, excluding pristine `src.tgz`). A stale earlier artifact (`511fd1...`) omitted later concurrency/log-redaction tests and file-mode metadata; it has been replaced.

Diff summary (`diff -ruN --exclude=src.tgz magpie-6863-pristine magpie-6863 | diffstat`):

```
 cli/settings_parity_test.go |    2
 gui/assets/pluginpages.js   |   84 +++-
 gui/core_budget_test.go     |    2
 gui/pageservice.go          |  108 ++++++
 gui/pageservice_test.go     |   24 +
 gui/pagesession.go          |  368 +++++++++++++++++++++
 gui/pagesession_test.go     |  903 ++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
 gui/pluginpage.go           |  241 ++++++++++++--
 gui/pluginpage_test.go      |    4
 gui/pluginpanel_test.go     |    6
 gui/plugins.go              |    4
 gui/web_artifacts.go        |   28 +
 12 files changed, 1706 insertions(+), 68 deletions(-)
```

### 2.1 Before -> after

| Property | Magpie 0.1.6863 baseline | Patched exact source |
|---|---|---|
| Page token | deterministic `HMAC-SHA256(pageSecret, spec)[:16]` | 32-byte CSPRNG capability, 64 lowercase hex chars, per page/panel instance |
| Session state | no server-side session record | `pageSessionManager` records identity, spec, kind, service ID, permission set, issue/expiry, revocation reason |
| TTL | none | page session TTL `MAGPIE_PAGE_SESSION_TTL`, default `15m`; nonce TTL `MAGPIE_PAGE_NONCE_TTL`, default `60s` |
| Reload/navigation | same token continued to work | reload/close/service-root navigation rotates and revokes the previous session; duplicate pre-asset document probe keeps the session until an asset or service response proves load |
| Close/plugin unload | token remained usable | `plugin-pages/close` revokes page/panel identity; plugin mutation/unload revokes all sessions of the affected spec |
| Restart | process secret changed token, but no session model | new process has empty session manager, so every old capability is rejected (404) |
| Replay-sensitive requests | no request nonce | GET `/_magpie/service/_magpie/nonce?method=...&path=...` under the page service root issues a one-time nonce bound to session + method + canonical decoded path + expiry; non-safe methods and SSE acceptance consume it atomically (mutex-serialized, one concurrent winner); nonce query/header is stripped before upstream forwarding; Origin `null` is a sandbox marker, not authentication, and is rejected without a live capability |
| SSE lifecycle | stream had no session binding | established stream stays open until session expiry/revocation; reconnect requires active session and a fresh nonce; revocation closes the stream through the session `done` channel |
| Cross-page/service/permission isolation | token was per spec only | sessions are keyed per page/panel identity and bound to spec, kind, service port, and declared permission set; scope/permission changes replace the old session; expiry pruning and host cleanup prevent unbounded session/nonce growth |
| Log safety | token could be embedded in routes | `TestPageSessionLogRedaction` covers raw token/nonce absence in logs/errors; errors use generic status text |
| Web artifacts | artifact token reused page secret helper | `web_artifacts.go` uses a separate process-random `webArtifactSecret` HMAC for deterministic artifact links, independent from page sessions |

### 2.2 Host files changed

- `internal/gui/pagesession.go` (new): CSPRNG session manager, TTL, navigation/reload rotation, duplicate pre-load document guard, nonce issue/atomic consume and binding, revocation and stream cancellation.
- `internal/gui/pagesession_test.go` (new, 903 lines): lifecycle, restart isolation, concurrent atomic nonce/binding, Origin `null`/path-encoding edge cases, expiry/pruning cleanup, HTTP session/nonce, reload, duplicate navigation, service-root navigation, two-page/unload, log redaction.
- `internal/gui/pluginpage.go`: removes `pageSecret`/`pageToken`; serves page/panel via active session; adds `/api/plugin-pages/open` and `/api/plugin-pages/close`; rotates/revokes on navigation, close, reload and plugin changes; marks document loaded on assets/service responses.
- `internal/gui/pageservice.go`: Origin/null gate retained; reserved nonce endpoint with `Access-Control-Allow-Origin: null`; request-nonce enforcement for non-safe methods and SSE open; strips nonce query/header before forwarding; cancels SSE on session revocation.
- `internal/gui/plugins.go`: calls page-session cleanup after plugin mutations/unload.
- `internal/gui/assets/pluginpages.js`: window page/panel lifecycle calls open/close lifecycle APIs; reopens with fresh URL when instance changes; does not rotate on a mere window refocus.
- `internal/gui/web_artifacts.go`: separate process-random artifact HMAC secret.
- `internal/cli/settings_parity_test.go`: registers `POST /api/plugin-pages/open` and `POST /api/plugin-pages/close` in the parity allowlist.
- `internal/gui/core_budget_test.go`: raises the core script budget by 1,990 bytes for the page lifecycle JS changes.
- `internal/gui/pageservice_test.go`, `pluginpage_test.go`, `pluginpanel_test.go`: update existing tests for enforced request nonces and random per-instance tokens (old tests previously reused deterministic tokens).

### 2.3 Control Center package changes for Stage 2.1

- `plugins/magpie-control-center/src/magpie-page/transports.js`: Web token-proxy transport requests a fresh nonce for non-safe methods and SSE; rejects caller-supplied `X-Magpie-Request-Nonce`, embedded `_magpie_nonce` query, malformed nonce responses and forbidden headers; sends the decoded service-relative path (matching Go `r.URL.Path`) to the nonce endpoint.
- `plugins/magpie-control-center/test/stage1c-transport.test.mjs`: tests nonce issuance for mutations/SSE only, one-time use, failure closed on bad nonce response, encoded path canonicalization and forbidden path/header rejection.
- Page/service JS continues to use loopback Desktop transport or Web token proxy only; no direct local port path was added. CSP remains boot `connect-src 'none'` and service sandbox policy unchanged.

## 3. Call Chain (unchanged domain boundaries)

- **Desktop loopback**: WKWebView page -> plugin loopback service `http://127.0.0.1:<servicePort>` via `createDesktopLoopbackTransport`; Host serves page HTML/JS through the page-session capability and loopback service remains read-only. Origin/Cookie checks remain in the desktop/server path.
- **Web token proxy**: browser frame -> Magpie Host `/_magpie/plugin/<page-session-token>/_magpie/service/...` -> reserved `_magpie/nonce` endpoint for non-safe/SSE -> Host strips nonce and proxies to `127.0.0.1:<servicePort>`. Browser never receives the loopback service address as a direct port. CSP/Cookie/Origin policies unchanged.
- **Permissions/lifecycle**: page/panel manifest permissions are bound to the session; plugin list re-evaluation rotates when permissions/service/scope changes; plugin unload/disable revokes sessions; host restart yields new CSPRNG state.

## 4. Governance and Limits

- No Stage 3 Chat, no account mutation, no browser engine download/install/launch, no real chat/vendor request was enabled or sent.
- No dependency or lockfile change; no push/PR/merge/tag/release; HUD/Nest source untouched.
- Host patch is documented and reproducible as a patch file, applied to the temporary exact-source tree; it is not committed to an upstream Magpie git branch (source was acquired from the verified release tarball, not a writable upstream clone). Upstream application/review remains the owner's action.
- Stage 2.1.1 native Desktop verification completed in the unlocked session: isolated Wails app built from patched exact source rendered real Control Center DTOs/screenshots, reload rotated page/session connections, plugin disable/re-enable closed/reopened loopback service, and quit/relaunch restored the UI with fresh snapshot state (`STAGE2.1.1-DESKTOP-VERIFICATION.md`, `evidence/stage2.1.1/`). Isolated profile/cookies/app copy/processes were removed; the user's Magpie process was untouched.
- Native Desktop boundary: Wails serves pages in-process and the page then uses direct loopback (`127.0.0.1:3495`); the reserved nonce proxy is the Web (`web=true`) path. Desktop nonce/SSE/old-token HTTP behavior is covered by focused Go tests and the live Web matrix, not by an external network replay against Wails. `Cmd+W` hides the window while WebContent stays alive; plugin disable/unload or app quit revoke lifecycle. Explicit close is covered by Go/Web tests.
- Supplemental security verification: 7-test Go race run clean (`5.403s`); 12 targeted Go tests pass including concurrent one-winner nonce, binding edge paths, pruning, Origin `null`, SSE revocation and log redaction; Control Center 72/72 tests pass.
- Live Web evidence was collected on the patched Host build before the final duplicate-navigation guard; the guard was verified by the final targeted Go test run and reapply integrity check.

## 5. Result

Stage 2.1 Host security implementation and Stage 2.1.1 native Desktop verification evidence are complete (automated Go/race, live Web, native Desktop, patch reapply). Final status is **OWNER REVIEW** until the Owner review and authorized-fork application in `STAGE2.1.2-OWNER-REVIEW.md` are signed off. Stage 2 (Control Center UI) remains **PARTIAL** separately. Stage 3 remains blocked pending formal Stage 2.1 PASS or an explicit scoped owner exception.
