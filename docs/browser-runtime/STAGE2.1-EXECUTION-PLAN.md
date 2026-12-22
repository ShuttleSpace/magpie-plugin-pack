# Stage 2.1 — Execution Plan: Magpie Host Page-Capability Security Remediation

Date: 2026-12-20
Predecessor: Stage 2 PARTIAL (Control Center UI functional integration verified; Host token security blocker documented)
Primary specification: `docs/browser-runtime/STAGE2.1-HOST-SECURITY-SPEC.md`
Status: **executed for exact Magpie 0.1.6863 source; patch implemented and stored as `patches/stage2.1-magpie-0.1.6863.patch` (SHA-256 `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f`); automated/Web and Stage 2.1.1 native Desktop verification evidence complete; Stage 2.1 is OWNER REVIEW under `STAGE2.1.2-OWNER-REVIEW.md`; no Stage 3 work authorized.**

## 0. Non-negotiable gate

Do not start implementation until all of the following are true:

1. User explicitly authorizes Stage 2.1 execution.
2. Exact source matching the running Magpie **0.1.6863** is acquired and verified (commit SHA + tag/archive checksum + version evidence). The existing `v0.1.6854` checkout is only read-only audit evidence and is not a substitute.
3. Repository branch/worktree state is recorded; the patch will be kept only on an authorized local branch/worktree and will never be pushed/merged/PR'd.
4. The Stage 2.1 spec and the forbidden-shortcut list are accepted without modification.
5. Stage 3 Chat remains disabled throughout.

If exact source cannot be acquired, stop after a written patch design/proposal and report `BLOCKED/PARTIAL`; never inspect/disassemble or patch a compiled Magpie binary by guessing.

## 1. Environment and source gate

### 1.1 Record current state

```bash
git status --short --branch
git remote -v
git rev-parse HEAD
```

Confirm only prior untracked additions (`docs/browser-runtime/`, `plugins/magpie-control-center/`) are present. Do not reset/clean/rebase or overwrite them.

### 1.2 Verify running/live Magpie version

- Query `http://127.0.0.1:3425/api/hello` (read-only) and/or `magpie --version`, record exact version.
- Confirm the target source archive/tag/commit corresponds to `0.1.6863`; record source URL, commit SHA, tag, archive SHA-256, and how the correspondence was verified.
- Keep the source outside the target repo (or in a dedicated authorized host worktree); never modify `/tmp/magpie-6854` as if it were the 0.1.6863 tree.

### 1.3 Source-only audit

Before editing, inspect only the page/page-service lifecycle and relevant callers/tests:

- `internal/gui/pluginpage.go` (token issue/match, page open/close/navigation/reload, window parts)
- `internal/gui/pageservice.go` (proxy/loopback request validation, Origin/Cookie/headers/CSP)
- bridge/page-load callers and existing Go tests for page security/service
- any in-repo integration hooks needed for testable TTL/clock/nonce/session state

Write the exact file/function list and minimal-diff plan into the execution log before editing. If changes touch more than the page-token/Page Service lifecycle scope, stop and ask the owner.

## 2. Implementation work breakdown

### Phase A — Design confirmation from exact source

- Map the real 0.1.6863 call chain and data structures.
- Confirm how page instances are created/replaced/closed for Desktop and Web, and how SSE/streaming requests are proxied.
- Specify server-side session fields and validation points from spec §3.
- Document any incompatibility with the existing bridge/manifest/page URL contract (do not invent fields/APIs).

### Phase B — Minimal Host patch

Implement only the needed live host changes:

- Replace deterministic `HMAC(spec)` page session token with CSPRNG-issued per-page-instance capability plus server-side active-session metadata.
- Bind plugin/page/page-instance/service/permissions/TTL/nonce metadata; validate all at page/service boundary.
- Revoke on page close/navigation/reload/plugin unload; reject expired/revoked/old page-instance tokens; process restart invalidates all old capabilities.
- Add distinct request-nonce/idempotency validation for replay-sensitive/side-effect requests; never make normal GET/module/SSE transport one-time-only.
- Preserve long-lived SSE while session is valid; allow reconnect only with fresh request nonce + active session.
- Keep existing Desktop loopback and Web token-proxy paths; no direct local port exposure; preserve strict Origin/Host/Cookie/CSP behavior and error/log redaction.
- Add focused test seams (clock/TTL, active-session store inspection, log capture) without broad refactoring.

### Phase C — Automated tests

Add/maintain Go tests and plugin-level/integration tests for every matrix row in `STAGE2.1-HOST-SECURITY-SPEC.md` §5:

- unit tests for capability issue/validation/scope/expiry/revocation/nonce/idempotency/restart;
- real HTTP/SSE tests for Desktop loopback and Web token proxy, concurrent pages, reload/navigation/close, expiry, replay, cross-page/cross-service/wrong-permission rejection, log scanning;
- preserve and rerun existing Control Center package tests (`70/70`), real Desktop/Web embedding checks, CSP/Origin/Cookie/CSP regression checks;
- ensure test logs/artifacts contain no raw tokens, nonces, cookies, pins or account data.

### Phase D — Real Host integration verification

Use temporary isolated Magpie profiles and local safe test pages/services (no real vendor Chat calls):

1. Desktop page open → service request → new page instance → old token reject.
2. Web page open → token proxy → service request → reload → old token reject.
3. SSE long-lived connection and reconnect with fresh request nonce; old-session reconnect reject.
4. Two pages concurrently isolated; cross-page/cross-service/wrong-permission reject.
5. TTL expiry; page close/navigation; plugin unload; Magpie process restart.
6. Log scan proving tokens/nonces never appear in host/plugin logs.
7. Existing Desktop loopback/Web proxy/CSP/Origin/Cookie stripping regression.

Stop temporary processes after tests; do not disturb the user's normal Magpie gateway process.

### Phase E — Documentation and governance

Record:

- modified upstream files + exact upstream commit + sync risk in `docs/browser-runtime/PATCH_MANIFEST.md`;
- full evidence in new `docs/browser-runtime/STAGE2.1-IMPLEMENTATION.md` and `STAGE2.1-TEST-REPORT.md`;
- update `IMPLEMENTATION-STATUS.md` and `BASELINE-TEST-RESULTS.md`;
- update `STAGE2.1-HOST-SECURITY-SPEC.md` only if owner approves a spec change (otherwise note variance);
- report working tree status, commands/exit codes, secrets scan, new vs historical failures, and NOT RUN items.

## 3. Allowed/forbidden file scope

Allowed:
- exact matching Magpie Host source files limited to Page Service/page capability lifecycle and their tests;
- Control Center package only where its existing bridge/transport contract must adapt to the Host security contract;
- `docs/browser-runtime/` evidence/status documents;
- temporary test scripts/logs outside repository (redacted).

Forbidden:
- `plugins/magpie-hud/**` and `plugins/magpie-nest/**` business changes;
- dependency/lockfile changes;
- Chat Gateway/UI enablement or Stage 3 Chat calls;
- direct local port exposure for Web pages;
- replacing deterministic HMAC with a static random token without expiry/revocation/session/scope/replay semantics;
- Origin-only authentication;
- weakening CSP, cookie stripping, Host/Origin checks, or permission checks;
- single-use token enforcement that breaks SSE/module/API flows;
- broad Magpie Page Service refactor or unrelated cleanup;
- modifying binary artifacts/guessing symbols;
- `git push`, upstream PR, merge, tag, release, or destructive git operations.

## 4. Verification command checklist

Substitute exact Host Go test/build commands from the verified 0.1.6863 source documentation; record exact command strings in evidence. Minimum:

```bash
# Host source (exact commands depend on repo layout; run focused and affected packages)
go test ./internal/gui/...            # focused page/page-service security tests plus existing tests
go test ./...                         # if feasible and authorized, record exact scope/time

# Control Center regression
cd plugins/magpie-control-center && npm test

# Docs/secret scan (example)
rg -n '[0-9a-f]{32,}|Authorization:|Cookie:|X-Magpie-Account' docs/browser-runtime/
```

Also run root baseline checks as permitted by the owner, and record the known HUD flaky/hanging pageservice tests separately from Stage 2.1 failures; do not alter HUD/Nest to mask them.

## 5. Exit criteria

Stage 2.1 can be `PASS` only when spec §6 is met: exact source proven, minimal patch implemented, all 16 acceptance rows plus additional security cases pass with real command output, regression checks pass, logs redacted, docs/manifest complete, no forbidden shortcut. After technical verification and before Owner sign-off/integration, report the interim state as **OWNER REVIEW** under `STAGE2.1.2-OWNER-REVIEW.md`; otherwise report `PARTIAL`/`BLOCKED` with exact reason. Never mark PASS based only on SSE `ready` or UI function.

## 6. Post-gate

Only after owner reviews Stage 2.1 `PASS` (or grants explicit scoped security exception) may Stage 3 Unified Chat start. Stage 3 must remain separate in files, tests and deliverables; no Chat request may be enabled during Stage 2.1.
