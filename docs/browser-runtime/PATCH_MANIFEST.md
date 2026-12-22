# Patch Manifest — Stage 0 + Stage 1 + Stage 2 + Stage 2.1 + Stage 2.1.3 + Stage 3.4 + Stage 4 + Stage 5.1 + Stage 5.2 + Stage 5.3 + Stage 5.4 + Stage 5.5 + Stage 5.6 + Stage 6.1 + Stage 6.2

Status: **Stage 0 audit + Stage 1 contracts/config/pin/transport + Stage 2 Control Center UI (PARTIAL) + Nest Manager UI redesign & typed bridge (UI FROZEN) + Stage 2.1 Host security patch (OWNER REVIEW) + Stage 2.1.1 native Desktop verification PASS + Stage 2.1.2 owner review NO-GO + Stage 2.1.3 Host security remediation APPROVED by owner 2026-12-21 (three-artifact chain, authorized-Fork integration PENDING) + Stage 3.1–3.3 PASS + Stage 3.4.2 APPROVED + Stage 3.4.3 APPROVED + Stage 3.4.4 Mock E2E APPROVED — MOCK E2E ONLY (owner, 2026-12-22); Stage 3.4.5 WAITING on authorized Fork + Stage 4 APPROVED — ENGINE STORE FOUNDATION (owner, 2026-12-22; real distribution PENDING) + Stage 5 APPROVED TO START (owner, 2026-12-22) + Stage 5.1 Browser Process Manager IMPLEMENTED — pending Owner Review + Stage 5.2 CDP Connection Manager IMPLEMENTED — pending Owner Review + Stage 5.3 Capability Detection IMPLEMENTED — pending Owner Review + Stage 5.4 Browser Session Lifecycle IMPLEMENTED — pending Owner Review + Stage 5.5 Health & Resource Monitoring IMPLEMENTED — pending Owner Review + Stage 5.6 Nest Manager UI Integration IMPLEMENTED — pending Owner Review + Stage 6.1 Fallback Engine Contract / Capability & Model Mapping IMPLEMENTED — pending Owner Review + Stage 6.2 OmniChat Adapter IMPLEMENTED — pending Owner Review**
Date: 2026-12-22
Repository: `magpie-plugin-pack` (local branch `local` @ `967da85d173bf5393de81a745ab6782ef8e0501a`)
Remotes changed / pushes / PRs / merges / tags: **None**
Existing upstream application source changed: **Host patches stored as documentation artifacts only in this repository; no HUD/Nest/Magpie/OmniChat/Hermes source tracked in this repo was modified. The chain is `patches/stage2.1-magpie-0.1.6863.patch` (12 files, +1706/-68, SHA-256 `f451ba70...`, frozen) → `patches/stage2.1.3-security-magpie-0.1.6863.patch` (11 files, +841/-200, SHA-256 `be0804c5...`) → `patches/stage2.1.3-showwhen-magpie-0.1.6863.patch` (4 files, +104/-2, SHA-256 `1c017600...`), applied only to temporary trees for verification.**
Dependencies or lockfiles changed: **None**

## Files added in Stage 0

| File | Ownership | Change | Reason |
|---|---|---|---|
| `docs/browser-runtime/BROWSER-RUNTIME-AUDIT.md` | Target repo docs | Stage 0 audit | OmniChat/Hermes browser baseline, constraints, data flow, touch list |
| `docs/browser-runtime/MAGPIE-INTEGRATION-AUDIT.md` | Target repo docs | Stage 0 audit | Magpie 0.1.6758 provider data, quotas, gateway pinning, page service/manifest/bridge evidence |
| `docs/browser-runtime/BASELINE-TEST-RESULTS.md` | Target repo docs | Baseline evidence | Exact Stage 0 commands, exit codes, pre-existing failures, live read-only probes; updated with Stage 1D re-run |
| `docs/browser-runtime/PATCH_MANIFEST.md` | Target repo docs | Manifest | This record |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md` | Target repo docs | Status | Stage status, gates, limitations, next action |

## Files added in Stage 1

All under `plugins/magpie-control-center/` unless noted:

| File(s) | Ownership | Change | Reason |
|---|---|---|---|
| `docs/browser-runtime/STAGE1-IMPLEMENTATION.md` | Target repo docs | New evidence record | Stage 1 gate evidence, exact commands/results, explicit NOT RUN items |
| `package.json` | New private package | New Node >=22 ESM package, zero runtime deps, `npm test` | Shared contracts package for Control Center |
| `src/index.js` | New package | Public entrypoint exporting contracts/config/Magpie/page-service APIs | Stage 1 interface surface |
| `src/browser-runtime/contracts/runtime-errors.js` | New package | Redacted error codes/contract errors | Validation and secret-safe diagnostics |
| `src/browser-runtime/contracts/ids.js` | New package | Distinct opaque ID validators/builders | Prevents mixing `accountRef`, `conversationId`, `browserProfileId` |
| `src/browser-runtime/contracts/browser-capabilities.js` | New package | Capability profiles with evidence-gated support | No unsupported browser capability claims |
| `src/browser-runtime/contracts/engine-artifact.js` | New package | Artifact/manifest URL/hash validation | Engine trust boundary |
| `src/browser-runtime/contracts/engine-manifest.js` | New package | Engine manifest validation | Stage 1 engine contract |
| `src/browser-runtime/contracts/browser-provider.js` | New package | Provider contract validation | Stage 1 shared interface |
| `src/browser-runtime/contracts/browser-session.js` | New package | Session contract validation | Stage 1 shared interface |
| `src/browser-runtime/contracts/runtime-events.js` | New package | Runtime event names + secret-key rejection | Avoid leaking credentials in events |
| `src/browser-runtime/contracts/state-machines.js` | New package | Installation/session transition validation | Stage 1 state machines |
| `src/config/defaults.js`, `src/config/schema.js`, `src/config/migrations.js` | New package | Conservative defaults, strict validation/enums, migrations | Safe disabled/read-only defaults |
| `src/magpie/hello.js`, `models.js`, `accounts.js`, `quotas.js`, `route.js`, `parse-utils.js` | New package | Audited DTO parsing/sanitization | Preserve unknown auth, quota error/windows/readAt semantics, summary/full model distinction |
| `src/magpie/data-sources.js` | New package | Data-result DTOs + data-source interfaces + chat account mode normalization | Fresh/stale/unknown/unavailable provenance; no raw pin in auto mode |
| `src/magpie/account-pin-resolver.js`, `src/magpie/chat-gateway.js` | New package | Server-side opaque accountRef resolver and gateway request gate | Fresh roster, on===true + model membership, zero outbound for ineligible, no retry/fallback |
| `src/magpie/fixtures/stage0.js` | New package | Synthetic fixtures shaped from audited Magpie 0.1.6758 responses | Contract tests without secrets or live vendor calls |
| `src/magpie/index.js` | New package | Exports Magpie DTO/resolver/gateway/data-source APIs | Package interface |
| `src/magpie-page/index.js` | New package | Exports page-service transport/security APIs | Package interface |
| `src/magpie-page/transports.js`, `service-client.js`, `web-security.js` | New package | Desktop loopback + Web token-proxy adapters, service client/SSE/reconnect/shutdown, Host/Origin/token/CSP/cookie guards | Separate transports preserving `connect-src 'none'` |
| `test/stage1-contracts-config.test.mjs` | New package tests | Contracts/config/state-machine tests | Stage 1 exit gate |
| `test/stage1a-magpie-fixtures.test.mjs` | New package tests | Fixture/DTO/quota/model/route/account tests | Stage 1A |
| `test/stage1b-account-pin.test.mjs` | New package tests | Resolver/gateway pin safety, zero-outbound, non-fallback tests | Stage 1B |
| `test/stage1c-transport.test.mjs` | New package tests | Transport separation, token/Origin/CSP/SSE/reconnect/shutdown tests | Stage 1C |
| `test/stage1e-data-sources.test.mjs` | New package tests | Data-result/status/interface/mode/count tests | Stage 1 validation |

## Files added in Stage 2

All under `plugins/magpie-control-center/` unless noted:

| File(s) | Ownership | Change | Reason |
|---|---|---|---|
| `docs/browser-runtime/STAGE2-IMPLEMENTATION.md` | Target repo docs | New implementation record | Modules, manifest/bridge integration, actual Desktop/Web call chain, live evidence, Host token security blocker + minimal patch proposal |
| `docs/browser-runtime/STAGE2-TEST-REPORT.md` | Target repo docs | New test report | 70-test package run, live Desktop/Web/security matrix, historical vs new failures, NOT RUN items |
| `package.json`, `index.mjs` | Existing new package from Stage 1 | Manifest extended + single plugin export | Magpie custom Tab registration (`magpie.page`, `providers:list`, port 3487 option) |
| `page/index.html`, `page/boot.js`, `page/boot.css`, `page/icon.svg` | New package | New bridge-only boot page | Reads bridge theme/options/providers and navigates Desktop loopback or Web proxy; no inline scripts |
| `src/server/plugin.js` | New package | New plugin host adapter | Single exported plugin function, port bounds, lifecycle, EADDRINUSE adopt/refuse |
| `src/server/http.js` | New package | New loopback HTTP service | Static allowlist, CSP, Host/Origin/header guards, read-only JSON/SSE routes, stream limit, graceful stop |
| `src/server/service.js`, `src/server/upstream.js` | New package | New read-only gateway client/facade | `MAGPIE_ADDR` loopback normalization, nested API paths, public DTO cache, stale/unavailable, error redaction |
| `src/ui/controller.js`, `src/ui/transport-adapter.js`, `src/ui/view-model.js` | New package | New UI state/data layer | Sequence-gated refresh/stale state, Desktop/Web transport selection, six-view ViewModels, inventory, redaction/preferences/boot parser |
| `web/index.html`, `web/app.js`, `web/styles.css`, `web/icon.svg` | New package | New vanilla UI | Six navigable views, real DTO rendering, disabled Stage 3+ controls, accessible/empty/error states, no third-party framework |
| `test/stage2-controller.test.mjs`, `test/stage2-http-security.test.mjs`, `test/stage2-page-boot.test.mjs`, `test/stage2-plugin-manifest.test.mjs`, `test/stage2-ui-view-model.test.mjs`, `test/stage2-upstream-service.test.mjs` | New package tests | 34 new Stage 2 tests | UI/controller/transport/security/boot/manifest/live-client contracts |

## Files added/updated for Stage 2.1 (implementation and verification)

| File | Ownership | Change | Reason |
|---|---|---|---|
| `docs/browser-runtime/STAGE2.1-HOST-SECURITY-SPEC.md`, `STAGE2.1-EXECUTION-PLAN.md`, `STAGE2.1-AGENT-IMPLEMENTATION-PROMPT.md` | Target repo docs | New spec/plan/prompt | Stage 2.1 security gate, source policy, scope, acceptance matrix and strict agent prompt |
| `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch` | Target repo docs / upstream patch artifact | Unified diff against `yetone/magpie` commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f`; 12 files, +1706/-68, 2153 lines; SHA-256 `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f` | Reproducible Host patch: `pagesession.go`, `pagesession_test.go` (includes concurrency/cleanup/log-redaction tests), `pluginpage.go`, `pageservice.go`, `plugins.go`, `assets/pluginpages.js`, `web_artifacts.go`, `settings_parity_test.go`, `core_budget_test.go`, `pageservice_test.go`, `pluginpage_test.go`, `pluginpanel_test.go` |
| `docs/browser-runtime/STAGE2.1-IMPLEMENTATION.md` | Target repo docs | New implementation record | Source admission, patch design, before/after behavior, file inventory, call chain, limitations |
| `docs/browser-runtime/STAGE2.1-TEST-REPORT.md` | Target repo docs | New test report (updated for Stage 2.1.1) | Commands/exits, 16-row acceptance matrix, live Web/native Desktop evidence, race/security boundary tests, historical vs new failures, NOT RUN |
| `docs/browser-runtime/STAGE2.1.1-DESKTOP-VERIFICATION.md` | Target repo docs | New verification record | Native Desktop screenshots/identity/runtime checks, supplemental Go race/nonce/Origin/path/session/log checks, explicit boundary limits and cleanup |
| `docs/browser-runtime/STAGE2.1.2-OWNER-REVIEW.md` | Target repo docs | New execution specification | Owner review of frozen 12-file patch, Desktop/Web trust-boundary checklist, authorized-fork integration record, regression/rebuild exit conditions and independent Nest design workstream boundary |
| `docs/browser-runtime/evidence/stage2.1.1/` | Target repo docs | New evidence bundle | 10 native Desktop screenshots, runtime log, Go targeted/race logs, Control Center 72-test log, artifact identity |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md` | Target repo docs | Updated | Stage 2.1 OWNER REVIEW status, Stage 2.1.1 PASS, Stage 2.1.2 spec, deliverables, exit-gate evidence, next actions |
| `docs/browser-runtime/PATCH_MANIFEST.md` | Target repo docs | Updated | This Stage 2.1 patch and package file record |
| `docs/browser-runtime/BASELINE-TEST-RESULTS.md` | Target repo docs | Appended | Stage 2.1 exact commands/results/live evidence |
| `docs/browser-runtime/STAGE2.1-HOST-SECURITY-SPEC.md`, `STAGE2.1-EXECUTION-PLAN.md` | Target repo docs | Status lines updated | Reflect implemented patch and PARTIAL verification |
| `plugins/magpie-control-center/src/magpie-page/transports.js` | New private package | Updated Stage 2.1 | Fetch fresh request nonce for mutations/SSE; reject caller nonce headers/queries; fail closed; send decoded service-relative path |
| `plugins/magpie-control-center/src/magpie-page/web-security.js` | New private package | Updated Stage 2.1 | Accept 64-hex CSPRNG page capabilities (`SERVICE_TOKEN_PATTERN`) rather than old short deterministic tokens |
| `plugins/magpie-control-center/test/stage1c-transport.test.mjs` | New package tests | Updated Stage 2.1 | Nonce issuance/replay/forbidden header/query/bad response/encoded path assertions |
| `plugins/magpie-control-center/test/stage2-controller.test.mjs` | New package tests | Updated Stage 2.1 | 64-hex page session token fixture alignment |

### Upstream Host patch file inventory (applied to temporary exact 0.1.6863 source)

| Upstream path | Change | Purpose |
|---|---|---|
| `internal/gui/pagesession.go` | New 368 lines | CSPRNG per-instance capabilities, TTL/revocation, navigation/reload rotation, nonce issuing/atomic consume/binding |
| `internal/gui/pagesession_test.go` | New 903 lines | Lifecycle, concurrent atomic nonce consumption, replay/binding, Origin `null`, path encoding, pruning/cleanup, HTTP, expiry, SSE revocation, two-page/unload, log-redaction tests |
| `internal/gui/pluginpage.go` | +241/-? | Page/panel session lifecycle, open/close endpoints, navigation/reload hooks, document-loaded tracking |
| `internal/gui/pageservice.go` | +108 | Reserved nonce endpoint with CORS null, nonce enforcement/stripping, SSE session cancellation |
| `internal/gui/plugins.go` | +4 | Revoke sessions on plugin mutation/unload |
| `internal/gui/assets/pluginpages.js` | +84/-? | Window page/panel open/close lifecycle and fresh URL handling |
| `internal/gui/web_artifacts.go` | +28 | Separate process-random artifact HMAC secret |
| `internal/cli/settings_parity_test.go` | +2 | Register new open/close API routes |
| `internal/gui/core_budget_test.go` | +2 | Increase core JS budget by 1,990 bytes |
| `internal/gui/pageservice_test.go` | +24 | Request nonce flow in existing service tests |
| `internal/gui/pluginpage_test.go`, `pluginpanel_test.go` | +4 / +6 | Update token fixtures for random per-instance tokens |

The regenerated patch passes both `git apply --check` and `patch -p1 --dry-run` on pristine 0.1.6863 and applies to a tree identical to the tested source (excluding the pristine archive `src.tgz`). No Host binary, dependency or lockfile in the repository was changed. The Stage 2.1 Host patch is stored in this repository as a patch artifact only; it was applied to the temporary exact-source tree `/tmp/magpie-6863` for Go/Web/native Desktop verification and is not committed to an upstream Magpie git branch. The temporary isolated Desktop app, profile, cookies, evidence-copy helpers and processes were removed after capture; the user's existing Magpie process was untouched. Future upstream application must use commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f`; keep the patch isolated and reapply after upstream changes.

## Files added in Stage 2.1.3

| File | Ownership | Change | Reason |
|---|---|---|---|
| `docs/browser-runtime/patches/stage2.1.3-security-magpie-0.1.6863.patch` | Target repo docs | New patch artifact (11 files, +841/-200, SHA-256 `be0804c5334488f0def91caef1ce978c9fe20fa1d0219b42396dbde2a5e8c640`) | F-01…F-06 remediation: Host-brokered page capability/session/nonce, `Origin: null` + wildcard CORS refusal, ping-adoption removal, Host-header allowlist, capability/nonce out of URLs, canonical path for binding and forwarding |
| `docs/browser-runtime/patches/stage2.1.3-showwhen-magpie-0.1.6863.patch` | Target repo docs | New patch artifact (4 files, +104/-2, SHA-256 `1c017600f0a11c9520dee6ecd0c28239e24eb7ed84b4cace53cfa2b5e4d90ca4`) | `magpie.page.showWhen` gating of the plugin page, with its own tests; depends on the two earlier artifacts |
| `docs/browser-runtime/STAGE2.1.3-HOST-SECURITY-REMEDIATION.md` | Target repo docs | New report | Finding→fix→test matrix, per-file inventory, patch-chain integrity, build identity, live Desktop/Web evidence, NOT VERIFIED list, integration ordering |
| `docs/browser-runtime/evidence/stage2.1.3/{host-tests,patch-chain,service-probes,go-focused-tests}.log` | Target repo evidence | Added | Focused Go tests (26 PASS incl. 2 race runs), 3-patch chain reapply with 14 byte-identical files, live service hardening probes, build SHA-256 |
| `docs/browser-runtime/evidence/nest-manager/stage2.1.3-split/` | Target repo evidence | Added 13 screenshots | Desktop overview + six views, `showTab:false` no-tab, both settings-switch states, Web switch off/on, Web tab visible, Web installed-options JSON — all on the rebuilt three-patch chain |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md` | Target repo docs | Updated | Stage 2.1.3 IMPLEMENTED / OWNER REVIEW PENDING; `showWhen` recorded as its own artifact with upstream integration still pending |
| `docs/browser-runtime/PATCH_MANIFEST.md` | Target repo docs | Updated | This inventory |

## Files added in Stage 3.1

| File | Ownership | Change | Reason |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/magpie/chat-contract.js` | Nest Manager | New (≈330 lines) | Chat request model, typed stream events, response accumulator, SSE chunk → typed event mapping; no I/O |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Nest Manager | +2 codes | `CHAT_STREAM_INVALID`, `CHAT_PROVIDER_SWITCH` |
| `plugins/magpie-nest/manager/src/magpie/index.js` | Nest Manager | +6 exports | Public contract surface |
| `plugins/magpie-nest/manager/test/stage3.1-chat-contract.test.mjs` | Nest Manager tests | New | 10 tests: request validation, pin rules, secret refusal, tool-call merging, provider-switch guard, SSE mapping |
| `docs/browser-runtime/STAGE3.1-CHAT-CONTRACT.md` | Target repo docs | New report | Contract surface, enforcement rules, honesty boundaries, verification |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md` | Target repo docs | Updated | Stage 2.1.3 APPROVED + fork integration pending; Stage 3 unblocked, 3.1 done |

## Files added in Stage 3.2

| File | Ownership | Change | Reason |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/magpie/chat-sessions.js` | Nest Manager | New (≈175 lines) | In-memory session store, session-authoritative Auto/Pinned selection, `routeChatTurn` reusing the single gateway |
| `plugins/magpie-nest/manager/src/magpie/index.js` | Nest Manager | +3 exports | `ChatSessionStore`, `buildSessionChatRequest`, `routeChatTurn` |
| `plugins/magpie-nest/manager/test/stage3.2-chat-sessions.test.mjs` | Nest Manager tests | New | 10 tests: store CRUD/bounds, pin rules, selection switch, auto no-header, pinned pin-only, zero outbound, no fallback, cross-session refusal |
| `docs/browser-runtime/STAGE3.2-CHAT-SESSIONS.md` | Target repo docs | New report | Store/routing contract, guarantees table, honest boundaries |

## Files added in Stage 3.3

| File | Ownership | Change | Reason |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/magpie/chat-stream.js` | Nest Manager | New (≈190 lines) | `runChatTurn` async generator: deltas, usage, done, error, cancel, pre-output retry, post-output interruption |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Nest Manager | +1 code | `CHAT_STREAM_INTERRUPTED` |
| `plugins/magpie-nest/manager/src/magpie/index.js` | Nest Manager | +2 exports | `runChatTurn`, `toAssistantMessage` |
| `plugins/magpie-nest/manager/test/stage3.3-chat-stream.test.mjs` | Nest Manager tests | New | 9 tests: deltas, reasoning, tool-call merge, provider switch, pre-output retry, post-output interruption, cancel, error frame, non-streaming |
| `docs/browser-runtime/STAGE3.3-CHAT-STREAM.md` | Target repo docs | New report | Behaviour table, verification, honest boundaries |

## Files added in Stage 3.4 (Chat transport, UI, Mock E2E)

| File | Ownership | Change | Reason |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/magpie-page/chat-stream-adapters.js` | Nest Manager | New | Desktop base64/SSE bridge adapter, Desktop transport, Web tokenized transport, `createTrackedChatTransport` (abort-leak fix) |
| `plugins/magpie-nest/manager/src/magpie-page/chat-service.js` | Nest Manager | New | Page SSE client for `/api/chat` |
| `plugins/magpie-nest/manager/src/server/http.js` | Nest Manager | Updated | `POST /api/chat` (status before first SSE event, body/size limits), session CRUD routes |
| `plugins/magpie-nest/manager/src/server/plugin.js` | Nest Manager | Updated | Missing `MAGPIE_SERVICE_SECRET` degrades to `unavailable` instead of crashing plugin load |
| `plugins/magpie-nest/manager/src/ui/chat-view-model.js` | Nest Manager | New | Chat view model (Markdown-safe rendering, Reasoning/Tool Call separation, retry boundary) |
| `plugins/magpie-nest/manager/src/ui/nest-bridge.js` | Nest Manager | Updated | `chat` API (sessions, send, cancel) |
| `plugins/magpie-nest/manager/web/app.js`, `styles.css` | Nest Manager UI | Updated | Chat workspace view (session list, composer, streaming, copy/scroll) |
| `plugins/magpie-nest/manager/test/stage3-chat-*.test.mjs`, `stage3.4.3-chat-ui.test.mjs` | Nest Manager tests | New | Chat transport/HTTP/UI tests (13 HTTP/transport + 13 UI) |
| `plugins/magpie-nest/manager/test/fixtures/stage3.4.4-harness.mjs`, `stage3.4.4-mock-e2e.test.mjs`, `stage3.4.4-browser-e2e.mjs` | Nest Manager tests | New | Deterministic Mock E2E: 12 Node tests + 5 headless Chrome Fetch checks |
| `docs/browser-runtime/STAGE3.4.*.md` | Target repo docs | New | 3.4.1 audit, 3.4.2 adapters/HTTP, 3.4.3 Chat UI, 3.4.4 Mock E2E plan/report, 3.4.5 real E2E plan |

## Files added in Stage 4 (Engine manifest / installer / store)

| File | Ownership | Change | Reason |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/engine-catalog.js` | Nest Manager | New | Static descriptors for `playwright-chromium`, `chrome-for-testing`, `system-chrome`, `lightpanda`, `obscura`; `createEnginePolicy`; no URLs/checksums/binaries bundled |
| `plugins/magpie-nest/manager/src/browser-runtime/zip-archive.js` | Nest Manager | New | Strict classic-ZIP extractor (store/deflate, CRC32, budgets, zip-slip/symlink containment) |
| `plugins/magpie-nest/manager/src/browser-runtime/system-detect.js` | Nest Manager | New | Read-only Chrome/Chromium detection for darwin/linux/win32 |
| `plugins/magpie-nest/manager/src/browser-runtime/engine-store.js` | Nest Manager | New | Bundle/download install, policy gates, license gate, SHA-256 integrity, `verifyEngine`, upgrade/rollback/uninstall, `resolveEngineStoreRoot` |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager | Updated | Export blocks for the four new modules |
| `plugins/magpie-nest/manager/test/stage4-zip-archive.test.mjs`, `stage4-engine-store.test.mjs` | Nest Manager tests | New | 17 tests (6 ZIP + 11 store) |
| `docs/browser-runtime/STAGE4-IMPLEMENTATION.md`, `STAGE4-TEST-REPORT.md` | Target repo docs | New | Stage 4 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 4 status and inventory |

## Files added in Stage 5.1 (Browser Process Manager)

| File | Ownership | Change | Reason |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/process-manager.js` | Nest Manager | New | Managed browser process lifecycle: fail-closed launch gates (runtime/policy/artifact trust/install/integrity/limits/profile containment), allowlisted child env, array-arg spawn (`shell:false`), ownership records `0600`, exit/crash monitoring, stop escalation, restart, shutdown, ownership-proven orphan reaping |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Nest Manager | Updated | Adds `ENGINE_ARTIFACT_UNTRUSTED`, `PROCESS_NOT_FOUND`, `PROCESS_LAUNCH_FAILED`, `PROCESS_LAUNCH_TIMEOUT`, `PROCESS_LIMIT_REACHED`, `PROCESS_STOP_FAILED` |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager | Updated | Export block for `process-manager.js` |
| `plugins/magpie-nest/manager/test/stage5.1-process-manager.test.mjs` | Nest Manager tests | New | 9 tests (env/args, fail-closed gates, synthetic spawn, exit/crash, SIGKILL escalation + restart, profile containment + limits, launch timeout, orphan reaping) |
| `docs/browser-runtime/STAGE5.1-IMPLEMENTATION.md`, `STAGE5.1-TEST-REPORT.md` | Target repo docs | New | Stage 5.1 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 4 owner approval, Stage 5 approval and Stage 5.1 status |

## Files added in Stage 5.2 (CDP Connection Manager)

| File(s) | Ownership | Change | Reason |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/cdp-connection-manager.js` | Nest Manager runtime | New | Loopback-only CDP endpoint validation, WebSocket connect + `Browser.getVersion` handshake, request/response with timeout, protocol events, disconnect detection, bounded reconnect without command replay, release/shutdown, secret-free snapshots/events |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Nest Manager contracts | Updated | Adds `CDP_ENDPOINT_INVALID`, `CDP_ENDPOINT_NOT_LOOPBACK`, `CDP_CONNECT_FAILED`, `CDP_CONNECT_TIMEOUT`, `CDP_NOT_CONNECTED`, `CDP_REQUEST_INVALID`, `CDP_REQUEST_TIMEOUT`, `CDP_PROTOCOL_ERROR`, `CDP_DISCONNECTED` |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager entry | Updated | Re-exports the CDP connection manager |
| `plugins/magpie-nest/manager/test/stage5.2-cdp-connection-manager.test.mjs` | Nest Manager tests | New | 6 tests (endpoint policy, real loopback WS connect/handshake/send/redaction/release, disconnect+reconnect no replay, bounded/disabled reconnect, concurrent isolation/shutdown, handshake failure/timeouts) |
| `docs/browser-runtime/STAGE5.2-IMPLEMENTATION.md`, `STAGE5.2-TEST-REPORT.md` | Target repo docs | New | Stage 5.2 implementation and test report |
| `docs/browser-runtime/STAGE5.1-IMPLEMENTATION.md` | Target repo docs | Updated | Corrected ownership-token env name to `MAGPIE_NEST_OWNER_TOKEN` (matches `OWNER_TOKEN_ENV`) |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 5.2 status |

## Files added in Stage 5.3 (Capability Detection)

| File(s) | Ownership | Change | Reason |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/capability-detector.js` | Nest Manager runtime | New | 24-capability probe catalog (17 CDP/evaluate probes, 7 not-tested), evidence/evidenceKind/probedAt enforcement, refusal→unsupported, transport fault→unknown, fail-closed normalization |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager entry | Updated | Re-exports capability detector; removes duplicate Stage 5.2 export |
| `plugins/magpie-nest/manager/test/stage5.3-capability-detection.test.mjs` | Nest Manager tests | New | 5 tests: catalog completeness, rich target, degraded target, fail-closed/invalid input, real loopback CDP integration |
| `docs/browser-runtime/STAGE5.3-IMPLEMENTATION.md`, `STAGE5.3-TEST-REPORT.md` | Target repo docs | New | Stage 5.3 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 5.3 status |

## Files added in Stage 5.4 (Browser Session Lifecycle)

| File(s) | Ownership | Change | Reason |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/session-manager.js` | Nest Manager runtime | New | Session lifecycle composition: isolated per-session process/CDP/profile, serialized operations (navigate/evaluate/screenshot), graceful close/terminate, close-during-starting, resource-loss failure, secret-free snapshots/events |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Nest Manager contracts | Updated | Added `SESSION_INVALID_STATE`, `SESSION_START_FAILED`, `SESSION_OPERATION_FAILED` |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager entry | Updated | Re-exports session manager |
| `plugins/magpie-nest/manager/test/stage5.4-browser-session-lifecycle.test.mjs` | Nest Manager tests | New | 8 tests: lifecycle/isolation, operations/serialization, close/terminate, close-during-starting, failure/resource loss, concurrent cancellation isolation, dependency validation, real loopback CDP integration |
| `docs/browser-runtime/STAGE5.4-IMPLEMENTATION.md`, `STAGE5.4-TEST-REPORT.md` | Target repo docs | New | Stage 5.4 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 5.4 status |

## Files added in Stage 5.5 (Health & Resource Monitoring)

| File(s) | Ownership | Change | Reason |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/health-monitor.js` | Nest Manager runtime | New | Read-only health/resource monitor over 5.1/5.2/5.4 managers: fail-closed aggregation, Linux `/proc` VmRSS reader, honest unavailable reasons, optional RSS limit, subscription, injectable periodic timer |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager entry | Updated | Re-exports health monitor |
| `plugins/magpie-nest/manager/test/stage5.5-health-monitor.test.mjs` | Nest Manager tests | New | 6 tests: healthy aggregation, degraded/limits/resource honesty, fail-closed unknown, default Linux reader, timers/subscription, validation |
| `docs/browser-runtime/STAGE5.5-IMPLEMENTATION.md`, `STAGE5.5-TEST-REPORT.md` | Target repo docs | New | Stage 5.5 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 5.5 status |

## Stage 2.1.3 patch-chain boundaries

| Boundary | Status |
|---|---|
| Frozen Stage 2.1 patch | Unchanged, SHA-256 `f451ba70...`, never overwritten by a mixed patch |
| Security artifact ordering | Applies after the frozen patch; `pluginpage.go` hunks are disjoint from the `showWhen` artifact |
| `showWhen` artifact ordering | Applies third; its `pluginpage.go` hunk sits in the gate introduced by the security artifact |
| Chain verification | `git apply --check` clean for all three on pristine 0.1.6863; 14/14 touched files byte-identical to the tested tree |
| 27 channel auth/request implementations | Unchanged; `plugins/magpie-nest/lib/**` not touched |
| Live authenticated provider data | NOT VERIFIED — isolated profiles held no real credentials |
| Upstream integration / push / PR / tag | None |

## Files added/updated for Nest UI & Bridge integration

| File(s) | Ownership | Change | Reason |
|---|---|---|---|
| `docs/browser-runtime/NEST-UI-IMPLEMENTATION.md` | Target repo docs | New implementation record | Nest design integration, six views, bridge surface, security constraints, explicit NOT RUN live visual QA |
| `docs/browser-runtime/NEST-BRIDGE-TEST-REPORT.md` | Target repo docs | New test report | 77/77 package tests, bridge/static-CSP coverage, fixture limits |
| `plugins/magpie-control-center/src/ui/nest-bridge.js` | New private package | New typed page bridge | Wraps existing transport/controller/ViewModel, stale provenance, local settings/activity, gated Chat/Browser |
| `plugins/magpie-control-center/web/index.html`, `web/app.js`, `web/styles.css` | New private package | Replaced UI | Latest Nest design, live-bound rendering, no demo data/external URLs/inline styles/handlers |
| `plugins/magpie-control-center/web/icon.svg`, `page/icon.svg` | New private package | Updated | Exact upstream `magpie-nest/icon.svg` copied locally |
| `plugins/magpie-control-center/page/index.html`, `package.json` | New private package | Updated | Nest branding/titles/icon manifest; boot page text localized |
| `plugins/magpie-control-center/test/stage2-nest-bridge.test.mjs` | New package tests | New tests | Bridge data/stale/gating/settings/activity + static UI CSP constraints |


## Files added/updated for Nest Manager productization

| File(s) | Ownership | Change | Reason |
|---|---|---|---|
| `docs/browser-runtime/NEST-MANAGER-INTEGRATION.md` | Target repo docs | New record | Manager audit, localized names, `设置 → 插件` switch and recovery paths, isolated Desktop/Web live checks, CSP regression fix, explicit NOT VERIFIED items |
| `docs/browser-runtime/NEST-MANAGER-TEST-REPORT.md` | Target repo docs | New report | 380/380 Nest tests, 27/27 channel smoke, 35/35 site-check, isolated Desktop/Web live checks, requirement matrix and NOT RUN list |
| `docs/browser-runtime/NEST-MANAGER-VISUAL-BASELINE.md` | Target repo docs | New record | Frozen UI contract: six nav entries, brand strings, icon hashes, settings-entry consistency, CSP ownership, change rules |
| `plugins/magpie-nest/package.json` | Existing plugin manifest | Updated | Localized `magpie.page.titles`; `settings.html` declared in both `settings` and `provider` panel slots with localized titles; original icon/page/options preserved |
| `plugins/magpie-nest/manager/page/index.html`, `boot.js` | Existing Manager (moved from control-center) | Updated | Localized Nest branding/boot/error strings for six Magpie locales |
| `plugins/magpie-nest/manager/page/settings.html`, `settings.js` | Existing Manager | Updated | Localized plugin/provider settings panel; `showTab` read/write through Host bridge; honest save status; panel usable while tab hidden |
| `plugins/magpie-nest/manager/web/index.html`, `app.js` | Existing Manager | Updated | Removed blocking meta CSP (Host header CSP is authoritative; fixes unstyled Wails frame); Host-language brand/title/sidebar/breadcrumb localization; settings language row reflects Host locale |
| `plugins/magpie-nest/manager/test/stage2-plugin-manifest.test.mjs`, `stage2-page-boot.test.mjs` | Manager tests | Updated | Localized names/`settings`+`provider` panels/switch recovery/zh-TW boot coverage; manifest asserts 28 exports and no internal service name in UI |
| `docs/browser-runtime/evidence/nest-manager/{desktop,web,settings,csp}/` | Target repo evidence | Added screenshots + header captures | Isolated Desktop/Web live checks: settings switch on/off (both surfaces), tab visible/hidden, Desktop overview connected, actual page/service CSP headers with tokens redacted |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md` | Target repo docs | Updated | Manager productization status, audit findings, tests and explicit NOT VERIFIED items |
| `docs/browser-runtime/PATCH_MANIFEST.md` | Target repo docs | Updated | This productization inventory |

## Nest Manager productization boundaries

| Boundary | Status |
|---|---|
| 27 channel auth/request implementations | Unchanged; `plugins/magpie-nest/lib/**` not touched |
| Frozen Stage 2.1 Host patch | Unchanged (SHA-256 `f451ba70...`); `showWhen` absent from it, and supplied by its own third artifact |
| Host `showWhen` support | Recorded as `patches/stage2.1.3-showwhen-magpie-0.1.6863.patch`; live Desktop/Web tab hiding verified on the rebuilt three-patch chain; upstream integration still the owner's decision |
| `manager/web/index.html` meta CSP | Removed; Host response header CSP remains authoritative |
| Original `magpie-nest/icon.svg` | Copied byte-identically to `manager/page/icon.svg` and `manager/web/icon.svg` |
| Chat / Browser install-start-uninstall | Not enabled |
| Dependencies / lockfiles | Unchanged |

### Revert for Nest Manager productization

- Remove `plugins/magpie-nest/manager/` and remove the `MagpieNestManagerPlugin` export plus `magpie.page`/`magpie.panels`/manager options from `plugins/magpie-nest/package.json`/`index.mjs` if reverting the whole Manager integration; update `scripts/site-check.mjs`, README/docs data and export-count tests back to 27.
- Docs: remove `NEST-MANAGER-INTEGRATION.md` and `NEST-MANAGER-TEST-REPORT.md` and revert the Nest Manager section in `IMPLEMENTATION-STATUS.md`/this manifest.
- Frozen Stage 2.1 patch and `/tmp` Host files are unaffected by this productization.

## Upstream ownership and boundaries

| Upstream | Touched? | Notes |
|---|---|---|
| `yetone/magpie` (`v0.1.6863`; commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f`) | Host patch artifact only (not upstream push/commit) | Exact source admitted via release binary/tag/archive checksums and `vcs.modified=false`; patch applied to temporary extracted source `/tmp/magpie-6863` for tests/live verification. No installed binary, config, auth or secret files modified; no upstream push/PR/tag |
| `omnichat-harness` | No | Read-only baseline execution (`bun test` with existing node_modules); no dependency install/lockfile change |
| `hermes-web-clis` | No | Read-only audit; no dependencies installed |
| `magpie-community/plugins` `packages/chat` | No | Reference-only inspection; no dependency added |
| `magpie-plugin-pack` existing code | No | Existing HUD/Nest application sources untouched; tests/check run only |

## Revert instructions

- Stage 1+2+2.1 package: delete `plugins/magpie-control-center/` (all files are new untracked additions; no existing package source references it).
- Stage 2.1 Host patch artifact: delete `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch`; upstream Magpie source was only patched under `/tmp/magpie-6863`, not in this repository.
- Stage 0+1+2+2.1.1 documentation and evidence: delete `docs/browser-runtime/`.
- No dependencies, lockfiles, generated binaries, database, or upstream repositories need reverting. `/tmp/stage1d-*.log`, `/tmp/stage2-*`, temporary Magpie profiles/logs and other `/tmp` evidence are outside the repository; temporary Web/Desktop/Chrome processes were stopped; the isolated Stage 2.1.1 Desktop profile and temporary app directory `/tmp/magpie-stage211` were removed; the user's existing Magpie process was untouched.

## Files added/updated in Stage 5.6 (Nest Manager UI Integration)

| File | Area | Change | Purpose |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/runtime-status.js` | Nest Manager runtime | New | Safe read-only browser runtime status DTO over optional 5.1/5.2/5.4/5.5 managers; unavailable when unconfigured; strips paths/pids |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager runtime | Updated | Re-exports `runtime-status.js` |
| `plugins/magpie-nest/manager/src/server/service.js` | Nest Manager runtime | Updated | `browserRuntime` option; snapshot adds top-level `browser` |
| `plugins/magpie-nest/manager/src/server/plugin.js` | Nest Manager runtime | Updated | Default `engineStore` wiring with `DEFAULT_CONFIG`; injectable `browserRuntime` |
| `plugins/magpie-nest/manager/src/ui/view-model.js` | Nest Manager UI | Updated | `describeBrowserRuntime(browserStatus, config)`; `buildRuntimeView` unchanged |
| `plugins/magpie-nest/manager/src/ui/nest-bridge.js` | Nest Manager UI | Updated | `browser.listEngines()` reads snapshot `browser` status |
| `plugins/magpie-nest/manager/web/app.js` | Nest Manager UI | Updated | Browser Runtime page renders live read-only engine/health status |
| `plugins/magpie-nest/manager/test/stage5.6-browser-ui-integration.test.mjs` | Nest Manager tests | New | 5 tests |
| `docs/browser-runtime/STAGE5.6-IMPLEMENTATION.md`, `STAGE5.6-TEST-REPORT.md` | Target repo docs | New | Stage 5.6 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 5.6 status |

Verification: 5/5 Stage 5.6 tests, 506/506 Nest tests, 27/27 channel smoke. No dependencies/lockfiles changed; no 27-channel files touched; no Host patches touched.

## Files added/updated in Stage 6.1 (Fallback Engine Contract, Capability & Model Mapping)

| File | Area | Change | Purpose |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/fallback/contracts.js` | Nest Manager runtime | New | Fallback engine ids, capability vocabulary/evidence rules, process-isolated adapter contract, request/event normalization reusing Stage 3.1 chat rules |
| `plugins/magpie-nest/manager/src/fallback/provider-capability-mapping.js` | Nest Manager runtime | New | Source-audit capability map for all 27 Nest providers; fail-closed unknown provider |
| `plugins/magpie-nest/manager/src/fallback/model-registry.js` | Nest Manager runtime | New | Model registry with model-over-provider capability resolution, no guessing |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager runtime | Updated | Re-exports fallback modules |
| `plugins/magpie-nest/manager/test/stage6.1-fallback-contracts.test.mjs` | Nest Manager tests | New | 7 tests |
| `docs/browser-runtime/STAGE6.1-IMPLEMENTATION.md`, `STAGE6.1-TEST-REPORT.md` | Target repo docs | New | Stage 6.1 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 6.1 status |

Verification: 7/7 Stage 6.1 tests, 513/513 Nest tests, 27/27 channel smoke. No dependencies/lockfiles changed; no 27-channel files touched; no Host patches touched; no adapters/processes started.

## Files added/updated in Stage 6.2 (OmniChat Adapter)

| File | Area | Change | Purpose |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/fallback/process-client.js` | Nest Manager runtime | New | JSON-line process client for fallback engines (`shell:false`, explicit env, strict framing/timeouts/cancel) |
| `plugins/magpie-nest/manager/src/fallback/omnichat-adapter.js` | Nest Manager runtime | New | OmniChat adapter factory over the process client |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Nest Manager runtime | Updated | Four `FALLBACK_ADAPTER_*` error codes |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager runtime | Updated | Re-exports process client and OmniChat adapter |
| `plugins/magpie-nest/manager/test/stage6.2-omnichat-adapter.test.mjs` | Nest Manager tests | New | 6 tests |
| `docs/browser-runtime/STAGE6.2-IMPLEMENTATION.md`, `STAGE6.2-TEST-REPORT.md` | Target repo docs | New | Stage 6.2 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 6.2 status |

Verification: 6/6 Stage 6.2 tests, 519/519 Nest tests, 27/27 channel smoke. No dependencies/lockfiles changed; no 27-channel files touched; no Host patches touched.

## Files added/updated in Stage 6.3 (Universal Web API Adapter)

| File | Area | Change | Purpose |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/fallback/universal-web-api-adapter.js` | Nest Manager runtime | New | Universal Web API adapter over the Stage 6.2 process client |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager runtime | Updated | Re-exports the Universal Web API adapter |
| `plugins/magpie-nest/manager/test/stage6.3-universal-web-api-adapter.test.mjs` | Nest Manager tests | New | 4 tests |
| `plugins/magpie-nest/manager/scripts/real-engine-smoke.mjs` | Nest Manager script | New | Operator-run real engine download/install/verify/CDP smoke |
| `docs/browser-runtime/STAGE6.3-IMPLEMENTATION.md`, `STAGE6.3-TEST-REPORT.md`, `STAGE-REAL-ENGINE-SMOKE-REPORT.md` | Target repo docs | New | Stage 6.3 and real engine smoke reports |
| `docs/browser-runtime/evidence/stage-real-engines/*.log` | Target repo evidence | New | Real engine download/install/CDP smoke logs |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 6.3 status; Workstream A Stage 3.4.5 dropped by owner policy |

Verification: 4/4 Stage 6.3 tests, 523/523 Nest tests, 27/27 channel smoke; real engine smoke (Lightpanda 1.0.10, Obscura 0.2.9) executed on macOS arm64. No dependencies/lockfiles changed; no 27-channel files touched; **no Host patches modified or applied** (owner policy 2026-12-22: Workstream A dropped; patches remain archived only).

## Files added/updated in Stage 6.4 (Fallback Health / Circuit Breaker / Failover)

| File | Area | Change | Purpose |
|---|---|---|---|
| `plugins/magpie-nest/manager/src/fallback/circuit-breaker.js` | Nest Manager runtime | New | Lazy closed/open/half-open circuit breaker with probe release |
| `plugins/magpie-nest/manager/src/fallback/health-manager.js` | Nest Manager runtime | New | Explicit probe health tracking (unknown default, timeout, error code) |
| `plugins/magpie-nest/manager/src/fallback/failover-manager.js` | Nest Manager runtime | New | Fail-closed engine selection and safe pre-acceptance-only failover |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Nest Manager runtime | Updated | Adds `FALLBACK_NO_ENGINE_AVAILABLE` |
| `plugins/magpie-nest/manager/src/index.js` | Nest Manager runtime | Updated | Re-exports Stage 6.4 modules |
| `plugins/magpie-nest/manager/test/stage6.4-failover.test.mjs` | Nest Manager tests | New | 10 tests |
| `docs/browser-runtime/STAGE6.4-IMPLEMENTATION.md`, `STAGE6.4-TEST-REPORT.md` | Target repo docs | New | Stage 6.4 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Target repo docs | Updated | Stage 6.4 status |

Verification: 10/10 Stage 6.4 tests, 533/533 Nest tests, 27/27 channel smoke. No dependencies/lockfiles changed; no 27-channel files touched; no Host patches touched; no real fallback engine processes started.


## Stage 6.2/6.3 rework (Nest-native web AI browser fallback, 2026-12-22)

Owner correction (m16752): fallback migrates browser/web-AI interaction capability instead of embedding/copying OmniChat or Universal Web API projects.

| File | Change |
|---|---|
| `plugins/magpie-nest/manager/src/fallback/web-ai-site-profiles.js` | New — Nest-owned site profiles and DOM page scripts |
| `plugins/magpie-nest/manager/src/fallback/web-ai-browser-engine.js` | New — Stage 5 browser-session-driven web AI engine |
| `plugins/magpie-nest/manager/src/fallback/web-ai-browser-adapter.js` | New — `web-ai-browser` adapter factory |
| `plugins/magpie-nest/manager/src/fallback/web-ai-universal-adapter.js` | New — `web-ai-universal` adapter factory (explicit site profile) |
| `plugins/magpie-nest/manager/src/fallback/process-client.js`, `omnichat-adapter.js`, `universal-web-api-adapter.js` | Removed — external project process shells |
| `plugins/magpie-nest/manager/src/fallback/contracts.js` | Updated — engine ids |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Updated — `FALLBACK_LOGIN_REQUIRED` |
| `plugins/magpie-nest/manager/test/stage6.2-web-ai-browser-adapter.test.mjs`, `stage6.3-web-ai-universal-adapter.test.mjs` | New — 7 tests total; old process tests removed |
| `docs/browser-runtime/STAGE6.2-*`, `STAGE6.3-*`, `IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Updated |

Verification: 530/530 Nest tests, 27/27 smoke; real site/browser NOT verified.

## Files added/updated in Stage 6.5 (Chat Fallback Integration & UI Execution Path)

| File | Change |
|---|---|
| `plugins/magpie-nest/manager/src/fallback/chat-fallback.js` | New — fallback status facade and chat delegation |
| `plugins/magpie-nest/manager/src/fallback/failover-manager.js` | Updated — `onEngine` callback |
| `plugins/magpie-nest/manager/src/magpie/chat-stream.js` | Updated — internal retryable/indeterminate metadata on raw error event |
| `plugins/magpie-nest/manager/src/magpie-page/chat-service.js` | Updated — `executionPath` validation and transport |
| `plugins/magpie-nest/manager/src/server/http.js` | Updated — `executionPath` validation |
| `plugins/magpie-nest/manager/src/server/service.js` | Updated — fallback facade, snapshot fallback, auto/primary/fallback chatTurn |
| `plugins/magpie-nest/manager/src/server/plugin.js` | Updated — passes fallback config to service |
| `plugins/magpie-nest/manager/src/index.js` | Updated — exports chat-fallback |
| `plugins/magpie-nest/manager/src/ui/view-model.js` | Updated — fallback/execution path views |
| `plugins/magpie-nest/manager/web/app.js`, `web/styles.css` | Updated — path selector, execution strip, message path badges |
| `plugins/magpie-nest/manager/test/stage6.5-chat-fallback-integration.test.mjs` | New — 9 tests |
| `docs/browser-runtime/STAGE6.5-IMPLEMENTATION.md`, `STAGE6.5-TEST-REPORT.md` | New — stage reports |

Verification: 9/9 Stage 6.5 tests, 539/539 Nest tests, 27/27 channel smoke. No dependencies/lockfiles changed; no 27-channel files touched; no Host patches touched.

## Files added/updated in Stage 6.6 (Three-Path Consistency Tests)

| File | Change |
|---|---|
| `plugins/magpie-nest/manager/src/fallback/failover-manager.js` | Updated — indeterminate `FALLBACK_ADAPTER_UNAVAILABLE` no longer triggers failover |
| `plugins/magpie-nest/manager/test/stage6.6-three-path-consistency.test.mjs` | New — 5 tests |
| `docs/browser-runtime/STAGE6.6-IMPLEMENTATION.md`, `STAGE6.6-TEST-REPORT.md` | New |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Updated |

Verification: 5/5 Stage 6.6 tests, 544/544 Nest tests, 27/27 channel smoke.
