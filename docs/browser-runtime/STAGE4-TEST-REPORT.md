# Stage 4 — Test Report

Date: 2026-12-22
Scope: Browser engine manifest, installer, integrity verification, upgrade/rollback (Workstream B items 1–7).
Environment: macOS (darwin arm64), Node.js 22, no network access used; all downloads stubbed via injected `fetch`.

## Commands and actual results

| Command | Result |
|---|---|
| `cd plugins/magpie-nest && node --test manager/test/stage4-zip-archive.test.mjs manager/test/stage4-engine-store.test.mjs` | **17/17 pass, 0 fail** |
| `cd plugins/magpie-nest && npm test` | **467/467 pass, 0 fail** (was 450; +17 new) |
| `npm run smoke:nest` (repo root) | **exit 0, 27/27 channels READY** |

Full logs: `/tmp/stage4-nest.log`, `/tmp/stage4-smoke.log` (local only, not committed).

## New tests (17)

### `manager/test/stage4-zip-archive.test.mjs` (6)

- extracts nested stored and deflated files with hashes and modes
- rejects zip-slip paths, absolute paths and duplicates
- rejects escaping symlinks and accepts contained symlinks
- rejects entries nested under a symlink
- rejects corrupt checksums, truncated deflate and size inconsistencies
- enforces file count and size budgets

### `manager/test/stage4-engine-store.test.mjs` (11)

- bundle install records a managed manifest, verifies and resolves the executable
- bundle install rejects tampered, undeclared, missing and vulnerable bundles without installing
- policy gates reject disabled, system, pinned, platform, license and duplicate installs
- download install verifies publisher checksum, extracts a zip and enforces declared files
- download install rejects checksum mismatch, hash-only sources, bad status and declared-file drift
- single-file download installs an executable artifact
- verifyEngine reports tampered, missing and undeclared files; upgrade and rollback swap versions
- rollback without a previous version, uninstall and unknown-engine errors
- listEngines reports system Chrome detection read-only and never installs it
- resolveEngineStoreRoot honours the environment override and per-OS defaults
- system Chrome detection is read-only and honours the explicit override

## Requirement matrix

| Workstream B requirement | Covered by | Status |
|---|---|---|
| 1. Browser Engine Manifest | Stage 1 `normalizeEngineManifest`/`normalizeEngineArtifact`; store writes per-version manifest; `listEngines` | IMPLEMENTED (unit) |
| 2. Bundle / Download install | `installBundle`, `installDownload` + tests | IMPLEMENTED (unit, stubbed fetch/bundle) |
| 3. Chrome / Chromium管理 | `chrome-for-testing` managed install/upgrade; `system-chrome` read-only detection | IMPLEMENTED (unit; system detection injected platform/env) |
| 4. Lightpanda 接入 | catalog descriptor + single-file download/bundle install | DESCRIPTOR + INSTALLER ONLY — no runtime launch (Stage 5) |
| 5. Obscura 接入 | catalog descriptor + bundle/single-file install with license gate | DESCRIPTOR + INSTALLER ONLY — no runtime launch (Stage 5) |
| 6. 文件完整性校验 | per-file SHA-256/size, exact file list, symlink containment, zip CRC/size budgets, `verifyEngine` | IMPLEMENTED (unit) |
| 7. 版本升级与回滚 | `upgrade` path in `installBundle`/`installDownload`, `rollbackEngine`, version pruning | IMPLEMENTED (unit) |
| 8–14. Process/CDP/Session/Health/Resource/UI | none | NOT STARTED (Stage 5) |

## Regression

- Previously existing 450 Nest tests: all still pass (467/467 total, 0 fail).
- `npm run smoke:nest`: all 27 channels READY (unchanged).
- No existing module modified (`chat-*`, `AccountPinResolver`, `http.js`, `web/**`, `lib/**`, `index.mjs`, `package.json`).

## Not executed / NOT VERIFIED

- Real download of Chrome for Testing / Chromium / Lightpanda / Obscura: **NOT RUN** (no real URLs or publisher checksums bundled; network not used).
- Real browser engine launch, Playwright/CDP compatibility, process/session lifecycle: **NOT STARTED** (Stage 5).
- Real Desktop/Web runtime (Wails WebView, Web token proxy) for Browser Runtime UI: **NOT RUN** (no UI/bridge/HTTP route changes in this stage).
- Windows/Linux execution of system Chrome detection: **NOT RUN** (unit-tested with injected platform/env only).
- Any real user Magpie Host or provider account: **NOT TOUCHED**.

## Security risks recorded

- Artifact descriptors (URL, SHA-256, license) are operator-supplied; no signature/chain-of-trust verification beyond SHA-256 against the descriptor. A wrong or malicious descriptor is not detectable by the store.
- Default store root trusts `MAGPIE_NEST_RUNTIME_DIR` / `LOCALAPPDATA` / `XDG_DATA_HOME` from the process environment.
- Single-file Lightpanda/Obscura installs are not format-validated beyond written bytes; launch behaviour is Stage 5's responsibility.
- Uninstall deletes the engine's version directory under the store root only; no path outside `rootDir/engines/<engineId>` is removed (paths constructed from validated engineId/version regexes).

## Blockers

- Workstream A Stage 3.4.5 remains blocked on the Owner naming the authorized Host Fork remote/branch; not affected by this stage.
- No blocker for Stage 4 Owner Review.
