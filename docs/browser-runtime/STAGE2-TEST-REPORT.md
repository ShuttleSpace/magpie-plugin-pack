# Stage 2 Test Report — Control Center UI & Host Integration

Date: 2026-12-20
Scope: `plugins/magpie-control-center/` Stage 2 tests and live Magpie 0.1.6863 integration checks. No secrets, account identities, pins, cookies, or real token paths are recorded here.

## Package unit tests

Command (representative run; log `/tmp/stage2-final-pkg-test.log`):

```text
cd plugins/magpie-control-center && npm test
```

Result: **exit 0; 70 tests, 70 pass, 0 fail, 0 skipped** (36 Stage 1 + 34 Stage 2 tests).

| Test file | Tests | Result / focus |
|---|---:|---|
| `test/stage1-contracts-config.test.mjs` | 36 total across Stage 1 files | PASS — shared contracts, config, state machines |
| `test/stage2-controller.test.mjs` | 5 | PASS — sequence gating, failed refresh keeps stale snapshot, timeout/unavailable, shutdown/listener cleanup |
| `test/stage2-http-security.test.mjs` | 5 | PASS — static whitelist, CSP, Host/Origin, forbidden headers/method/body, session query, SSE and shutdown |
| `test/stage2-page-boot.test.mjs` | 7 | PASS — manifest/bridge/options/providers:list, Desktop vs Web target, invalid URL/non-loopback handling, boot hash bounds |
| `test/stage2-plugin-manifest.test.mjs` | 6 | PASS — single plugin export, manifest fields, port validation, lifecycle, adopt matching service, refuse unrelated listener |
| `test/stage2-ui-view-model.test.mjs` | 8 | PASS — Enabled/Unknown, unknown auth, quota independent windows/readAt/error, search/filter/stale/unknown, overview/runtime inventory/activity redaction/preferences |
| `test/stage2-upstream-service.test.mjs` | 3 | PASS — `MAGPIE_ADDR` loopback normalization, nested Magpie paths/traversal rejection, public snapshot uses real nested paths and omits pins |

Focused Stage 2 files were also run individually; totals matched: 5+5+7+6+8+3 = 34 tests, all exit 0.

## Live integration checks (Magpie 0.1.6863)

Magpie source read for security audit is a local clone of tag `v0.1.6854` (`/tmp/magpie-6854/internal/gui/pluginpage.go`, `pageservice.go`); live behavior was verified against the installed/running Magpie 0.1.6863. Source line claims below are from the `v0.1.6854` tag checkout and should be rechecked against 0.1.6863 if a Host patch is prepared.

| Required live test | Result | Evidence |
|---|---|---|
| 1. Real Magpie custom Tab registration | PASS | Temporary host profile loaded package; single export started loopback service on 3487; manifest page/icon/title/service fields used by Host |
| 2. Desktop Loopback communication | PASS | Magpie 0.1.6863 Desktop embedded page loaded Control Center from loopback service; six views rendered; real gateway DTOs displayed; CSP/Host/Origin observed |
| 3. Real Magpie Web embedding | PASS | Magpie Web 0.1.6863 on 127.0.0.1:3491 loaded the Control Center iframe/page with real data; no mock fallback |
| 4. Web Token Proxy communication | PASS | Web page service requests used `window.magpie.service` proxy path; bad token/path and Origin probes rejected at the expected layer |
| 5. Web SSE transmission | PASS | Proxy `/api/events` returned `text/event-stream`; observed `retry: 5000` + `event: ready`; heartbeat/reconnect contract covered by tests |
| 6. Page refresh and Host service reconnect | PASS | Chrome reload reloaded the page and service; host restart/reload lifecycle exercised; matching-service adoption and mismatch refusal covered by unit tests |

Desktop and Web processes were temporary isolated profiles. Headless Chrome, temporary Magpie Web and plugin-host processes were stopped after the checks; the existing user Magpie gateway process was left untouched. Temporary token values and account details are not copied into reports.

### Security test matrix

| Required check | Result | Evidence |
|---|---|---|
| Invalid Token | PASS (package + Host) | Unit transport/service tests reject malformed token; live wrong/absent 32-hex token and malformed proxy path returned 404 (no credentials) |
| Expired Token | **NOT TESTABLE / BLOCKED** | Magpie 0.1.6863 host `pageToken` uses process-wide HMAC secret and `servePluginPage` equality check only (`pluginpage.go:54-68`, `369-394`); no expiry exists to test |
| Wrong Origin | PASS | Live proxy with foreign Origin returned 403; `http.js` allows only none/`null`/exact bound loopback/Wails origin; test covers rejection |
| Host validation failure | PASS | Unit HTTP tests reject non-loopback/bad port Host; live service only bound `127.0.0.1` |
| Cookie must not be forwarded | PASS | Transport/fetch rejects Cookie; `http.js` rejects inbound Cookie; live proxy strips cookie before forwarding; upstream client sends no Cookie |
| CSP not accidentally relaxed | PASS | Static UI CSP checked for `default-src 'none'` and exact `connect-src 'self' http://127.0.0.1:<port>`; boot page remains `connect-src 'none'`; live proxy generated rewritten service CSP with sandbox |
| Cross-page Token reuse | **BLOCKED (same root cause as expiry)** | Token is deterministic per page spec for the process (`pageToken(spec)`); same token path is reusable across reloaded/page contexts. Live reload showed unchanged token; no Host session binding exists |
| Error/log redaction | PASS | Unit tests cover `safeErrorMessage` bounded text/secret patterns, Activity message redaction and preference bounds; no token/cookie/pin in UI or logs |

**Token security conclusion:** the requested expiry/session-association/anti-replay/cross-page requirements are unmet because the existing Magpie Host provides no such primitives. See `STAGE2-IMPLEMENTATION.md` for exact source lines, live reload/replay observation, impact, and a minimal upstream patch proposal. This is a real blocker, not a deferred feature: Stage 2 is **PARTIAL**.

## Historical baseline vs new failures

### Stage 2 package (new)

- `plugins/magpie-control-center npm test`: **70/70 pass** (new tests all pass).
- No test was skipped or weakened to obtain this result.
- Existing HUD/Nest sources were not edited.

### Historical target baseline (not introduced by Stage 2)

- Stage 0/1 recorded `plugins/magpie-hud/test/tools-contract.test.mjs:161` `list_quotas` failure (`no_plan_limits` vs `failed`) and flaky/hanging pageservice tests (`test/pageservice.test.mjs`), including Stage 1D targeted rerun timeout. Re-read `BASELINE-TEST-RESULTS.md` for exact historical commands and counts.
- A fresh Stage 2 attempt at root `npm test` was run with a 180 s cap and log `/tmp/stage2-final-root-test.log`:
  - root gates (site-check, marketplace docs, CLI) passed;
  - new `magpie-control-center` workspace ran 70/70 pass;
  - the process then entered the existing `magpie-hud` suite and **timed out after 180 s** while running pageservice tests. Partial log showed 2 `pageservice` failures (`page service serves /api/quotas...`, `page service caches /api/state...`), the same flaky/hanging area recorded in Stage 1D. Exit status and complete root summary are unavailable because the command was killed at the cap; this is recorded as historical HUD instability, not claimed as a pass or as a Stage 2 package failure.
- HUD `npm run check`, Nest `300/300`, OmniChat `80/87`, Hermes/Magpie Go `NOT RUN` remain as recorded in Stage 1D; Stage 2 did not change those areas.

## Unexecuted tests and reasons

| Item | Status | Reason |
|---|---|---|
| Expired token validation test | NOT RUN / BLOCKED | No expiry mechanism exists in Magpie Host source/runtime |
| Cross-page token reuse isolation test | NOT RUN / BLOCKED | Host issues deterministic per-spec token; no page-session binding in Host |
| Live vendor Chat request/stream | NOT RUN | Stage 2 explicitly forbids real Chat; UI controls disabled; Stage 3 dependency |
| Account enable/disable/delete | NOT RUN | Forbidden in Stage 2; no mutation handlers implemented |
| Browser engine download/install/launch | NOT RUN | Stages 4–5 dependency; runtime inventory is read-only Unknown |
| Magpie Go unit tests | NOT RUN | No Magpie Go source checkout under the target repo; only tag source files for read-only audit were used |
| HUD/Nest/OmniChat/Hermes full suites | NOT RUN beyond recorded root partial log | Out of Stage 2 scope; no source changes; historical failures remain documented |
| Visual pixel/accessibility full audit across every browser/theme | NOT RUN | Embedded Desktop/Web smoke and DOM/ARIA smoke covered; no cross-platform visual claim |

## Exit status

**PARTIAL** — all new unit tests pass and Desktop/Web embedding plus real DTOs, SSE, reload and lifecycle were exercised, but the mandatory Host token expiry/session/anti-replay/cross-page security property is not available in Magpie 0.1.6863. Stage 3 work must not start until the owner reviews this blocker and either accepts a scoped exception or lands the Host patch first.
