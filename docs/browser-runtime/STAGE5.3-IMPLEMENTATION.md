# Stage 5.3 — Capability Detection

Status: **IMPLEMENTED — pending Owner Review (2026-12-22)**
Scope: Workstream B item 10 (Capability Detection) only. No session lifecycle, no health/resource monitoring, no UI changes.

## Files

| File | Change | Purpose |
|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/capability-detector.js` | New | `CAPABILITY_PROBES`, `detectCapabilities`, `DEFAULT_PROBE_TIMEOUT_MS` |
| `plugins/magpie-nest/manager/src/index.js` | Updated | Re-exports the capability detector; removed the duplicate `cdp-connection-manager.js` export left by Stage 5.2 |
| `plugins/magpie-nest/manager/test/stage5.3-capability-detection.test.mjs` | New | 5 tests (catalog completeness, rich target, degraded target, fail-closed/invalid input, real loopback CDP integration) |

Zero new runtime dependencies. No Host source modified. No engine artifact downloaded or launched.

## Model

`detectCapabilities({ send, now, timeoutMs })` runs every probe over the caller-supplied CDP `send(method, params, { timeoutMs })` function (bound to a connection from Stage 5.2 or a probe session). It always returns the complete 24-key profile validated by `normalizeCapabilityProfile`:

```js
{ profile, summary: { supported, unsupported, unknown, "not-tested" }, probedAt }
```

| Status | Meaning |
|---|---|
| `supported` | probe succeeded and satisfied its expectation; always carries `evidence`, `evidenceKind: "probe"` and `probedAt` |
| `unsupported` | CDP refused the probe as an unsupported/missing method, or the response did not satisfy the probe expectation; carries `evidence` + `probedAt` |
| `unknown` | probe could not conclude (timeout, disconnect, internal protocol error, disposal failure, unproven state); never upgraded to supported |
| `not-tested` | no non-invasive probe exists in this stage; entry carries a reason, `probedAt: null`; never assumed supported |

A probe that returns `supported`/`unsupported` without evidence is downgraded to `unknown`. A `null`/non-object CDP result never satisfies a probe. The result is always passed through `normalizeCapabilityProfile`, so a partial or malformed profile throws `INVALID_CONTRACT` instead of leaking.

## Probe catalog (`CAPABILITY_PROBES`)

All 24 `CAPABILITY_KEYS` are declared; catalog coverage is checked at module load.

Probed (17):

| Capability | Probe |
|---|---|
| `javascript-execution` | `Runtime.evaluate` `1+1` returns `2` |
| `dom-query-mutation` | `Runtime.evaluate` creates/queries/mutates/removes an element, returns token |
| `css-text-locators` | `Runtime.evaluate` `document.querySelector` + `getComputedStyle` return token |
| `navigation-lifecycle-events` | `Page.enable` + `Page.getNavigationHistory` returns `currentIndex`/`entries` |
| `cookies` | `Storage.getCookies` returns `cookies` array |
| `localstorage` | `Runtime.evaluate` set/get/remove probe key in `localStorage` |
| `sessionstorage` | `Runtime.evaluate` set/get/remove probe key in `sessionStorage` |
| `indexeddb` | `Runtime.evaluate` (`awaitPromise`) open/create/close/delete probe DB |
| `context-isolation` | `Target.createBrowserContext` + `Target.disposeBrowserContext` (always disposed) |
| `persistent-profile` | `Browser.getBrowserCommandLine` reports `--user-data-dir`; otherwise `unknown` (never unsupported/assumed) |
| `network-observation` | `Network.enable` acknowledged + `Network.disable` cleanup |
| `request-interception-routing` | `Fetch.enable` acknowledged + `Fetch.disable` cleanup |
| `screenshots` | `Page.captureScreenshot` returns non-empty base64 data |
| `pdf` | `Page.printToPDF` returns non-empty base64 data |
| `service-workers` | `ServiceWorker.enable` acknowledged + `ServiceWorker.disable` cleanup |
| `popup-target` | `Target.setDiscoverTargets(true)` acknowledged + reset to `false` |
| `cancellation` | `Runtime.terminateExecution` acknowledged |

Not tested (7, honest deferral): `response-body`, `downloads`, `uploads-file-chooser`, `websocket-observation`, `iframe-interaction`, `dialogs` (require observed network traffic/downloads/chooser/frame traversal/real dialog; deferred to Stage 5.4 session lifecycle) and `process-termination-cleanup` (owned by the Stage 5.1 process manager).

Probe side effects are confined to the probe target the caller binds: DOM/storage probes create and remove their own element/keys; the browser context probe disposes the context it created; enabling domains (`Network`, `Fetch`, `ServiceWorker`, `Page`) is paired with disable cleanup where the domain allows it. `detectCapabilities` never runs against a user page by itself — the caller supplies `send`.

## Constraints preserved

- No Playwright compatibility claim: only CDP-level probes are recorded; 7 capabilities remain explicitly `not-tested`.
- No replay/retry inside detection: a transport failure produces `unknown`, not a silent retry.
- Probe evidence is bounded to 450 characters and never includes credentials (CDP errors are redacted by the Stage 5.2 connection manager).
- Invalid input (`send` missing/non-function, non-positive `timeoutMs`, invalid clock) rejects with `INVALID_REQUEST`.

## Not done in 5.3

Browser session/context lifecycle (5.4), health/resource monitoring (5.5), Nest Manager UI integration (5.6), real engine probes against a trusted installed binary (NOT RUN; tests use a synthetic CDP target).
