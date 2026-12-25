# Implementation Status

Last updated: 2026-12-22
Current stage: **Nest Manager productization PASS and UI FROZEN (2026-12-21 owner decision); Stage 2.1.3 — Host Security Remediation APPROVED by owner 2026-12-21 (technical acceptance), authorized-Fork integration of the three patches PENDING; Stage 3 — Unified Chat UNBLOCKED, 3.1 Chat Bridge Contract + 3.2 Chat Sessions/Routing + 3.3 SSE/Stream + 3.4.2 HTTP/Transport + 3.4.3 Chat UI PASS (owner, 2026-12-21), 3.4.4 Mock E2E APPROVED — PASS, MOCK E2E ONLY (owner, 2026-12-22), 3.4.5 Real Host & Provider E2E WAITING (planning/preparation authorized; execution blocked on authorized Host Fork remote/branch); Workstream B Stage 4 (Browser Engine manifest/installer/store) APPROVED — ENGINE STORE FOUNDATION (owner, 2026-12-22; real distribution PENDING); Stage 5 Browser Runtime APPROVED TO START (owner, 2026-12-22), Stage 5.1 Browser Process Manager IMPLEMENTED — pending Owner Review (2026-12-22); Stage 5.2 CDP Connection Manager IMPLEMENTED — pending Owner Review (2026-12-22); Stage 5.3 Capability Detection IMPLEMENTED — pending Owner Review (2026-12-22); Stage 5.4 Browser Session Lifecycle IMPLEMENTED — pending Owner Review (2026-12-22); Stage 5.5 Health & Resource Monitoring IMPLEMENTED — pending Owner Review (2026-12-22); Stage 5.6 Nest Manager UI Integration IMPLEMENTED — pending Owner Review (2026-12-22); Stage 6.1 Fallback Engine Contract/Capability/Model Mapping IMPLEMENTED — pending Owner Review (2026-12-22); Stage 6.2 Web AI Browser Fallback Adapter REWORKED (Nest-native, owner correction 2026-12-22) — pending Owner Review; Stage 6.3 Universal Web AI Browser Fallback Adapter REWORKED (Nest-native) — pending Owner Review; Stage 6.4 Fallback Health/Circuit Breaker/Failover IMPLEMENTED — pending Owner Review (2026-12-22); real engine download/install/CDP smoke EXECUTED (Lightpanda 1.0.10, Obscura 0.2.9; real distribution still PENDING); Workstream A Stage 3.4.5 DROPPED by owner policy 2026-12-22 (plugin-only: do not modify Magpie source)**
Branch: `local` @ `967da85d173bf5393de81a745ab6782ef8e0501a`
Working tree: `plugins/magpie-nest/manager/` (moved from the former private package), `plugins/magpie-nest/package.json`/`index.mjs` manager wiring, and `docs/browser-runtime/` (including Stage 2.1 Host patch, evidence and reports); no 27-channel auth/request source, dependency or lockfile changed.

## Overall status

| Stage | Status | Notes |
|---|---|---|
| Stage 0 — Repository Audit | **PASS (with documented limits)** | Audited OmniChat/Hermes browser entry points, Magpie provider data/quotas, gateway account pinning, page Service/manifest/bridge; baseline tests and read-only live probes recorded |
| Stage 1 — Shared contracts/config/state machines | **PASS (documented blockers)** | Private package contracts, DTOs, pin gate, transports, state machines; package tests part of 72-test suite; live vendor/embedded tests NOT RUN at that stage |
| Stage 2 — Nest Manager UI & Host Integration | **PASS (UI frozen 2026-12-21)** | Custom Magpie Tab, six-view read-only UI, typed bridge over existing transports; localized brand/icon verified; live Desktop + Web rendering, tab show/hide and settings switch verified on a build of the recorded three-artifact Host chain; frozen contract in `NEST-MANAGER-VISUAL-BASELINE.md`; 380/380 Nest tests, 27/27 channel smoke, 35/35 site-check |
| Stage 2.1 — Host Security Remediation | **OWNER REVIEW** | Technical verification evidence is complete: 12/12 focused Go tests, 7/7 race tests, 72/72 Control Center tests, 15 Desktop evidence files and independent patch reapply. Canonical patch `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f` (12 files, +1706/-68) applies cleanly; old `511fd1...` is SUPERSEDED. Step 2 trust-boundary review records open findings F-01–F-06 (see `STAGE2.1.2-TRUST-BOUNDARY-REVIEW.md`); owner disposition and integration remain the gate |
| Stage 2.1.1 — Desktop Verification | **PASS** | Native isolated Desktop app rendered real Control Center UI/DTOs; reload/unload/re-enable/quit/restart and cleanup verified; screenshots/logs/identity under `docs/browser-runtime/evidence/stage2.1.1/`; report `STAGE2.1.1-DESKTOP-VERIFICATION.md` |
| Stage 2.1.2 — Owner Review & Patch Integration | **NO-GO (owner, 2026-12-21)** | Spec `STAGE2.1.2-OWNER-REVIEW.md`; trust-boundary report `STAGE2.1.2-TRUST-BOUNDARY-REVIEW.md` records Desktop/Web flow and findings F-01–F-06. Complete full 12-file review, owner disposition/resolution of findings, hash/source identity, authorized-fork apply, rebuild, regression and sign-off remain open. Step 4 is NO-GO while findings remain unresolved; Stage 3 stays blocked |
| Stage 2.1.3 — Host Security Remediation | **APPROVED (owner, 2026-12-21) — FORK INTEGRATION PENDING** | Technical acceptance signed off on the recorded evidence (26/26 focused Host tests incl. 2 race runs, 380/380 Nest, 35/35 site-check, 27/27 smoke, live Desktop/Web). F-01…F-06 all resolved. Authorized-Fork integration of the three patches (2.1 → security → showwhen, separate commits, recorded base commit + SHA-256) and the final build regression remain **PENDING**; no upstream push/PR/merge/tag. Report: `STAGE2.1.3-HOST-SECURITY-REMEDIATION.md` |
| Official Host `showWhen` Integration | **PATCH READY — upstream integration PENDING** | `magpie.page.showWhen` is implemented as its own artifact `patches/stage2.1.3-showwhen-magpie-0.1.6863.patch` (4 files, +104/−2, SHA-256 `1c017600...`), applied third in the chain after the security artifact. Live Desktop and Web runs on that build proved the `设置 → 插件` switch hides/restores the `鹊巢` tab. Integration into an authorized fork remains the owner's decision; the frozen Stage 2.1 patch is untouched |
| Stage 3 — Unified Chat | **IN PROGRESS — 3.1 + 3.2 + 3.3 PASS, 3.4.1 AUDIT DONE, 3.4.2 APPROVED (owner, 2026-12-21), 3.4.3 APPROVED (owner, 2026-12-21), 3.4.4 MOCK E2E APPROVED — PASS, MOCK E2E ONLY (owner, 2026-12-22)** | Owner unblocked Stage 3 on 2026-12-21 and split it into 3.1 contract, 3.2 session/routing, 3.3 SSE/tools/cancel, 3.4 real provider + E2E. 3.1 shipped `manager/src/magpie/chat-contract.js` (request model, typed stream events, accumulator, SSE mapping). 3.2 shipped `manager/src/magpie/chat-sessions.js` (in-memory session store, session-authoritative Auto/Pinned selection, `routeChatTurn` reusing the single `ChatGateway`/`AccountPinResolver`; pinned ineligibility = zero outbound, pinned failure = no silent fallback). 3.3 shipped `manager/src/magpie/chat-stream.js` (`runChatTurn` async generator: text/reasoning/tool-call deltas, usage, done, error, cancel, retry only for proven pre-acceptance failures, bounded finish→usage drain with `usageUnavailable`, `CHAT_STREAM_INTERRUPTED` after partial output, provider-switch refusal, non-streaming answers through the same rules). 3.4.1 audited the Host Capability/Nonce/SSE contract (`STAGE3.4.1-HOST-CHAT-TRANSPORT-AUDIT.md`). 3.4.2 shipped `manager/src/magpie-page/chat-stream-adapters.js` (Desktop base64/SSE bridge adapter, Desktop transport, Web tokenized transport), `manager/src/magpie-page/chat-service.js` (page SSE client) and `POST /api/chat` in `manager/src/server/http.js` — see `STAGE3.4.2-CHAT-ADAPTERS-HTTP.md`. 13 new chat tests + 1 plugin-entry test, 432/432 Nest; plugin entry no longer crashes when `MAGPIE_SERVICE_SECRET` is missing (returns `unavailable`), page boot fails closed without `window.magpie.bridge.request`, chat errors map to safe public codes. 3.4.3 shipped the Chat workspace in `manager/web/app.js` + `styles.css` + `manager/src/ui/chat-view-model.js` with session CRUD routes in `manager/src/server/http.js` and `ChatGateway`/`runChatTurn`/`AccountPinResolver` reused via `nest-bridge.chat` — see `STAGE3.4.3-CHAT-UI.md` (owner-approved 2026-12-21, 438/438 Nest, 27/27 smoke). 3.4.4 shipped `manager/test/fixtures/stage3.4.4-harness.mjs`, `manager/test/stage3.4.4-mock-e2e.test.mjs` (12 Node E2E tests incl. retry-evidence) and `manager/test/stage3.4.4-browser-e2e.mjs` (5 headless Chrome real-browser Fetch checks) — see `STAGE3.4.4-MOCK-E2E-REPORT.md`; **owner-approved 2026-12-22: PASS — MOCK E2E ONLY** (Node 12/12, Chrome 5/5, Nest 450/450, smoke 27/27; real Host/Desktop WebView/real provider NOT VERIFIED). Found and fixed a real 3.4.2 abort-leak defect in `manager/src/magpie-page/chat-stream-adapters.js` (`createTrackedChatTransport`). Stage 3.4.5 (Real Host & Provider E2E) is **DROPPED (owner decision 2026-12-22)**: the rule “only a Magpie plugin, never modify Magpie source” cannot be broken, so Host patch integration / patched-Host E2E will not be executed; archived patches remain unapplied artifacts and real Provider E2E remains NOT VERIFIED. Plan `STAGE3.4.5-REAL-E2E-PLAN.md` is retained for history only. See `STAGE3.1-CHAT-CONTRACT.md`, `STAGE3.2-CHAT-SESSIONS.md`, `STAGE3.3-CHAT-STREAM.md` |
| Stage 4 — Browser Engine manifest/installer/store | **APPROVED — ENGINE STORE FOUNDATION (owner, 2026-12-22); real artifact distribution PENDING** | Workstream B items 1–7: `manager/src/browser-runtime/{engine-catalog,zip-archive,system-detect,engine-store}.js`. Bundle + download install (publisher checksum only, HTTPS), license gate, exact-file SHA-256 integrity, strict ZIP extractor, `verifyEngine`, upgrade/rollback/uninstall, read-only system Chrome detection, `resolveEngineStoreRoot`. No URLs/checksums/binaries bundled; no engine launched. 17 new tests → 467/467 Nest, 27/27 smoke. Owner-approved as implementation foundation only; real binary trust/distribution, license verification and real installation remain NOT VERIFIED (Stage 5/7 constraints: official artifact manifest, trusted keys, release-bound license review). See `STAGE4-IMPLEMENTATION.md`, `STAGE4-TEST-REPORT.md` |
| Stage 5 — Browser management (process/CDP/session/health/UI) | **APPROVED TO START (owner, 2026-12-22) — 5.1 IMPLEMENTED, 5.2 IMPLEMENTED, 5.3 IMPLEMENTED, 5.4 IMPLEMENTED, 5.5 IMPLEMENTED, all pending Owner Review** | Sub-stages 5.1 Process Manager → 5.2 CDP Connection → 5.3 Capability Detection → 5.4 Session Lifecycle → 5.5 Health/Resource → 5.6 Nest Manager UI. 5.1 shipped `manager/src/browser-runtime/process-manager.js` (owned/isolated profile processes, allowlisted env, array-arg spawn, exit/crash monitoring, stop escalation, restart, orphan reaping with ownership proof, artifact-trust gate default deny) and 9 tests → 476/476 Nest, 27/27 smoke. 5.2 shipped `manager/src/browser-runtime/cdp-connection-manager.js` (loopback-only CDP endpoint policy, `Browser.getVersion` handshake, request/response with timeouts, protocol events, disconnect detection, bounded reconnect with no command replay, explicit release/shutdown, secret-free snapshots/events/errors) and 6 tests → 482/482 Nest, 27/27 smoke. 5.3 shipped `manager/src/browser-runtime/capability-detector.js` (24-capability probe catalog: 17 CDP/evaluate probes with evidence+probedAt, 7 honest not-tested; unsupported only on CDP refusal/expectation mismatch, unknown on transport/protocol faults, fail-closed, no default support) and 5 tests → 487/487 Nest, 27/27 smoke. 5.4 shipped `manager/src/browser-runtime/session-manager.js` (per-session isolated profile/process/CDP lifecycle, serialized ready→busy→ready operations with navigate/evaluate/screenshot, graceful close/terminate/idempotent cleanup, close-during-starting, resource-loss failure handling, no shared AbortController/state, 3 new error codes) and 8 tests → 495/495 Nest, 27/27 smoke. 5.5 shipped `manager/src/browser-runtime/health-monitor.js` (read-only health/resource monitor over 5.1/5.2/5.4 managers, healthy/degraded/unhealthy/unknown aggregation fail-closed, Linux `/proc` VmRSS reader with honest unavailable reasons elsewhere, optional maxRssBytes limit, subscription + injectable periodic timer) and 6 tests → 501/501 Nest, 27/27 smoke. UI integration not started; Browser Runtime page still read-only inventory |
| Stage 6+ — release hardening | **NOT STARTED** | No push, PR, merge, tag, or release |

## Stage 3.4.4 delivery status (Owner Review, 2026-12-22)

```
Stage 3.4.4 — Mock E2E

Status: PASS — MOCK E2E ONLY

Node E2E:       12/12 PASS   (11 E2E + 1 retry-evidence test)
Chrome E2E:      5/5 PASS    (headless Chrome, Host-rule-simulated proxy)
Nest Tests:    450/450 PASS
Provider Smoke:  27/27 PASS

Real Magpie Host: NOT VERIFIED
Real Provider:    NOT VERIFIED
Production Chat:  NOT ENABLED
```

Approved for:
- Stage 3.4.5 planning
- Authorized Host integration preparation

Not approved for:
- Production deployment
- Real account usage
- Unverified Host integration

Binding long-term constraints for 3.4.5:
1. Retry only when the internal gateway error proves non-acceptance (`retryable: true`; connection refused before send or gateway 503/504). Absent output is not proof. Re-verify against the real Host in 3.4.5.5.
2. 3.4.4 headless-Chrome results are not acceptance of the real Magpie WebView (Wails WebKit / Windows WebView2); 3.4.5.3/3.4.5.4 must run in the real Desktop and Web hosts.

Stage 3.4.5 sub-stages (all WAITING; see `STAGE3.4.5-REAL-E2E-PLAN.md`):

| Sub-stage | State |
|---|---|
| 3.4.5.1 — Host Patch Integration (2.1 → security → showwhen, authorized fork) | WAITING (Owner must name remote/branch) |
| 3.4.5.2 — Host Build Verification (commit + build SHA-256, focused tests, security probes) | WAITING |
| 3.4.5.3 — Desktop Real E2E (real Wails bridge, SSE, cancel) | WAITING |
| 3.4.5.4 — Web Real E2E (token proxy, nonce, SSE, restart invalidation) | WAITING |
| 3.4.5.5 — Provider Real E2E (Auto/Pinned, isolated test account + temp profile) | WAITING (isolated test account required) |

## Stage 4 delivery status (Owner Review, 2026-12-22)

```
Stage 4 — Browser Engine Manifest / Installer / Store (Workstream B items 1–7)

Status: IMPLEMENTED — pending Owner Review

Nest Tests:      467/467 PASS  (17 new Stage 4 tests: 6 ZIP + 11 store)
Provider Smoke:   27/27 PASS

Real downloads:        NOT RUN (no URLs/checksums/binaries bundled)
Real engine launch:    NOT STARTED (Stage 5)
Browser Runtime UI:    NOT CHANGED (STAGE_LOCKED responses preserved)
Desktop/Web live:      NOT RUN (no UI/route changes)
Windows/Linux host:    NOT RUN (unit-tested via injected platform/env)
```

Delivered: `manager/src/browser-runtime/{engine-catalog,zip-archive,system-detect,engine-store}.js`; 17 tests; `STAGE4-IMPLEMENTATION.md`, `STAGE4-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.

## Stage 5.1 delivery status (Owner Review, 2026-12-22)

```
Stage 5.1 — Browser Process Manager (Workstream B item 8)

Status: IMPLEMENTED — pending Owner Review

Nest Tests:      476/476 PASS  (9 new Stage 5.1 tests)
Provider Smoke:   27/27 PASS
Leaked fixtures:   none (pgrep check)

Real engine launch:      NOT RUN (synthetic shell scripts; artifact trust defaults to deny)
CDP:                     NOT STARTED (5.2)
Capabilities/Sessions:   NOT STARTED (5.3/5.4)
Health/Resource/UI:      NOT STARTED (5.5/5.6)
Windows host:            NOT RUN (POSIX fixture tests skipped on win32)
```

Delivered: `manager/src/browser-runtime/process-manager.js` (639 lines); `runtime-errors.js` adds `ENGINE_ARTIFACT_UNTRUSTED` + `PROCESS_*` codes; `manager/src/index.js` export; `manager/test/stage5.1-process-manager.test.mjs` (9 tests); `STAGE5.1-IMPLEMENTATION.md`, `STAGE5.1-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.

## Stage 5.2 delivery status (Owner Review, 2026-12-22)

```
Stage 5.2 — CDP Connection Manager (Workstream B item 9)

Status: IMPLEMENTED — pending Owner Review

Nest Tests:      482/482 PASS  (6 new Stage 5.2 tests)
Provider Smoke:   27/27 PASS

Real engine/CDP:        NOT RUN (synthetic loopback WebSocket CDP server only)
Capabilities/Sessions:  NOT STARTED (5.3/5.4)
Health/Resource/UI:     NOT STARTED (5.5/5.6)
Desktop/Web UI:         NOT CHANGED
wss TLS loopback:       NOT RUN (URL validation only)
```

Delivered: `manager/src/browser-runtime/cdp-connection-manager.js`; `runtime-errors.js` adds `CDP_*` codes (9); `manager/src/index.js` export; `manager/test/stage5.2-cdp-connection-manager.test.mjs` (6 tests, real loopback RFC 6455 server + injected socket for connect timeout); `STAGE5.2-IMPLEMENTATION.md`, `STAGE5.2-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.

## Stage 5.3 delivery status (Owner Review, 2026-12-22)

```
Stage 5.3 — Capability Detection (Workstream B item 10)

Status: IMPLEMENTED — pending Owner Review

Nest Tests:      487/487 PASS  (5 new Stage 5.3 tests)
Provider Smoke:   27/27 PASS

Real engine probes:      NOT RUN (mock target + synthetic loopback CDP server only)
Sessions/Health/UI:      NOT STARTED (5.4/5.5/5.6)
Probe expressions live:  NOT RUN against a real DOM/IndexedDB/localStorage
Desktop/Web UI:          NOT CHANGED
```

Delivered: `manager/src/browser-runtime/capability-detector.js`; `manager/src/index.js` export (+ removed duplicate Stage 5.2 export); `manager/test/stage5.3-capability-detection.test.mjs` (5 tests); `STAGE5.3-IMPLEMENTATION.md`, `STAGE5.3-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.

## Stage 6.3 delivery status (Owner Review, 2026-12-22)

Stage 6.3 — Universal Web API Adapter (process-isolated JSON-line client)
Nest Tests:      523/523 PASS  (4 new Stage 6.3 tests)
Smoke:           27/27 READY
Delivered: `manager/src/fallback/universal-web-api-adapter.js`; `manager/src/index.js` export; `manager/test/stage6.3-universal-web-api-adapter.test.mjs` (4 tests); `STAGE6.3-IMPLEMENTATION.md`, `STAGE6.3-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.
Verified: separate process (`shell:false`, explicit env only), typed Stage 3.1 events through Stage 6.1 normalization, scoped abort, fail-closed protocol errors/timeouts, default all-unknown capabilities, unsafe spec/wrong-engine rejection.
Not verified: real Universal Web API engine process; Windows/Linux spawn; health/circuit breaker/failover; UI exposure.
Next (pending Owner Review): Stage 6.4 Health Manager / Circuit Breaker / Failover Manager.

## Stage 6.4 delivery status (Owner Review, 2026-12-22)

Stage 6.4 — Fallback Health Manager, Circuit Breaker, Failover Manager
Nest Tests:      533/533 PASS  (10 new Stage 6.4 tests)
Smoke:           27/27 READY
Delivered: `manager/src/fallback/circuit-breaker.js`, `manager/src/fallback/health-manager.js`, `manager/src/fallback/failover-manager.js`; `manager/src/browser-runtime/contracts/runtime-errors.js` (FALLBACK_NO_ENGINE_AVAILABLE); `manager/src/index.js` exports; `manager/test/stage6.4-failover.test.mjs` (10 tests); `STAGE6.4-IMPLEMENTATION.md`, `STAGE6.4-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.
Verified: closed/open/half-open circuit transitions with injectable clock; health unknown default + probe results/timeout/unhealthy error codes; fail-closed eligibility (capability supported/translated, health healthy, circuit not open); failover only on proven pre-acceptance failure; no retry after output/timeout/indeterminate error; cancellation releases half-open probe.
Not verified: real OmniChat/Universal Web API processes (in-process doubles only); 6.5 streaming normalization/tool-call safety; 6.6 three-path consistency; UI/chat wiring.

Next (pending Owner Review): Stage 6.5 Streaming Normalization / Tool-Call Safety.

## Real engine download & smoke (2026-12-22)

- Downloaded official Lightpanda 1.0.10 (`lightpanda-aarch64-macos`) and Obscura 0.2.9 (`obscura-aarch64-macos.tar.gz` + `SHA256SUMS`) to a temp cache (binaries not committed); Obscura archive matched the publisher checksum. See `docs/browser-runtime/evidence/stage-real-engines/`.
- `scripts/real-engine-smoke.mjs` installed both via `installBundle` in a temp store, `verifyEngine` ok, installed executables printed `1.0.10` / `obscura 0.2.9`, and real loopback CDP connections through Stage 5.2 manager + Stage 5.3 capability detection succeeded (Lightpanda 4 supported / 2 unsupported / 11 unknown / 7 not-tested; Obscura 5/0/12/7). Unknowns are page-scoped probes without an attached page target.
- Not verified: Chrome for Testing download (no publisher checksum endpoint confirmed), Windows/Linux, upgrade/rollback with real artifacts, page-level CDP probes, Playwright compatibility. See `STAGE-REAL-ENGINE-SMOKE-REPORT.md`.

## Stage 6.2 delivery status (Owner Review, 2026-12-22)

Stage 6.2 — OmniChat Adapter (process-isolated JSON-line client)
Nest Tests:      519/519 PASS  (6 new Stage 6.2 tests)
Channel Smoke:   27/27 READY
Delivered: `manager/src/fallback/process-client.js`; `manager/src/fallback/omnichat-adapter.js`; 4 `FALLBACK_ADAPTER_*` error codes in `runtime-errors.js`; exports in `manager/src/index.js`; `manager/test/stage6.2-omnichat-adapter.test.mjs` (6 tests); `STAGE6.2-IMPLEMENTATION.md`, `STAGE6.2-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.
Verified: spawn uses `shell:false`, argument array, explicit env only (no process.env, secret-looking keys refused); strict NDJSON framing with 1 MiB line cap and fail-closed protocol errors; timeouts send cancel; AbortSignal cancels only the targeted stream; child exit/start failure reject pending requests; close terminates child; adapter passes Stage 6.1 contract; real Node child round-trip works. No dependencies/lockfiles changed; no 27-channel files touched; no Host source/patch modified; no external engine shipped or run.
Not verified: real OmniChat engine process (none present/authorized); Windows/Linux spawn; Universal Web API adapter, health/circuit breaker/failover, streaming normalization, tool-call safety, three-path consistency (Stages 6.3+); Desktop/Web UI. Stage 3.4.5 remains BLOCKED on the owner-authorized Host Fork remote/branch.
Next (pending Owner Review): Stage 6.3 Universal Web API Adapter.

## Stage 6.1 delivery status (Owner Review, 2026-12-22)

Stage 6.1 — Fallback Engine Contract, Provider Capability Mapping, Model Registry Mapping (Workstream C items 1/3/4)
Nest Tests:      513/513 PASS  (7 new Stage 6.1 tests)
Channel Smoke:   27/27 READY
Delivered: `manager/src/fallback/contracts.js`; `manager/src/fallback/provider-capability-mapping.js`; `manager/src/fallback/model-registry.js`; `manager/src/index.js` exports; `manager/test/stage6.1-fallback-contracts.test.mjs` (7 tests); `STAGE6.1-IMPLEMENTATION.md`, `STAGE6.1-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.
Verified: engine ids/vocabulary frozen; capability claims require evidence, unknown carries none; provider mapping covers all 27 `nest-*` ids and unknown providers fail closed; tool-calling is `translated` only for the 7 toolBridge providers; model registry overrides provider mapping (explicit `unknown` wins) and never guesses; fallback requests reuse Stage 3.1 contract with tools/secrets refused; adapter must be process-isolated; stream events are typed Stage 3.1 events only. No dependencies/lockfiles changed; no 27-channel files touched; no Host source/patch modified; no adapter process started.
Not verified: runtime probing of provider/model capabilities (all source-audit); OmniChat/Universal Web API adapters, health/circuit breaker/failover, streaming normalization, tool-call safety, three-path consistency tests (Stages 6.2+); Desktop/Web UI exposure. Stage 3.4.5 remains BLOCKED on the owner-authorized Host Fork remote/branch.
Next (pending Owner Review): Stage 6.2 OmniChat Adapter process boundary.

## Stage 5.6 delivery status (Owner Review, 2026-12-22)

Stage 5.6 — Nest Manager UI Integration (Workstream B item 14)
Nest Tests:      506/506 PASS  (5 new Stage 5.6 tests)
Channel Smoke:   27/27 READY
Delivered: `manager/src/browser-runtime/runtime-status.js`; `manager/src/index.js` export; `manager/src/server/service.js` snapshot `browser` section; `manager/src/server/plugin.js` default engine store wiring; `manager/src/ui/view-model.js` `describeBrowserRuntime`; `manager/src/ui/nest-bridge.js` `browser.listEngines` live mapping; `manager/web/app.js` read-only live engine/health panel; `manager/test/stage5.6-browser-ui-integration.test.mjs` (5 tests); `STAGE5.6-IMPLEMENTATION.md`, `STAGE5.6-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.
Verified: unconfigured runtime is honestly `available:false`; DTO strips executable paths/pids/profile dirs; snapshot carries `browser`; bridge maps fresh/unavailable and keeps legacy unknown fallback; page is read-only (no inline styles/handlers/URLs, action button disabled). No dependencies/lockfiles changed; no 27-channel files touched; no Host source/patch modified.
Not verified: Desktop/Web live QA for this stage; real engine detection/launch (mock managers only); interactive install/update/start/stop UI (out of scope).
Next (pending Owner Review): Stage 6 fallback engines (Workstream C), Stage 7 release (Workstream D); Stage 3.4.5 remains BLOCKED on the owner-authorized Host Fork remote/branch.

## Stage 5.5 delivery status (Owner Review, 2026-12-22)

```
Stage 5.5 — Browser Health & Resource Monitoring (Workstream B items 12/13)

Status: IMPLEMENTED — pending Owner Review

Nest Tests:      501/501 PASS  (6 new Stage 5.5 tests)
Provider Smoke:   27/27 PASS

Real process/resource sampling:  NOT RUN (mock managers + Linux /proc parser unit test)
UI integration:                  NOT STARTED (5.6)
Desktop/Web E2E:                 NOT RUN
```

Delivered: `manager/src/browser-runtime/health-monitor.js`; `manager/src/index.js` export; `manager/test/stage5.5-health-monitor.test.mjs` (6 tests); `STAGE5.5-IMPLEMENTATION.md`, `STAGE5.5-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.

## Stage 5.4 delivery status (Owner Review, 2026-12-22)

```
Stage 5.4 — Browser Session Lifecycle (Workstream B item 11)

Status: IMPLEMENTED — pending Owner Review

Nest Tests:      495/495 PASS  (8 new Stage 5.4 tests)
Provider Smoke:   27/27 PASS

Real engine launch/CDP:  NOT RUN (fake process manager + synthetic loopback CDP server only)
Health/UI:               NOT STARTED (5.5/5.6)
Desktop/Web E2E:         NOT RUN
```

Delivered: `manager/src/browser-runtime/session-manager.js`; `manager/src/browser-runtime/contracts/runtime-errors.js` (3 session error codes); `manager/src/index.js` export; `manager/test/stage5.4-browser-session-lifecycle.test.mjs` (8 tests); `STAGE5.4-IMPLEMENTATION.md`, `STAGE5.4-TEST-REPORT.md`; `PATCH_MANIFEST.md` and this file updated.

## Tracks after the 2026-12-21 owner decision

| Track | Scope | State |
|---|---|---|
| **A — Host Security** (main line) | Stage 2.1.3: F-01 Desktop page capability/session/nonce, F-02 `Origin: null` + wildcard CORS, F-03 port adoption/listener ownership, F-04 Host header, F-05 capability/nonce in URLs, F-06 canonical path | **APPROVED, FORK INTEGRATION PENDING** — three artifacts in fixed order; final build regression must rebind Host commit SHA, build SHA-256, full test report and Desktop/Web evidence |
| **B — Nest Manager** | Six pages, settings entry, brand, icon | **FROZEN** — defect fixes only, no restyling; Desktop+Web screenshot pair required for any visual change |
| **C — Provider / Chat** | Real provider/account/quota data, Stage 3 Unified Chat | **UNBLOCKED (owner, 2026-12-21)** — 3.1 contract, 3.2 sessions/routing, 3.3 stream layer, 3.4.2 HTTP/transport and 3.4.3 Chat UI done; 3.4.4 Mock E2E APPROVED — PASS, MOCK E2E ONLY (owner, 2026-12-22); 3.4.5 real Host & provider E2E WAITING (planning/preparation authorized, execution blocked on the authorized Fork remote/branch). Until the authorized-Fork integration completes: no connection to the user's live Magpie Host, no production Chat, no real sessions saved on an unverified Host, and the exploratory `/tmp` Host is never treated as a release |

Finish Mode workstreams (owner mission, 2026-12-22): **A Real Chat (Stage 3.4.5)** WAITING on authorized Host Fork remote/branch; **B Browser Runtime (Stage 4 + 5)** Stage 4 APPROVED (engine store foundation; real distribution PENDING), Stage 5.1 + 5.2 + 5.3 + 5.4 + 5.5 IMPLEMENTED pending Owner Review; **C Fallback Engines (Stage 6)** NOT STARTED; **D Release (Stage 7)** NOT STARTED. Only one sub-stage is implemented at a time; each stage stops for Owner Review. Host source may not be modified by the agent (plugins/magpie-nest/** only); any needed Host API is recorded as a Host API Gap and submitted to the Owner instead.

Host patch governance: the Stage 2.1.3 security patch and the `showWhen` change stay two logical changes (two patches, two hashes). Because they can touch the same Host files, they are integrated as ordered commits on an authorized fork with the dependency recorded; the frozen Stage 2.1 patch is never overwritten by a mixed patch.

## Stage 2.1 / 2.1.1 deliverables

- [x] `docs/browser-runtime/STAGE2.1-HOST-SECURITY-SPEC.md` — security gate, lifecycle, capability/nonce distinction and acceptance matrix.
- [x] `docs/browser-runtime/STAGE2.1-EXECUTION-PLAN.md` — exact-source gate, phase scope, verification and governance.
- [x] `docs/browser-runtime/STAGE2.1-AGENT-IMPLEMENTATION-PROMPT.md` — strict implementation prompt and STOP conditions.
- [x] `docs/browser-runtime/STAGE2.1-IMPLEMENTATION.md` — source admission, Host patch design, before/after behavior, file list, call chain, limits.
- [x] `docs/browser-runtime/STAGE2.1-TEST-REPORT.md` — exact commands/exits, 16-row acceptance matrix, live evidence, historical vs new failures, NOT RUN.
- [x] `docs/browser-runtime/STAGE2.1.1-DESKTOP-VERIFICATION.md` — native Desktop verification, supplemental concurrency/race/boundary checks, limits and cleanup.
- [x] `docs/browser-runtime/STAGE2.1.2-OWNER-REVIEW.md` — Owner review & authorized-fork integration specification, 7-step exit conditions, Desktop/Web trust-boundary checklist, integration record/sign-off fields, and independent Nest design workstream boundary.
- [x] `docs/browser-runtime/STAGE2.1.2-TRUST-BOUNDARY-REVIEW.md` — Read-only Desktop/Web threat-model review, authentication-flow matrix, checklist outcomes, F-01–F-06 findings and owner disposition fields (Step 4 NO-GO pending disposition).
- [x] `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch` — reproducible unified diff against exact commit 0.1.6863 source (12 files, +1706/-68; SHA-256 `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f`).
- [x] `docs/browser-runtime/evidence/stage2.1.1/` — native Desktop screenshots, runtime/test logs and artifact identity.
- [x] `docs/browser-runtime/PATCH_MANIFEST.md` — updated with Stage 2.1/2.1.1 patch and evidence files.
- [x] `docs/browser-runtime/BASELINE-TEST-RESULTS.md` — Stage 2.1 test/live evidence appended.
- [x] `docs/browser-runtime/NEST-UI-IMPLEMENTATION.md` — Nest Control Center redesign, local brand/icon, six-view UI and bridge actions.
- [x] `docs/browser-runtime/NEST-BRIDGE-TEST-REPORT.md` — bridge/UI test evidence (77/77 package tests, local headless mock render) and explicit NOT RUN live Host visual QA.

## Stage 2.1 exit-gate status

| Requirement | Evidence | Status |
|---|---|---|
| Exact source admission (commit/tag/archive/binary) | Source admission table in `STAGE2.1-IMPLEMENTATION.md`; binary SHA-256 `c94b2e9c94158372426d87842920f729976f694b3f005cdbda7a2851051d6035`; archive SHA-256 `1f606ceea06e11084e00cb28b35ba4f4b6b7aadacbe681a74504468a01945609`; `vcs.modified=false` | PASS |
| Minimal Host patch implemented/documented and independently reapplyable | 12 files; `STAGE2.1-IMPLEMENTATION.md` section 2; `git apply --check` and `patch -p1 --dry-run` exit 0; applied tree matches built source (`diff -qr`); patch stored in repo/temporary exact source, not upstream branch | PASS |
| Reload/close/TTL/cross-page/service/permission/restart/replay/SSE/log redaction | 12 targeted Go tests + 7 race tests pass; live Web outputs; acceptance rows 1–13 in `STAGE2.1-TEST-REPORT.md` | PASS |
| Supplemental nonce concurrency/binding, Origin `null`, path encoding, session cleanup | Host/Web tests `TestPageSessionNonceAtomicAndBinding` (concurrent one-winner), `TestPluginPageServiceNonceBindingEdgePaths`, `TestPageSessionManagerPrunesExpiredState`, `TestPageSessionLogRedaction`; Go race detector clean. Host Web path treats `Origin: null` as a marker plus capability/nonce; Control Center's own opaque-origin/CORS exposure is an open Step 2 finding F-02 | PASS for Host Web tests; open finding F-02 at Control Center boundary |
| Desktop loopback regression | Native isolated Desktop rendered Control Center/DTO views, reload, plugin disable/unload/re-enable, quit/restart; evidence in `evidence/stage2.1.1/` and `STAGE2.1.1-DESKTOP-VERIFICATION.md` | PASS for functional/visual smoke; trust boundary open under findings F-01/F-02/F-03 |
| Web token proxy/refresh regression | Live headless Chrome output `cdp-iframe-location-reload.out`, `cdp-cc-sse-close.out`, live SSE/TTL/unload outputs | PASS |
| Package/regression suites | `npm test` 72/72 pass; targeted Go tests pass; full GUI package only 3 pristine-identical historical failures | PASS (with historical failures documented) |
| No secret in docs/logs; cleanup | Redacted reports/evidence; isolated profile, cookies, app copy, helper binaries and processes removed; user's Magpie PID 24818 untouched | PASS (cleanup completed) |

## Honest limitations / blockers

1. **Authorized-Fork integration pending (Stage 2.1.3 APPROVED):** the owner signed off the technical acceptance on 2026-12-21 and approved the three patches for an authorized Host fork. What is still missing is integration itself: apply 2.1 → security → showwhen as separate commits on the owner-named remote/branch, rebuild, then rebind the Host commit SHA, build SHA-256, full test report and Desktop/Web evidence. F-01–F-06 are resolved in the artifacts and must not be redone. Until integration completes: no connection to the user's live Magpie Host, no production Chat, no real sessions on an unverified Host.
2. **Native Desktop boundary:** Desktop uses the Wails in-process page host plus direct loopback service transport; the reserved request-nonce proxy is on the `web=true` path and was verified by Go HTTP tests and live Web/Chrome, not by an external capture of Desktop WebKit. `Cmd+W` hides the window while page WebContent stays alive; plugin disable/unload and app quit do revoke lifecycle. Explicit close and active SSE revocation are verified by Go/Web tests.
3. **Historical GUI failures:** `TestProxyCheckSaysAProxyPassedBy`, `TestKiroCrewSessionAPI`, `TestSessionReadsRoutes` fail identically on pristine 0.1.6863 and are not Stage 2.1 regressions.
4. **Root repository test baseline:** `npm test` root previously timed out in pre-existing HUD pageservice tests; Stage 2.1 did not change HUD/Nest and did not rerun the full root suite.
5. **Live vendor calls avoided:** no real Chat, account mutation, or browser engine download/install/launch. Stage 3.1/3.2/3.3 are contract, routing and stream layers; 3.4.2 adds the page stream adapters and `POST /api/chat`; 3.4.3 adds the Chat workspace UI over in-memory sessions; 3.4.4 proves the whole Chat loop against a deterministic local mock upstream (Node 12/12 + headless Chrome real-browser 5/5, see `STAGE3.4.4-MOCK-E2E-REPORT.md`; owner-approved MOCK E2E ONLY, 2026-12-22). No persistence, no real Host/Provider E2E; real-browser checks ran in headless Chrome on macOS, not in Wails WebView engines. Bridge tests use synthetic fixtures; the Nest UI visual QA was run live on Desktop and Web against the rebuilt Host (see `evidence/nest-manager/stage2.1.3-split/`).
6. **Patch risk:** Host patch touches upstream page lifecycle/session/bridge code; keep isolated and reapply on the exact commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f`; do not mix with other upstream changes.

## Next action

1. Owner to review `docs/browser-runtime/STAGE2.1.2-TRUST-BOUNDARY-REVIEW.md` and record disposition for findings F-01–F-06, then complete the remaining parts of `STAGE2.1.2-OWNER-REVIEW.md` (including the full 12-file hunk review and any required follow-up patch before integration).
2. Only after findings are dispositioned/resolved and Owner review is complete, apply the then-current canonical patch to an owner-authorized Magpie fork/branch at commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f`, rebuild, rerun Desktop/Web regression, and fill the integration record. Do not push or PR upstream automatically.
3. Keep the independent Nest Control Center design workstream separate; the redesigned UI and typed bridge are implemented locally (`NEST-UI-IMPLEMENTATION.md`, `NEST-BRIDGE-TEST-REPORT.md`). Next: run live Desktop/Web visual QA when the Host review allows, while sharing Stage 1/2.1 contracts and security rules, without duplicating bridge/provider DTO/session managers or changing the Host patch.
4. Only after Stage 2.1.2 Owner sign-off, move Stage 2.1 to PASS and authorize Stage 3 Unified Chat. Until then keep real Chat disabled and Stage 3 BLOCKED.

## Nest Manager productization (2026-12-21, working tree)

- User request (m09313): productize the Manager already merged into `plugins/magpie-nest/manager/`; audit pages/settings entry; keep `showTab` recoverable when hidden; unify localized names (zh-CN 鹊巢, zh-TW 鵲巢, en Nest, other Magpie locales translated); use the original `magpie-nest/icon.svg`; check Desktop/Web tab visibility; keep all 27 channels unchanged; match the established Nest HTML design; add the show/hide tab switch to the plugin options/settings entry exposed by Magpie.
- Manifest (`plugins/magpie-nest/package.json`): `magpie.page.title: Nest` with `titles` for `zh`/`zh-TW`/`en`/`ja`/`de`/`ko`; `magpie.panels` declares `manager/page/settings.html` twice — `slot: "settings"` (Magpie `设置 → 插件`) and `slot: "provider"` — both titled/localized as Nest. `magpie.options: { port: 3487, showTab: false }` and `magpie.page.showWhen: "showTab"` remain. Internal service identity `magpie-nest-manager` is not user-visible.
- Settings entry: Magpie `设置 → 插件` renders the Nest `slot: "settings"` panel with a real `showTab` switch; Installed Plugins → Options (`magpie.options` JSON) exposes the same option; the Nest provider editor has the same panel via `slot: "provider"`. All persist through `window.magpie.options.get/set` and stay reachable while the Nest tab is hidden. `manager/page/settings.js` localizes all six Magpie locales, validates options, and reports only that the setting was saved.
- Localized pages: `manager/page/boot.js`/`settings.js` and `manager/web/app.js` resolve names from Host language; page/panel titles are localized; boot errors/status and panel copy translated for all six Magpie locales; unknown locale falls back to English. Known Host limit: the plugin list row name has no localized field in Magpie 0.1.6863 (`magpie.name` is one string), while page/panel titles are localized.
- Icon: `icon.svg`, `manager/page/icon.svg`, and `manager/web/icon.svg` are byte-identical (`caf30568...`).
- Desktop/Web tab visibility and live QA: isolated Magpie 0.1.6863 runs on the **rebuilt three-patch chain** (`stage2.1` + `stage2.1.3-security` + `stage2.1.3-showwhen`; Web port 3513 profile `/tmp/s213-live2/home`; Desktop Wails on the same profile, plugin port 3490) proved: `设置 → 插件` switch hides/restores the sidebar `鹊巢` tab immediately and persists `{"port":3490,"showTab":…}`; Desktop `showTab:false` removes the top-bar `鹊巢` while the settings panel stays reachable, switch on restores the tab and loads the styled, bridge-connected Manager page (`MAGPIE BRIDGE · 已连接`, 14/17/687 stats); Web shows all 27 `鹊巢 · ...` providers and the original icon. Removed a blocking `<meta http-equiv="Content-Security-Policy">` from `manager/web/index.html` that prevented CSS/JS in Wails' opaque sandbox; Host header CSP is authoritative. Evidence: `docs/browser-runtime/evidence/nest-manager/stage2.1.3-split/` (13 screenshots) and `evidence/stage2.1.3/` (Host tests, patch chain, service probes). `showWhen` is now a recorded patch artifact; only upstream integration is pending. Data source credentials were absent in isolated profiles, so live authenticated provider data is **NOT VERIFIED**.
- Pages audit: Overview, Providers, Provider Detail (modal), Chat, Browser Runtime, Activity, Settings are present and match the Nest design; Chat and browser install/start/uninstall remain disabled; `on: true` is not shown as authenticated; provider/account/model/quota provenance and error redaction reuse existing ViewModel/bridge contracts. No Provider DTO or Session manager was reimplemented.
- 27 channels unchanged: no `plugins/magpie-nest/lib/` channel files touched. Verification: `cd plugins/magpie-nest && npm test` -> **380/380 pass**; `npm run smoke` -> **27/27 READY**; `node scripts/site-check.mjs` -> **35/35 pass**. Root repository `npm test` exits 1 due to the unchanged HUD failure `list_quotas：不可用 —— 没有 CLI 时每项 status=failed 且带 notice` (`plugins/magpie-hud/test/list-quotas.test.mjs`); Nest 380/380 still pass within that run.
- Required records added/updated: `docs/browser-runtime/NEST-MANAGER-INTEGRATION.md`, `docs/browser-runtime/NEST-MANAGER-TEST-REPORT.md`, `docs/browser-runtime/NEST-MANAGER-VISUAL-BASELINE.md`, `docs/browser-runtime/PATCH_MANIFEST.md`, evidence screenshots under `docs/browser-runtime/evidence/nest-manager/{desktop,web,settings,csp}/`, and this file.
- Owner decision (2026-12-21): Nest Manager productization **PASS** (380/380 Nest tests, 27/27 channel smoke, 35/35 site-check, Desktop+Web checks on the three-artifact Host chain) and the UI is **FROZEN** per `NEST-MANAGER-VISUAL-BASELINE.md`. Track B stops feature work and only fixes real defects. Track A (Stage 2.1.3 Host Security) is the main line; Track C (real Provider data + Stage 3 Unified Chat) stays BLOCKED until the Host Security Gate passes with real accounts.
- Track split recorded: **A — Host Security** (F-01…F-06, Stage 2.1.3), **B — Nest Manager** (frozen UI, defect fixes only), **C — Provider/Chat** (blocked). `showWhen` and the security patch remain two logical changes that may touch the same Host files and must be integrated as ordered commits on an authorized fork with recorded dependency.
- Next: (a) authorized-Fork integration of the three Host patches in the fixed order 2.1 → security → showwhen, then rebuild and rebind commit SHA / build SHA-256 / test report / Desktop+Web evidence; the exact remote and branch must come from the owner and are never guessed. (b) Stage 3.4.4 (Mock E2E) is **APPROVED — PASS, MOCK E2E ONLY (owner, 2026-12-22)** — 450/450 Nest, 27/27 smoke, Node E2E 12/12, Chrome E2E 5/5 (`STAGE3.4.4-MOCK-E2E-REPORT.md`); see the Stage 3.4.4 delivery status block above. Stage 3.4.5 (Real Host & Provider E2E) is **WAITING**: planning/preparation authorized (`STAGE3.4.5-REAL-E2E-PLAN.md`), execution blocked on the authorized Fork remote/branch; owner follow-ups listed in `STAGE3.4.3-CHAT-UI.md` §6 and `STAGE3.4.5-REAL-E2E-PLAN.md` §3. Do not restyle the Manager UI, do not merge the temporary Host trees into the repository, and do not modify the frozen Stage 2.1 patch. (c) Workstream B Stage 4 (Engine manifest/installer/store) is **APPROVED — ENGINE STORE FOUNDATION (owner, 2026-12-22; real distribution PENDING)**: `STAGE4-IMPLEMENTATION.md`, `STAGE4-TEST-REPORT.md` (17 new tests, 467/467 Nest, 27/27 smoke; no real downloads, no engine launch, no UI/route changes). Stage 5 is **APPROVED TO START (owner, 2026-12-22)**: Stage 5.1 Browser Process Manager is **IMPLEMENTED — pending Owner Review** (`STAGE5.1-IMPLEMENTATION.md`, `STAGE5.1-TEST-REPORT.md`, 9 new tests, 476/476 Nest, 27/27 smoke; synthetic fixtures only, artifact trust defaults to deny, Windows not exercised, no CDP/session/health/UI). Stage 5.2 CDP Connection Manager is **IMPLEMENTED — pending Owner Review** (`STAGE5.2-IMPLEMENTATION.md`, `STAGE5.2-TEST-REPORT.md`, 6 new tests, 482/482 Nest, 27/27 smoke; synthetic loopback CDP WebSocket server only, no real engine/CDP, no UI/route changes). Stage 5.3 Capability Detection is **IMPLEMENTED — pending Owner Review** (`STAGE5.3-IMPLEMENTATION.md`, `STAGE5.3-TEST-REPORT.md`, 5 new tests, 487/487 Nest, 27/27 smoke; 24-key profile with 17 probes and 7 honest not-tested, mock + synthetic loopback CDP only); Stage 5.4 Session Lifecycle is **IMPLEMENTED — pending Owner Review** (`STAGE5.4-IMPLEMENTATION.md`, `STAGE5.4-TEST-REPORT.md`, 8 new tests, 495/495 Nest, 27/27 smoke; fake process manager + synthetic loopback CDP server only, no real engine launch, no health/UI). Stage 5.5 Health & Resource Monitoring is **IMPLEMENTED — pending Owner Review** (`STAGE5.5-IMPLEMENTATION.md`, `STAGE5.5-TEST-REPORT.md`, 6 new tests, 501/501 Nest, 27/27 smoke; mock managers + Linux `/proc` parser test only). Stage 5.6 Nest Manager UI Integration is **IMPLEMENTED — pending Owner Review** (`STAGE5.6-IMPLEMENTATION.md`, `STAGE5.6-TEST-REPORT.md`, 5 new tests, 506/506 Nest, 27/27 smoke; read-only live engine/health panel, mock managers only). Stage 6.1 Fallback Engine Contract/Capability/Model Mapping is **IMPLEMENTED — pending Owner Review** (`STAGE6.1-IMPLEMENTATION.md`, `STAGE6.1-TEST-REPORT.md`, 7 new tests, 513/513 Nest, 27/27 smoke; pure contracts/mappings, no adapter/process started). Stage 6.1 is **IMPLEMENTED — pending Owner Review**; Stage 6.2 OmniChat Adapter is **IMPLEMENTED — pending Owner Review** (`STAGE6.2-IMPLEMENTATION.md`, `STAGE6.2-TEST-REPORT.md`, 6 new tests, 519/519 Nest, 27/27 smoke). Stages 6.3+ and Stage 7 await Owner Review of 6.2. Workstream C (Stage 6 fallback engines) and Workstream D (Stage 7 release) are NOT STARTED; Workstream C/D must not begin real-execution work while Stage 3.4.5 is blocked on the authorized Fork.


## Stage 6.2/6.3 rework (Owner correction, 2026-12-22)

Owner correction: fallback is the migrated capability of operating web AI sites through browser automation, not an embedded/copied OmniChat or Universal Web API project, and not an external-project process shell.

Reworked code:
- Added `manager/src/fallback/web-ai-site-profiles.js`, `web-ai-browser-engine.js`, `web-ai-browser-adapter.js`, `web-ai-universal-adapter.js`.
- Removed `process-client.js`, `omnichat-adapter.js`, `universal-web-api-adapter.js` and their old tests (external JSON-line process shells).
- `FALLBACK_ENGINE_IDS` is now `["web-ai-browser", "web-ai-universal"]`; added `FALLBACK_LOGIN_REQUIRED`.
- Engines drive a Stage 5 browser session (`navigate`/`evaluate` over CDP; browser runs in its own managed process); site profiles hold Nest-owned DOM scripts. No Playwright dependency, no copied external project code.
- Tests: `stage6.2-web-ai-browser-adapter.test.mjs` 5 tests; `stage6.3-web-ai-universal-adapter.test.mjs` 2 tests; Stage 6.1/6.4 tests updated to new engine ids.
- Result: Nest tests **530/530 PASS**, smoke **27/27 READY** (real-browser tests NOT RUN).
- Not verified: real web AI sites/login/DOM selectors, real CDP browser, chat/UI wiring, Stage 6.5/6.6.
- Commit `9d08694` remains unpushed (network `Empty reply from server`).

## Stage 6.5 — Chat Fallback Integration & UI Execution Path (Owner request, 2026-12-22)

Owner request (m16855): "同时在UI 显示当前执行路径和 fallback 状态".

- `POST /api/chat` and `chatTurn` accept `executionPath` (`auto` default / `primary` / `fallback`), validated at HTTP, service and page transport layers.
- `createChatFallback` (`manager/src/fallback/chat-fallback.js`): honest `configured/available/engines` status DTO; tags content events with `fallback:<engineId>`; unconfigured is reported as unavailable instead of inventing state.
- `auto` switches to fallback only after a proven pre-acceptance primary failure (retryable && !indeterminate, no output); pinned sessions never switch and are refused explicit fallback.
- Chat UI: execution path selector (auto/primary/fallback), execution strip showing current path + fallback state, per-message execution path badge; pinned + fallback sends are blocked with a notice.
- Result: 9 new tests, **539/539 Nest tests PASS**, 27/27 smoke READY (`STAGE6.5-IMPLEMENTATION.md`, `STAGE6.5-TEST-REPORT.md`).
- Not verified: real browser engines/web AI sites, Desktop/Web visual E2E, Stage 6.6 three-path consistency, Stage 7 release. Fallback is unconfigured by default.

## Stage 6.6 — Three-Path Consistency Tests (2026-12-22)

Status: IMPLEMENTED — pending Owner Review. Completes Stage 6 (Workstream C).

- Added `manager/test/stage6.6-three-path-consistency.test.mjs` (5 tests): primary vs `web-ai-browser` vs `web-ai-universal` normalized stream contract, tool/secret boundary refusal, cancellation semantics, no-duplicate-generation failover, abort without circuit change.
- Found and fixed a real failover defect: `failover-manager.js` treated every `FALLBACK_ADAPTER_UNAVAILABLE` as proven pre-acceptance, but the browser engine uses that code with `indeterminate: true` for post-acceptance read failures; now guarded with `indeterminate !== true`.
- Verification: 5/5 Stage 6.6 tests, 10/10 Stage 6.4 tests, **544/544 Nest tests PASS**, 27/27 smoke READY.
- Not verified: real browser engines/web AI sites, real providers, Desktop/Web E2E. Stage 6 complete in code/mock terms; real-environment testing is Owner's per Owner instruction.
- Stage 7 (Release, Workstream D) remains NOT STARTED.

## Stock Magpie compatibility mode (2026-12-22, Owner decision "方案2")

Owner found official Magpie 0.1.7042 loads the plugin but the manager page shows the "authenticated Host bridge required" failure because 0.1.7042 has no `window.magpie.bridge.request`, page capability or request nonce. Owner chose option 2: make Nest work on official Magpie without modifying Magpie source.

- `manager/page/boot.js`: still uses the same-origin `window.magpie.service` path when present (stock Web proxy or patched Host); when no Host bridge exists and no service path is given (stock Desktop) it navigates to `http://127.0.0.1:<port>/?source=magpie-page` using the plugin `port` option. Bridged Hosts that omit the service path still fail closed.
- `manager/src/magpie-page/transports.js`: added `createPageServiceTransport` — loopback-only same-origin transport rooted at the page's directory, so stock Web requests stay inside the `/_magpie/plugin/<token>/_magpie/service/` proxy prefix and stock Desktop calls `/api/*` directly. `manager/src/ui/transport-adapter.js` uses the Host bridge when present and falls back to this transport otherwise.
- `manager/src/server/http.js`: absence of `MAGPIE_SERVICE_SECRET` now selects stock compatibility mode instead of refusing to start. Compat mode keeps loopback bind, loopback `Host`, forbidden inbound credentials, body limits and the strict CSP; it allows `Origin: null` plus loopback/`wails.localhost` origins, answers CORS preflight (`OPTIONS` 204) and adds `Access-Control-Allow-Origin: *` to responses. When the secret is present the previous strict secret/Origin rules are unchanged. `MAGPIE_SERVICE_SECRET` present but shorter than 32 chars still throws.
- Stock-mode risk recorded: like Magpie's own stock page service, there is no per-page capability/nonce, so any local process or sandboxed page that passes the loopback Host check can reach the service; the patched Host's Capability/Nonce path remains the stronger mode.
- Tests: new `manager/test/stage2-stock-compat.test.mjs` (4 tests: compat origins/preflight/CORS, foreign host/origin/credential/chunked rejection, CSP + chat validation routing, direct page-service transport). Updated `stage2-page-boot`, `stage2-controller`, `stage2-plugin-manifest` and `stage3.4.4-mock-e2e` missing-secret expectations to the new lifecycle. `npm test` → **549/549 PASS**; `npm run smoke:nest` → 27/27 READY.
- NOT VERIFIED: live run inside official Magpie 0.1.7042 Desktop/Web UI (only Node-level HTTP/boot/transport tests run in this pass); real provider/chat data unchanged.

## Nest Manager UI — Vite + React build (Owner request m18171 item 3, 2026-12-23)

- Source moved to `plugins/magpie-nest/manager/ui/` (Vite 8 + React 19 + @vitejs/plugin-react; devDependencies live only in the nested `ui/package.json`, its own `package-lock.json`; plugin `package.json` stays `dependencies`-free and root lockfile untouched).
- `manager/ui/src/main.jsx` mounts `App.jsx` over the reused zero-render modules (`store.js`, `derive.js`, `i18n.js`, `components/`, `views/{Overview,Providers,Chat,Browser,Activity,Settings}.jsx`, importing existing `manager/src/ui/*` and `manager/src/magpie-page/*` as external `./lib/**` modules).
- Build output stays `manager/web/`: `index.html` (ext 2 scripts `../bridge.js` + `./app.js` type=module, `./styles.css`, `./icon.svg`), `app.js` (115.7 kB), `app-react.js` (564.2 kB, React chunk), `styles.css` (35.4 kB), `icon.svg`; `http.js` `FIXED_STATIC` serves `app-react.js`; CSP unchanged.
- Composer (Owner item 2): controlled React input, `canSendMessage({hasSession, model, draft, busy})` requires an existing session (no auto-create on send), and the send button recomputes on every keystroke (fixes the stale-disabled state bug after a send).
- Slop cleanup (Owner item 4): new project skill `.agents/skills/no-ai-slop/SKILL.md`; removed brand slogans (`MAGPIE CONTROL CENTER`, `NEST CONTROL CENTER`, `ACCOUNT REUSE · 不制造冗余请求`, "清晰视图" hero line, duplicated notice).
- Packaging: `plugins/magpie-nest/package.json` `files` now lists `manager/index.mjs`, `manager/page`, `manager/src`, `manager/web` — the Vite `manager/ui` workspace (incl. `node_modules`) is not published; `manager/test` and `manager/scripts` are not published either.
- Verification: `manager/ui && npm run build` OK; `cd plugins/magpie-nest && npm test` → 554/554 PASS; `npm run smoke:nest` → 27/27 READY; `node manager/test/stage3.4.4-browser-e2e.mjs` → 5/5 real-browser PASS; `npm pack --dry-run` has no `node_modules`/`manager/ui` entries.
- NOT VERIFIED: real Magpie Desktop/WebView rendering of the React build, real Host bridge transport (ad-hoc headless-Chrome load of the built page against the manager stack rendered all 6 views with the expected standalone 404 for `../bridge.js`).

## Page-driven web AI path (方案2) and Manager webpage test tab (2026-12-23)

- New `plugins/magpie-nest/lib/webai/`: `page-driver.mjs` (`chatViaWebPage`, OpenAI-compatible completion or SSE response) and `profiles/{index,chatgpt,deepseek-web}.mjs` (DOM login check, submit, read, stop scripts). Reuses `weblogin/pagefetch.mjs` `withPageSession`/`evaluateInPage` (dedicated CDP profile per channel, not the user's Chrome profile).
- ChatGPT provider (`lib/chatgpt-web/index.mjs`) now drives the logged-in page by default; the reverse-engineered sentinel path stays available with `MAGPIE_NEST_CHATGPT_PROTOCOL=1`. DeepSeek keeps the protocol path by default with the page path behind `MAGPIE_NEST_DEEPSEEK_WEB_PAGECHAT=1`.
- Reference-project details folded in: assistant-answer baseline includes `count` (so a previous answer is never replayed as new), `generating` alone no longer counts as a change, a finished answer needs two identical stable polls, modal/rate-limit error detection, broader input/send/stop selectors (`ProseMirror`, `button[type=submit]`, aria-label stop/send variants).
- Manager HTTP: `GET /api/webai/profiles` and `POST /api/webai/chat` (request validation before any browser launch; SSE passthrough; abort on client close). UI: Chat workspace tabs "Provider 对话" / "网页对话测试"; provider/model/path picker moved into a modal; page requests go through the page transport instead of `fetch`.
- Verification: `cd plugins/magpie-nest && npm test` → **560/560 PASS** (new `manager/test/webai-page-route.test.mjs`, 4 tests); `manager/ui && npm run build` OK; `npm run smoke:nest` → 27/27 READY; `manager/test/stage3.4.4-browser-e2e.mjs` → 5/5 real-browser PASS.
- NOT VERIFIED: live page-driven ChatGPT/DeepSeek run against a logged-in account, attachment/file-paste and image extraction (not implemented), real Magpie Desktop/WebView rendering of the new Chat tabs/modal. Markstream was not added: no dependency install is allowed and the existing safe markdown renderer is reused.
