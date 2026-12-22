# Stage 1 Implementation Evidence

Date: 2026-12-20
Repository: `magpie-plugin-pack`, branch `local` @ `967da85d173bf5393de81a745ab6782ef8e0501a`
Scope: Stage 1 shared contracts, config/state machines, Magpie data-source DTOs, account-pin safety and page-service transport contracts. No UI, browser engine installation, Chrome facade, or live vendor Chat request was added.

## Source layout

All new application code is under `plugins/magpie-control-center/`; no existing application file was modified.

| Area | Files | What is implemented |
|---|---|---|
| Runtime contracts | `src/browser-runtime/contracts/*.js` | Session-domain IDs (`accountRef`, `conversationId`, `browserProfileId` kept distinct), capability evidence/profile, engine artifact + manifest validation, provider/session shapes, redacted errors/events, installation and session state machines |
| Config | `src/config/{defaults,schema,migrations}.js` | Conservative defaults, strict enums, unknown-key/future-version rejection, migration and clone helpers |
| Magpie DTOs | `src/magpie/{hello,models,accounts,quotas,route,data-sources,parse-utils}.js`, `src/magpie/fixtures/stage0.js` | Synthetic audited fixtures; `models=1` (summary IDs) vs `models=full`; missing auth fields kept `unknown` and `on` mapped only to `enabled`; quota `error`, independent `windows`, validated `readAt`, no `lastServedAt` freshness substitution; route pin/secret fields stripped; `createDataResult` statuses `fresh/stale/unknown/unavailable`; data-source interfaces `ProviderCatalogSource`, `AccountSource`, `ModelCatalogSource`, `QuotaSource`, `ChatGatewayClient` |
| Pin safety | `src/magpie/account-pin-resolver.js`, `src/magpie/chat-gateway.js` | Server-side opaque `accountRef` → canonical pin resolution; fresh roster read before each pinned request; requires `on === true` and explicit compatible model before attaching `X-Magpie-Account`; auto omits the header; no caller-supplied pin header; pinned 403/404/429 never retried or fell back; ineligible selections make zero outbound requests |
| Page service transport | `src/magpie-page/{transports,service-client,web-security}.js` | Separate Desktop loopback and Web token-proxy transports behind one service client contract; token/path/Host/Origin checks; cookie/origin stripping; proxy URL prefix binding; CSP rewrite preserving `connect-src 'none'`; SSE framing, `Last-Event-ID` reconnect and shutdown abort |
| Entry points | `package.json`, `src/index.js`, `src/magpie/index.js`, `src/magpie-page/index.js` | Private Node >=22 ESM package; no third-party runtime dependencies |

## Stage 1 mandatory sub-gates

| Sub-gate | Result | Evidence |
|---|---|---|
| 1A DTO/endpoint fixtures | PASS | `test/stage1a-magpie-fixtures.test.mjs`: exact `/api/hello`; summary/full model cross-rejection; unknown auth/unvalidated `on` handling; quota errors, independent windows, invalid `readAt`; route sanitization; counts taken from fixture rows, not response constants |
| 1B account-pin safety | PASS | `test/stage1b-account-pin.test.mjs`: opaque `accountRef` hides pins and list output has no pins; fresh-roster resolver rejects stale/off/unknown/mismatch; malformed/unavailable roster fails closed; gateway sends pin only in pinned mode; ineligible paths produce zero outbound calls; 403/404/429 no retry/fallback; network failure indeterminate |
| 1C page-service transports | PASS (source contract) | `test/stage1c-transport.test.mjs`: separate loopback/token-proxy adapters; token validation and path/traversal/cookie/origin guards; `Origin: null`; CSP `connect-src 'none'` preserved; prefix URL building; SSE split-CRLF/multiline/comments/ids/retry; reconnect `Last-Event-ID`; shutdown aborts and stops reconnect |
| 1D baseline normalization | PASS with documented baseline blockers | See `BASELINE-TEST-RESULTS.md` Stage 1D section; no HUD/Hermes/OmniChat source was modified |

## Commands and observed results

- `cd plugins/magpie-control-center && npm test` → **exit 0**, 36 tests, 36 pass, 0 fail.
- Root `npm test` after adding the package → **exit 1** only because of pre-existing HUD failure (`test/tools-contract.test.mjs:161`); new package 36/36 pass, Nest 300/300 pass. Log `/tmp/stage1d-root-test.log`.
- `cd plugins/magpie-hud && npm run check` → **exit 0** (honesty 80 sessions/0 violations; packaging 143 files, 605,872 bytes, scripts parse, relative assets).
- `cd plugins/magpie-nest && npm test` → **exit 0**, 300/300 pass.

## Explicit limitations / NOT RUN

- **TOCTOU pin limitation:** local validation can race a concurrent Magpie settings change; without server-side enforcement the plugin cannot guarantee a pin is rejected after validation. No claim is made that this risk is eliminated.
- **Live vendor Chat / real embedded Desktop-Web iframe:** NOT RUN. Stage 1 tests use mocks/local adapters only; dependent UI remains absent/disabled until later stages.
- **OmniChat baseline:** `bun test` with existing `node_modules` ran 87 tests across 11 files: 80 pass, 7 fail (server task route tests). Dependency restoration was not performed because repository rules forbid installing dependencies or changing lockfiles; Bun available is 1.3.13 while OmniChat declares `bun@1.3.14`. These failures are recorded as baseline blockers, not fixed or suppressed.
- **Magpie Go tests:** NOT RUN — no Magpie source checkout under `/Users/humphrey/Project/FrontEnd/Fork`; only installed CLI `0.1.6854` exists. No Go source was changed.
- **Hermes Python tests:** NOT RUN — repository has no automated test files and Python 3.14.7 has no `pytest` module. No dependencies installed.
- **Page Service flaky test:** standalone `node --test test/pageservice.test.mjs` was repeated; two runs showed two failures and did not exit within 10 s, one run passed 13/13. Full HUD baseline had 322/323 pass with only the tools-contract failure. Not modified.

## Stage 1 exit gate

**PASS (with documented baseline blockers and live/embedded NOT RUN)** — contracts validate, state machines and IDs are unambiguous, DTO/quota semantics are fixture-tested, pin gate is server-side and zero-outbound for ineligible accounts, non-fallback behavior is proven, and transports are separate with CSP/cookie/origin tests. Stage 2 may proceed only with its own scope; no UI or engine claim is made here.
