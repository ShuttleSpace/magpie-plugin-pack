> **Status update 2026-12-22 (owner decision): Stage 3.4.5 is DROPPED.** The rule “only a Magpie plugin, never modify Magpie source” cannot be broken, so the Host patch integration / patched-Host real E2E described below will not be executed. This plan is retained for history only; real Provider E2E remains NOT VERIFIED. The archived patches are not applied to any Host.

# Stage 3.4.5 — Real Host & Provider E2E Plan

Status: **PLANNING — PREPARATION ONLY (owner-approved 2026-12-22)**. No sub-stage of 3.4.5 has started. Nothing in this plan authorizes connecting to the user's live Magpie Host, a real provider account, or any Host repository.

Prerequisite gate (unchanged): the Owner must name the authorized Host Fork **remote and branch** explicitly. Those values are never guessed. Until then 3.4.5.1–3.4.5.5 stay WAITING and Stage 3.4.4 remains the last accepted evidence.

Owner decision basis: `STAGE3.4.4-MOCK-E2E-REPORT.md` (Stage 3.4.4 PASS — MOCK E2E ONLY, 2026-12-22; Node 12/12, Chrome 5/5, Nest 450/450, smoke 27/27; real Host / real provider NOT VERIFIED).

## 1. Scope split

| Sub-stage | Task | Exit criterion | State |
|---|---|---|---|
| 3.4.5.1 | Host Patch Integration | Three patches applied in order `stage2.1` → `stage2.1.3-security` → `stage2.1.3-showwhen` on the authorized fork, separate commits, base commit + patch SHA-256 recorded | WAITING (authorized fork remote/branch required) |
| 3.4.5.2 | Host Build Verification | Final fork commit and build artifact SHA-256 recorded; focused Host tests green; service security probes re-run on the rebuilt binary | WAITING |
| 3.4.5.3 | Desktop Real E2E | Real Wails bridge transport: SSE streaming, reasoning split, usage, tool-call display (no execution), cancel reaches upstream, first-event abort, `sid` lifecycle | WAITING |
| 3.4.5.4 | Web Real E2E | Real token proxy: capability + nonce issuance/expiry, SSE through proxy, Host restart invalidates old capability/nonce, Origin/CSP behaviour | WAITING |
| 3.4.5.5 | Provider Real E2E | Auto reuses logged-in Magpie account; Pinned uses enabled account; pinned failure refuses without fallback; real streaming, reasoning, usage, cancel, interrupt | WAITING |

3.4.5.5 requires an **isolated authorized test account and temporary profile**. Reading or copying the user's current browser login data is forbidden. The user's running Magpie process is never touched.

## 2. Required real-environment scenarios

| # | Scenario | Sub-stage | Evidence to capture |
|---|---|---|---|
| 1 | Auto reuses Magpie's logged-in account | 3.4.5.5 | Request headers / routing record showing selected account ref and provider response |
| 2 | Pinned uses the enabled account | 3.4.5.5 | Canonical pin header logged, streaming answer received |
| 3 | Pinned account unavailable → refuse, no fallback | 3.4.5.5 | Error shown; zero outbound to any other account (gateway log) |
| 4 | Reasoning kept separate from content | 3.4.5.3 / 3.4.5.5 | UI reasoning block + message body; stored message keeps `reasoning` apart |
| 5 | Usage correct | 3.4.5.3 / 3.4.5.5 | Usage frame values match stream tail; persisted per session |
| 6 | User cancel terminates upstream | 3.4.5.3 / 3.4.5.5 | Upstream request closed/aborted; no assistant message stored |
| 7 | Interrupt after first token is never regenerated | 3.4.5.3 / 3.4.5.5 | `CHAT_STREAM_INTERRUPTED`, partial text kept, provider called once, no retry control |
| 8 | Two sessions concurrently on the same Provider | 3.4.5.3 / 3.4.5.4 | Cancel A; B completes; both usage values attributed to their own session |
| 9 | Desktop and Web behave consistently | 3.4.5.3 + 3.4.5.4 | Paired screenshots/logs for the same scenario |
| 10 | Host restart invalidates old capability | 3.4.5.4 | Old capability/nonce rejected after restart; page re-handshake or fail closed |

## 3. Long-term constraints carried into 3.4.5 (owner, 2026-12-22)

1. **Retry evidence**: an automatic pre-first-token retry is allowed only when the gateway proves the request was not accepted (`retryable: true` on the internal error — connection refused before send or gateway 503/504). Absence of visible text is never sufficient proof. Mock E2E test `retry evidence — only a proven pre-acceptance failure carries retryable: true` (`plugins/magpie-nest/manager/test/stage3.4.4-mock-e2e.test.mjs`) asserts the internal `{code: CHAT_REQUEST_FAILED, status: 503, retryable: true, indeterminate: false}`. Re-verify this classification against the real Host gateway in 3.4.5.5.
2. **Browser evidence scope**: the 3.4.4 headless-Chrome checks prove Chrome Fetch/Abort/CSP behaviour against a Host-rule-simulated proxy fixture. They are NOT acceptance of the real Magpie WebView (Wails WebKit / Windows WebView2). 3.4.5.3 and 3.4.5.4 must run in the real Desktop and Web hosts, and the 3.4.4 Chrome harness only counts as a regression aid.

## 4. Preparation that can be done before the fork gate opens (no real Host/provider contact)

- [ ] Build identity record template: Host fork remote, branch, base commit, three patch SHA-256 values, final commit, binary SHA-256, test summary path.
- [ ] Reuse `plugins/magpie-nest/manager/test/fixtures/stage3.4.4-harness.mjs` stack shape for a future real-Host harness; keep the mock stack as the default CI path.
- [ ] Define isolated test-profile root (outside the user's home profile, e.g. `/tmp/s345-profile/`) and the authorized test-account source; never read browser credential stores.
- [ ] Prepare Desktop/Web evidence directories: `docs/browser-runtime/evidence/stage3.4.5/{desktop,web,provider}/`.
- [ ] Prepare security probe script rerun list from `evidence/stage2.1.3/service-probes.log` so 3.4.5.2 re-checks no-secret / `Origin: null` / bad-Host / bad-secret → 403 and no CORS header on `/api/*`.
- [ ] Confirm Web side nonce lifecycle test shape against `STAGE3.4.1-HOST-CHAT-TRANSPORT-AUDIT.md` (capability per page load, single-use nonce, Host restart invalidation).

## 5. Hard limits (3.4.5)

- Do not create, push, merge, tag or open a PR on any Host repository without the Owner's explicit remote/branch authorization.
- Do not modify the frozen Host patches (`docs/browser-runtime/patches/`).
- Do not rewrite the Stage 3.3 stream state machine, `/api/chat` core semantics, SSE parser, `ChatGateway`, `AccountPinResolver`, or the 27 provider channels.
- Do not execute tool calls produced by a model.
- Do not store provider tokens in browser storage.
- Do not connect to the user's live Magpie process or production accounts.
- Do not treat any `/tmp` exploratory build as a release.
- Do not auto-start 3.4.5.5 from this plan; each sub-stage needs its gate (fork identity for 3.4.5.1–3.4.5.2, authorized test account for 3.4.5.5).

## 6. Deliverables

- `docs/browser-runtime/STAGE3.4.5-REAL-E2E-PLAN.md` (this document)
- `docs/browser-runtime/STAGE3.4.5-REAL-E2E-REPORT.md` (created when execution starts; records Desktop/Web coverage separately, scenario results, build identity, unexecuted items)
- `docs/browser-runtime/IMPLEMENTATION-STATUS.md` (status updated per sub-stage)

## 7. Not approved by this plan

- Production deployment, real account usage outside the isolated authorized test account, unverified Host integration, and any Stage 3.4.5 execution before the gates above.
