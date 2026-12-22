# Stage 2.1.1 — Native Desktop Verification

Date: 2026-12-20
Result: **Stage 2.1.1 Desktop Verification PASS. Stage 2.1 remains OWNER REVIEW under `STAGE2.1.2-OWNER-REVIEW.md`; Stage 3 remains BLOCKED.**
Scope: native isolated Magpie Desktop on the exact 0.1.6863 source plus the Stage 2.1 patch. No user Magpie profile, process, credential, installed binary, HUD/Nest source, dependency, lockfile, or upstream branch was modified.

## 1. Artifact and source identity

| Item | Value |
|---|---|
| Magpie source | release archive of `v0.1.6863`, commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f` |
| Source archive SHA-256 | `1f606ceea06e11084e00cb28b35ba4f4b6b7aadacbe681a74504468a01945609` |
| Host patch | `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch` |
| Patch SHA-256 | `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f` |
| Patch diff | 12 files, +1706/-68 (adds final concurrent/cleanup tests that were missing from the previous patch artifact) |
| Reapply check | `git apply --check` and `patch -p1 --dry-run` both exit 0 on pristine 0.1.6863; applied tree is identical to the tree built into the Desktop app (`diff -qr`) |
| Desktop app binary | `/tmp/magpie-stage211/MagpieStage211.app/Contents/MacOS/magpie` (temporary, removed after evidence capture) |
| Desktop app binary SHA-256 | `2afc4e8378dc375fba24b9348826872558108afbea23d8de8acad80a8d967c26` |
| App version | `0.1.6863-stage2.1.1` |
| Runtime log excerpt | `docs/browser-runtime/evidence/stage2.1.1/desktop-runtime.log` |

The app was built from `/tmp/magpie-6863` (pristine archive + patch) and launched with an isolated `HOME=/tmp/magpie-stage211/home`, isolated XDG directories, `MAGPIE_ADDR=127.0.0.1:3511`, `MAGPIE_BUN=/run/current-system/sw/bin/bun`, `MAGPIE_NO_HANDOVER=1`, and a short 60s session TTL for lifecycle observation. The real `/Applications/magpie.app` process (`PID 24818`) was never stopped or reconfigured.

## 2. Native Desktop checks

| # | Check | Result | Evidence |
|---:|---|---|---|
| 1 | Desktop unlocked; isolated app launched | PASS | `artifact-identity.txt`; isolated PID 53811, window 8485; then clean Cmd+Q and restart PID 55523, window 8574 |
| 2 | Control Center page visibly renders inside Magpie | PASS | `01-restarted-control-center.png`; actual embedded UI, not a headless browser or web proxy |
| 3 | Real read-only DTOs displayed | PASS | `02-providers.png`; Overview/Providers/Activity show real provider/account/quota DTOs from the isolated loopback gateway; no writes or account mutations |
| 4 | Disabled Stage 3+ surfaces remain honest | PASS | `03-chat-disabled.png` (sending disabled), `04-browser-runtime.png` (engine statuses unknown/unverified), `05-settings.png` (display preferences only) |
| 5 | Plugin lifecycle | PASS | `06-plugin-manager.png`, `07-plugin-disabled.png`, `08-plugin-enabled.png`; disabling `magpie-control-center` removed its page/tab and closed loopback service port 3495; re-enabling restored the tab and a new plugin-host process/listener |
| 6 | Page reload rotates page lifecycle | PASS | `09-after-reload.png`; before reload WebContent connection `127.0.0.1:65174 -> 3495`; after Cmd+R a fresh snapshot `2026-12-20 09:01:05 UTC` and new connections `65197–65200 -> 3495`; old WebContent connection gone |
| 7 | Quit and relaunch | PASS | At 17:04:14 `PID 53811` exited (`ended: quit, after 12m31s`); all child/bun listeners stopped. Relaunch at 17:04:23 produced `PID 55523` / Bun `55543`, window 8574, and auto-restored Control Center at snapshot `2026-12-20 09:04:24 UTC` (`01-restarted-control-center.png`); final live UI at `09:05:24 UTC` (`10-final-live.png`) |
| 8 | Old Host process/session cannot continue after restart | PASS (process-level) | Old PID 53811 is gone; old Bun children/listeners are gone; new restart has new session manager state. HTTP old-token 404 is verified by Go/Web tests (section 3), not by a direct external request to the in-process Wails API |
| 9 | Cleanup | PASS | Isolated app quit; `/tmp/magpie-stage211` (profile, cookies, app copy, helper binaries, logs) removed; no `MagpieStage211` processes remain; user Magpie PID 24818 still running |

### 2.1 Native Desktop boundary note

Native Desktop pages are served by the Wails in-process page host and then use the **Desktop loopback** transport: the embedded WebContent process connects directly to the plugin's read-only `127.0.0.1:3495` service (confirmed by `lsof`), while the Host page-session capability governs page serving/lifecycle. The reserved request-nonce proxy (`_magpie/nonce` + Host `/_magpie/service/...`) is the **Web token-proxy** path (`web=true`), not the Desktop loopback path; it was verified through the Go HTTP tests and the live Web/headless-Chrome matrix, not through an external network capture of Desktop WebKit.

Two observed native UI limits are recorded rather than hidden:

- `Cmd+W` hides/closes the window but keeps the app/page WebContent alive (observed connection to `3495` stayed open); it is not an explicit page-close revoke in this UI. Use plugin disable/unload or app quit for lifecycle revocation; explicit `POST /api/plugin-pages/close` and idle close are covered by Go/Web tests.
- The Wails GUI API is not listening on a curl-reachable TCP port, so old-token HTTP rejection cannot be independently replayed from outside the native app; it is verified by the focused Go HTTP tests and the live Web proxy matrix.

## 3. Supplemental security checks and re-run commands

| Command | Exit | Result |
|---|---:|---|
| `cd /tmp/magpie-6863 && go test ./internal/gui -count=1 -v -run '^(TestPageSessionManagerCapabilityLifecycle\|TestPageSessionRestartIsolatesTokens\|TestPageSessionNonceAtomicAndBinding\|TestPageSessionManagerPrunesExpiredState\|TestPluginPageSessionLifecycleAndNonceHTTP\|TestPluginPageServiceNonceBindingEdgePaths\|TestPluginPageReloadRotatesSessionHTTP\|TestPluginPageDuplicateNavigationBeforeAssetsKeepsSessionHTTP\|TestPluginPageServiceNavigationRotatesSessionHTTP\|TestPluginPageSessionExpiryHTTP\|TestPluginPageSessionTwoPagesAndUnload\|TestPageSessionLogRedaction)$'` | 0 | 12/12 pass in 3.163s (`evidence/stage2.1.1/go-targeted-tests.log`) |
| `cd /tmp/magpie-6863 && go test -race ./internal/gui -count=1 -run '^(TestPageSessionManagerCapabilityLifecycle\|TestPageSessionRestartIsolatesTokens\|TestPageSessionNonceAtomicAndBinding\|TestPageSessionManagerPrunesExpiredState\|TestPluginPageSessionLifecycleAndNonceHTTP\|TestPluginPageServiceNonceBindingEdgePaths\|TestPageSessionLogRedaction)$'` | 0 | Race detector clean on 7 lifecycle/nonce/HTTP tests, 5.403s (`evidence/stage2.1.1/go-race-tests.log`; linker emitted macOS version warnings only) |
| `cd plugins/magpie-control-center && npm test` | 0 | 72 tests, 72 pass, 0 fail, 0 skipped; duration 126.538ms (`evidence/stage2.1.1/control-center-tests.log`) |
| Fresh temp tree: apply patch to pristine via `git apply` and `patch -p1` | 0 | 12 files applied cleanly; `diff -qr` against the built source tree showed no differences (only pristine archive `src.tgz` excluded) |

Security review coverage now present:

- **Nonce atomic consumption / concurrent replay:** `TestPageSessionNonceAtomicAndBinding` (concurrent one-winner), replayed/expired/wrong-binding nonce rejection; Go race detector clean.
- **Nonce binding:** session + method + canonical decoded path + expiry; encoded slash/double-encoding/dot/suffix edge cases in `TestPluginPageServiceNonceBindingEdgePaths`.
- **Origin `null`:** treated as a sandbox marker, not authentication; without a live capability returns 404, other origins 403.
- **Session cleanup:** expired session/nonce pruning and host timer cleanup in `TestPageSessionManagerPrunesExpiredState`.
- **SSE revocation:** active stream cancellation on session revocation/expiry and fresh-nonce reconnect in Go + live Web evidence; old session/process restart invalidates flow.
- **Token leakage:** `TestPageSessionLogRedaction`; report/evidence logs contain no raw page tokens or nonces.

## 4. Evidence bundle

Directory: `docs/browser-runtime/evidence/stage2.1.1/`

- Screenshots: `01-restarted-control-center.png`, `02-providers.png`, `03-chat-disabled.png`, `04-browser-runtime.png`, `05-settings.png`, `06-plugin-manager.png`, `07-plugin-disabled.png`, `08-plugin-enabled.png`, `09-after-reload.png`, `10-final-live.png`.
- Logs: `desktop-runtime.log`, `go-targeted-tests.log`, `go-race-tests.log`, `control-center-tests.log`.
- Provenance: `artifact-identity.txt`.

## 5. Status and remaining action

Stage 2.1.1 Desktop evidence is complete and the supplemental concurrency/race/boundary checks pass. **Stage 2.1.1 is PASS; Stage 2.1 remains OWNER REVIEW** under `STAGE2.1.2-OWNER-REVIEW.md`, and the Host patch remains a repository artifact pending Owner review and authorized-fork integration. Stage 3 Unified Chat remains blocked; no real Chat, engine download, or account mutation was started.
