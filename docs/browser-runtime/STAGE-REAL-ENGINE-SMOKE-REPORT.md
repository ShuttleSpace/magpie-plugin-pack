# Real Engine Download & Smoke Report

Date: 2026-12-22
Scope: Workstream B — real engine acquisition/installation smoke on macOS arm64 (operator-run; not part of `npm test`).

## Engines tested

| Engine | Version | Artifact | Checksum source | License |
|---|---|---|---|---|
| Lightpanda | 1.0.10 | `lightpanda-aarch64-macos` (direct binary, 92,351,128 B) | `local-hash-only` (no publisher checksum published) | AGPL-3.0 |
| Obscura | 0.2.9 | `obscura-aarch64-macos.tar.gz` (68,043,151 B, contains `obscura` + `obscura-worker`) | `publisher` (release `SHA256SUMS` matched) | Apache-2.0 |

Official URLs:
- `https://github.com/lightpanda-io/browser/releases/download/1.0.10/lightpanda-aarch64-macos`
- `https://github.com/h4ckf0r0day/obscura/releases/download/v0.2.9/obscura-aarch64-macos.tar.gz` and `.../SHA256SUMS`

Hashes and version output: `evidence/stage-real-engines/downloads-and-hashes.log`.

## What ran

Command: `cd plugins/magpie-nest/manager && NEST_ENGINE_CACHE=/tmp/nest-engine-downloads node scripts/real-engine-smoke.mjs` (operator script, downloads to temp cache, installs bundles into a temp store under the OS temp dir; binaries are NOT committed).

1. **Real download** — both artifacts fetched over HTTPS from GitHub releases; Obscura archive verified against the publisher `SHA256SUMS` before install.
2. **Real bundle install** — `createEngineStore({config})` with Lightpanda and Obscura enabled/pinned; `installBundle` verified declared SHA-256/size for every file, copied to the store.
3. **Real verify** — `verifyEngine` returned `ok:true` (Lightpanda 1 file, Obscura 2 files).
4. **Real executable smoke** — installed Lightpanda printed `1.0.10`; installed Obscura printed `obscura 0.2.9` (exit 0).
5. **Real CDP smoke** — spawned each installed engine's `serve` on loopback, fetched `/json/version`, connected with the Stage 5.2 `createCdpConnectionManager` (handshake `Browser.getVersion`), and ran Stage 5.3 `detectCapabilities`.
   - Lightpanda: `Chrome/124.0.6367.29`; capabilities supported 4 / unsupported 2 / unknown 11 / not-tested 7.
   - Obscura: `Chrome/143.0.0.0`; capabilities supported 5 / unsupported 0 / unknown 12 / not-tested 7.
   - Unknown results are real probe failures at the browser-level endpoint (e.g. `BrowserContextNotLoaded` on Lightpanda, `No page` on Obscura): page-scoped probes need an attached page target, which is not implemented yet. Not-tested counts are the 7 honest `not-tested` capabilities from Stage 5.3.
   - System Chrome detected read-only: `159.0.8154.108` at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.

Evidence: `evidence/stage-real-engines/real-engine-smoke.log` (full JSON output), `evidence/stage-real-engines/early-cdp-probe.log` (per-capability status map), `evidence/stage-real-engines/downloads-and-hashes.log`.

## Not done / NOT VERIFIED

- Chrome for Testing / Playwright Chromium were not downloaded: no publisher SHA-256 endpoint was confirmed at the documented `.sha256` path (404), and the artifact/license for a release must be operator-supplied before `installDownload` (publisher checksum required). System Chrome is detect-only.
- Windows/Linux artifacts and execution.
- Version upgrade/rollback with real artifacts, download failure/retry, resumable downloads.
- Page-level CDP capability probes (need target/page attachment).
- Executing engine binaries as agent tools / Playwright compatibility (CDP handshake success is NOT full Playwright compatibility).
- The operator script is not part of `npm test` (network + ~160 MB); binaries remain outside the repository.

## Risks

- Lightpanda has no publisher-published checksum in its release assets; the install used a bundle with `local-hash-only`, which is integrity-only and not publisher authentication. Operator should obtain a checksum out of band before treating it as trusted.
- Engine licenses: Lightpanda is AGPL-3.0 and Obscura Apache-2.0; redistribution in an installer requires a license review (Stage 7).
- Engine downloads are large and untested on slow/flaky networks; `installDownload` buffers the whole artifact in memory (`maxArtifactBytes` 2 GiB).
