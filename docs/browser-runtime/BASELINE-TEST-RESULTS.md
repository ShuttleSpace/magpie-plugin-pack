# Baseline Test Results — Stage 0

Date: 2026-12-19
Purpose: record the untouched baseline and exact commands before any browser-runtime implementation. No dependency installation was performed (`node_modules` absent in target and OmniChat; no lockfile changed). Logs are retained outside the repository under `/tmp/`; they are evidence only and not committed.

## Environment

- OS: macOS (Darwin arm64)
- Node: `v24.22.0`; npm: `11.19.1`; Bun: `1.3.13` (OmniChat `packageManager` declares `bun@1.3.14`)
- Magpie: running desktop GUI `0.1.6758` (`/Applications/magpie.app/Contents/MacOS/magpie gui`), gateway at `127.0.0.1:3425`
- Target repo: `magpie-plugin-pack`, branch `local`, HEAD `967da85d173bf5393de81a745ab6782ef8e0501a`, clean before this audit (docs added only)
- OmniChat: `main` @ `30b8b24`, clean before/after audit
- Hermes: `main` @ `ee0f9bb`, clean before/after audit

## `magpie-plugin-pack` baseline

| Exact command | Exit | Result / notes |
|---|---:|---|
| `npm test` (root) | 1 | `magpie-hud`: 323 tests, 321 pass, 2 fail; `magpie-nest`: 300/300 pass; overall 1 group failed due to the two HUD failures below. Log `/tmp/baseline-pack-test.log` |
| `cd plugins/magpie-hud && npm run check` | 0 | Honesty check: 80 sessions, 0 violations; packaging: 143 files, 605,872 bytes (592KB) < 1MB, no prebuilt binaries, scripts parse, relative assets, `app.html` guard; standalone load skipped because `fzstd` is not installed. Log `/tmp/baseline-hud-check.log` |
| `cd plugins/magpie-nest && npm test` | 0 | 300/300 pass. Log `/tmp/baseline-nest-test.log` |
| `npm run smoke:nest` | 0 | 25 channels reported READY (channel smoke matrix). Log `/tmp/baseline-smoke-nest.log` |

Pre-existing failures (not introduced by Stage 0; no source changed):

1. `plugins/magpie-hud/test/tools-contract.test.mjs:161` — `list_quotas` expectation failed: expected `failed`, actual `'no_plan_limits'` (assertion at line 165; deterministic in both root and HUD runs).
2. `plugins/magpie-hud/test/pageservice.test.mjs:91` — quota cache timing assertion expected `1797693470853`, actual `1797693470852` (one-millisecond flake; passed when rerun targeted with `node --test test/pageservice.test.mjs`).

## OmniChat baseline

Repository: `/Users/humphrey/Project/FrontEnd/Fork/omnichat-harness`, `main` @ `30b8b24`, no `node_modules` installed, so dependency-derived commands fail before tests.

| Exact command | Exit | Result / notes |
|---|---:|---|
| `bun run typecheck` | 127 | `/bin/bash: turbo: command not found` (root scripts depend on `turbo`; dependencies not installed) |
| `bun test packages/providers/src/__tests__/mock-provider.test.ts` | 0 | 1 pass |
| `bun test` | 1 | 11 files, 73 tests: 71 pass, 2 fail, 2 errors. Server tests fail with `Cannot find package 'hono' from '.../apps/server/src/app.ts'`; several TUI/API tests fail/cancel on missing `hono`/`node_modules`. Provider mock and several unit tests pass. Log `/tmp/baseline-omni-all-tests.log` |

No live vendor browser tests were run; no cookies, sessions, or credentials were read or modified. Playwright is declared `^1.44.0` in `package.json` with lock version 1.60.0; local environment has Google Chrome installed and a Playwright cache (`chromium-1248`, `ffmpeg-1013`), but compatibility was not exercised in Stage 0.

## Hermes baseline

Repository: `/Users/humphrey/Project/FrontEnd/Fork/hermes-web-clis`, `main` @ `ee0f9bb`.

- No automated test suite or `package.json` was present for the Python CLI/page scripts; no Python dependencies were installed in Stage 0, so no tests were run.
- Read-only inspection only: `scripts/page_server.py` (610 lines), `scripts/cdp_server.py` (149 lines), `scripts/capture_ff_session.py` (41 lines), `scripts/verify_account.py` (39 lines). No HTML/CSS/JS UI files exist; no existing Control Center pages to baseline.
- Result: **NOT RUN / NOT APPLICABLE** for UI baseline; reference audit recorded in `BROWSER-RUNTIME-AUDIT.md`.

## Magpie live contract probe (read-only)

Command family executed against the running local Magpie gateway (no successful vendor request; no secrets printed):

- `GET http://127.0.0.1:3425/api/hello` → 200 `{"name":"magpie","version":"0.1.6758"}`
- `GET /v1/models` → 200, 740 rows, structure checked (`data[]` plus row field union; saved summary `/tmp/stage0-live.json`, no account names)
- `GET /v1/magpie/accounts?models=1` → 200, 23 rows, fields `id,kind,label,models,on,pin,plan,provider,providerName,user`; no auth/valid/expired/status field; kinds `account` and `key`; all 23 `on:true`
- `GET /v1/magpie/quotas?kept=1` → 200, 23 rows; 10 rows with `error`, 14 empty `windows`; `readAt`/`lastServedAt` string fields on subsets; no top-level `asOf`
- `GET /v1/magpie/route?session=stage0-audit-nonexistent&wait=0` → 200 `{"route":null,"seq":0,"session":"stage0-audit-nonexistent"}`
- `POST /v1/chat/completions` with unknown model `__stage0_no_such_model__` → 404 JSON, `error.type = "not_found_error"`; no vendor call
- `POST /v1/chat/completions` with unknown header `X-Magpie-Account: __stage0_no_such_account__` on an existing model → 404 JSON; error mentions `X-Magpie-Account`, `no account`, `its accounts are`; no vendor call
- `GET /api/plugin-pages` and `/api/plugins` on gateway port 3425 → 404 (desktop GUI gateway does not expose those window APIs)

Live result summary saved at `/tmp/stage0-live.json` (structure/counts only; no account labels/users/pins/emails).

## Verification summary

- Target baseline tests were run and failures recorded, not suppressed or fixed.
- No source code was changed; no dependencies installed; no upstream pushes/PRs/commits.
- Stage 0 exit status: **PASS with documented pre-existing baseline failures and live-test limits** (see `IMPLEMENTATION-STATUS.md`).


## Stage 1D baseline re-run (2026-12-20)

No HUD, Nest, OmniChat, or Hermes source was changed in Stage 1. Commands were re-run before and after adding the new private `plugins/magpie-control-center` package:

| Exact command | Exit | Result / notes |
|---|---:|---|
| `npm test` (root) | 1 | Pre-existing HUD `tools-contract.test.mjs:161` failure only; new `magpie-control-center` 36/36 pass, Nest 300/300 pass. Log `/tmp/stage1d-root-test.log` |
| `cd plugins/magpie-hud && npm test` | 1 | 323 tests: 322 pass, 1 fail at `test/tools-contract.test.mjs:161` (`list_quotas`: actual `no_plan_limits`, expected `failed`). Log `/tmp/stage1d-hud-test.log` |
| `cd plugins/magpie-hud && npm run check` | 0 | Honesty 0 violations; packaging 143 files / 605,872 bytes; all script/asset guard checks pass. Log `/tmp/stage1d-hud-check.log` |
| `node --test test/pageservice.test.mjs` (repeated 3× with 10s cap) | mixed | Baseline flake/hang reproduced: runs 1 and 2 hit 10s timeout with two failures (`page service serves /api/quotas...`, `page service caches /api/state...`); run 3 exited 0 with 13/13 pass. Full HUD run passed `pageservice.test.mjs`. |
| `cd plugins/magpie-nest && npm test` | 0 | 300/300 pass. Log `/tmp/stage1d-nest-test.log` |
| `cd plugins/magpie-control-center && npm test` | 0 | 36/36 pass (Stage 1 contracts/config/pin/transport/data-source tests). |
| `bun test` in `/Users/humphrey/Project/FrontEnd/Fork/omnichat-harness` | 1 | 87 tests across 11 files: 80 pass, 7 fail (server task routes). Existing `node_modules` was present; dependency installation was not performed due repository rules. Bun 1.3.13 vs declared 1.3.14. Log `/tmp/stage1d-omnichat-test.log` |
| `cd /Users/humphrey/Project/FrontEnd/Fork/hermes-web-clis && python3 -m pytest --version` | non-zero | `No module named pytest`; no test files found in the repository. NOT RUN; dependencies not installed. |
| Magpie Go tests | — | NOT RUN: no Magpie Go source checkout under `/Users/humphrey/Project/FrontEnd/Fork`; only installed CLI `0.1.6854` was found. |

Stage 1D blockers are documented, not fixed or suppressed; no lockfiles were modified.

## Stage 2 test and live-verification re-run (2026-12-20)

Stage 2 added files only under `plugins/magpie-control-center/` and `docs/browser-runtime/`; no HUD/Nest/OmniChat/Hermes source or lockfile changed.

| Exact command | Exit | Result / notes |
|---|---:|---|
| `cd plugins/magpie-control-center && npm test` | 0 | **70/70 pass** (36 Stage 1 + 34 Stage 2), 0 fail/skipped; log `/tmp/stage2-final-pkg-test.log` |
| Root `npm test` (180 s cap) | timed out | Site-check, marketplace docs and CLI gates passed; `magpie-control-center` passed 70/70; process then entered `magpie-hud` and timed out in existing pageservice tests. Partial log `/tmp/stage2-final-root-test.log` showed 2 failures (`page service serves /api/quotas...`, `page service caches /api/state...`), matching the Stage 1D flaky/hanging area. No complete summary/exit status due timeout. |
| `cd plugins/magpie-control-center && node --test test/stage2-*.test.mjs` | 0 | 34 Stage 2 tests pass (5 controller, 5 HTTP/security, 7 page boot, 6 manifest, 8 view model, 3 upstream/service). |

Stage 2 live checks on Magpie 0.1.6863 used temporary isolated Desktop/Web profiles, with actual Desktop loopback and Web token-proxy embedding, real read-only DTOs, Web SSE, reload and lifecycle checks. Temporary processes were stopped; no account secrets/pins/tokens are retained in repository docs. The Magpie Host token expiry/session/replay/cross-page requirement is blocked by Host behavior (deterministic per-spec token with process secret, no TTL/session binding); see `STAGE2-TEST-REPORT.md` and `STAGE2-IMPLEMENTATION.md`. Stage 2 status is **PARTIAL** because of this security blocker; historical baseline failures are not masked.


## Stage 2.1 Host security remediation (2026-12-20)

Exact source: Magpie 0.1.6863 commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f`; binary SHA-256 `c94b2e9c94158372426d87842920f729976f694b3f005cdbda7a2851051d6035`; source archive `/tmp/magpie-6863.tar.gz` SHA-256 `1f606ceea06e11084e00cb28b35ba4f4b6b7aadacbe681a74504468a01945609`; `vcs.modified=false`. Patch: `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch`.

| Exact command | Exit | Result / notes |
|---|---:|---|
| `cd /tmp/magpie-6863 && go test ./internal/gui -run 'TestPageSession\|TestPluginPage' -count=1` | 0 | `ok github.com/yetone/magpie/internal/gui 3.616s`; final targeted run after duplicate-navigation guard |
| `cd /tmp/magpie-6863 && go test ./internal/gui -count=1` | 1 | 169.347s; only the 3 pristine-identical historical failures (`TestProxyCheckSaysAProxyPassedBy`, `TestKiroCrewSessionAPI`, `TestSessionReadsRoutes`); no Stage 2.1 regression |
| `cd plugins/magpie-control-center && npm test` | 0 | **72/72 pass**, 0 fail/skip, 133.424625 ms; final transport decoded-path fix covered |
| `patch --dry-run -p1` on clean 0.1.6863 `internal/` copy | 0 | 12 patch files apply cleanly |

Live Web evidence (`/tmp/magpie-stage21/`): `live-ttl-replay.out` (old token after restart 404; concurrent replay 200/403; SSE revoked ~10s; TTL 404), `live-sse-reconnect.out` (fresh nonce reconnect 200, old nonce 403), `live-plugin-unload.out` (unload revokes old token 404; re-enable issues new 64-hex token 200), `cdp-iframe-location-reload.out` (reload token changed, old 404, new 200; UI refreshed), `cdp-cc-sse-close.out` (close 404 and SSE closed). At that initial run native Desktop visual retake was NOT VERIFIED because the display was locked (`loginwindow` frontmost; WKWebView blank); this was superseded by the unlocked Stage 2.1.1 native Desktop verification section below. Root repo `npm test` not rerun after Stage 2.1; no HUD/Nest changes. Stage 2.1 status was PARTIAL pending Desktop visual row 14 and upstream-branch application.

## Stage 2.1.1 Desktop verification and supplemental security re-run (2026-12-20)

Patch artifact was regenerated from pristine 0.1.6863 + final tested source (12 files, +1706/-68, 2,153 lines; SHA-256 `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f`), replacing the stale earlier artifact; both `git apply --check` and `patch -p1 --dry-run` exit 0 and applied source matches the tested tree.

| Exact command | Exit | Result / notes |
|---|---:|---|
| `cd /tmp/magpie-6863 && go test ./internal/gui -count=1 -v -run '<12 PageSession/plugin-page lifecycle tests>'` | 0 | 12/12 PASS in 3.163s; `docs/browser-runtime/evidence/stage2.1.1/go-targeted-tests.log` |
| `cd /tmp/magpie-6863 && go test -race ./internal/gui -count=1 -run '<7 lifecycle/nonce/HTTP tests>'` | 0 | Race detector clean in 5.403s; linker emitted macOS version warnings only; `evidence/stage2.1.1/go-race-tests.log` |
| `cd plugins/magpie-control-center && npm test` | 0 | 72/72 pass; `evidence/stage2.1.1/control-center-tests.log` |
| Native isolated Desktop app from patched exact source (temporary `HOME`/XDG, loopback-only `127.0.0.1:3511`, 60s page TTL) | 0 | Control Center visibly rendered inside real Wails app with real read-only DTOs; reload rotated session/connections; plugin disable closed page/tab/3495 listener and re-enable reopened; quit/restart restored fresh UI; 10 screenshots and logs in `evidence/stage2.1.1/`; details `STAGE2.1.1-DESKTOP-VERIFICATION.md` |
| Cleanup | 0 | Isolated profile/cookies/app copy/helpers/logs under `/tmp/magpie-stage211` removed; all temporary processes stopped; user Magpie PID 24818 untouched |

Supplemental security coverage: concurrent nonce single-winner consumption, session/method/canonical-path/expiry binding, encoded-slash/double-encoding edge paths, Origin `null` fail-closed, expired session/nonce pruning, SSE revocation, and log redaction. Native Desktop boundary limit is documented in the verification report: Desktop uses in-process page serving + direct loopback; the nonce proxy is verified on the Web path and Go tests. Stage 2.1 is **OWNER REVIEW** under `STAGE2.1.2-OWNER-REVIEW.md`; Stage 2.1.1 is PASS; Stage 2 stays PARTIAL; Stage 3 BLOCKED.
