# Stage 5.3 — Capability Detection — Test Report

Date: 2026-12-22
Status: **5/5 new tests PASS; 487/487 Nest tests PASS; 27/27 Provider smoke READY.**

## Commands and results

```
cd plugins/magpie-nest && node --test manager/test/stage5.3-capability-detection.test.mjs
ℹ tests 5
ℹ pass 5
ℹ fail 0
ℹ duration_ms 81.9945
```

```
cd plugins/magpie-nest && npm test
ℹ tests 487
ℹ pass 487
ℹ fail 0
ℹ duration_ms 1094.628041
```

```
npm run smoke:nest
27/27 channels READY (exit 0)
```

## Test coverage (`manager/test/stage5.3-capability-detection.test.mjs`)

| # | Test | Verifies |
|---|---|---|
| 1 | probe catalog completeness | catalog keys equal the 24 `CAPABILITY_KEYS`; frozen descriptors; 7 `not-tested` entries carry a reason and no `run`; 17 probe entries carry `run`; `createUnknownCapabilityProfile()` marks every key `not-tested` (nothing supported by default) |
| 2 | rich CDP target | mock `send` satisfying all 17 probes → `supported: 17, not-tested: 7, unsupported: 0, unknown: 0`; every supported entry has `evidence`, `evidenceKind: "probe"`, fixed `probedAt`; not-tested entries have `probedAt: null`; profile passes `normalizeCapabilityProfile`; cleanup calls observed (`Target.disposeBrowserContext("ctx-probe-1")`, `Network.disable`, `Fetch.disable`, `ServiceWorker.disable`, `Runtime.terminateExecution`, `Target.setDiscoverTargets(true/false)`); 6 `Runtime.evaluate` probes |
| 3 | degraded target | missing methods (`Fetch.enable`, `Storage.getCookies`, `ServiceWorker.enable`, `Runtime.terminateExecution`) → `unsupported`; DOM evaluate mismatch → `unsupported`; `Page.printToPDF` timeout → `unknown`; `Network.enable` internal protocol error → `unknown`; `Browser.getBrowserCommandLine` without `--user-data-dir` → `unknown`; summary `supported: 9, unsupported: 5, unknown: 3, not-tested: 7`; evidence/probedAt enforced; cleanup not attempted after failed enables |
| 4 | fail-closed + invalid input | every send throws `CDP_DISCONNECTED` → `supported: 0, unknown: 17, not-tested: 7`; every send returns `null` → `supported: 0` (null never satisfies a probe); missing/non-function `send`, `timeoutMs: 0`, invalid clock → `INVALID_REQUEST` |
| 5 | real loopback CDP integration | in-process RFC 6455 server + Stage 5.2 `createCdpConnectionManager`; `detectCapabilities` bound to `manager.send` → `supported: 17, not-tested: 7`; connection remains `open` with `protocolErrors: 0`; release returns `released` |

## Not verified in Stage 5.3

- Real browser-engine probes (Lightpanda / Obscura / Chrome for Testing / system Chrome) — NOT RUN; no trusted engine artifact and no launched engine.
- Probe expressions against a real DOM/IndexedDB/localStorage implementation — NOT RUN (mock target and loopback CDP server only).
- Cross-origin iframe, file chooser, dialog, download, WebSocket and response-body probes — not implemented; reported `not-tested`.
- Desktop/Web UI and Host routes — NOT RUN (no UI/route changes).
- Windows/Linux hosts — NOT RUN.
