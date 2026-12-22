# Stage 4 — Browser Engine Manifest, Installer & Store

Date: 2026-12-22
Status: IMPLEMENTED — pending Owner Review
Scope: Workstream B items 1–7 only (Browser Engine Manifest, Bundle/Download install, Chrome/Chromium management, Lightpanda/Obscura descriptors, file integrity, upgrade & rollback). Stage 5 (process/CDP/session/UI) is NOT started.

## What was built

All new code lives in `plugins/magpie-nest/manager/src/browser-runtime/`. No existing module (`chat-stream.js`, `chat-service.js`, `chat-sessions.js`, `AccountPinResolver`, `/api/chat`, `lib/**`, manager web UI) was modified.

| File | Purpose |
|---|---|
| `engine-catalog.js` | Static descriptors for `playwright-chromium`, `chrome-for-testing`, `system-chrome`, `lightpanda`, `obscura`; `createEnginePolicy(config)` derives store policy from the validated runtime config. No artifact URL, checksum or binary is bundled. |
| `zip-archive.js` | Strict classic-ZIP extractor (store/deflate, CRC32, size/file-count budgets, zip-slip/symlink containment, rejects ZIP64, encryption, special file types, duplicate entries, entries nested under symlinks). |
| `system-detect.js` | Read-only Chrome/Chromium detection for darwin/linux/win32 (candidate paths + `MAGPIE_NEST_SYSTEM_CHROME` override). Never spawns or modifies anything. |
| `engine-store.js` | Versioned runtime store: `installBundle`, `installDownload`, `verifyEngine`, `rollbackEngine`, `uninstallEngine`, `getActiveEngine`, `listEngines`, `resolveEngineStoreRoot`. |

`contracts/engine-artifact.js` and `contracts/engine-manifest.js` were not changed; the store consumes the existing Stage 1 contracts (`normalizeEngineArtifact`, `normalizeEngineManifest`).

### Store layout

```
<root>/engines/<engineId>/state.json                      # activeVersion / previousVersion
<root>/engines/<engineId>/versions/<version>/.nest-manifest.json   # normalized manifest (active flag)
<root>/engines/<engineId>/versions/<version>/.nest-symlinks.json   # only when archive had symlinks
<root>/engines/<engineId>/versions/<version>/...          # payload files
<root>/.staging/<uuid>/                                    # staging; always removed
```

Default root: `MAGPIE_NEST_RUNTIME_DIR` if set, else per-OS app-data (`~/Library/Application Support/magpie-nest/browser-runtime`, `~/.local/share/magpie-nest/browser-runtime`, `%LOCALAPPDATA%\magpie-nest\browser-runtime`).

### Safety properties

- **Bundle install** reads `<bundle>/engine-manifest.json` + `<bundle>/payload/**`, requires the descriptor's `files` list to exactly match the payload (no missing, no extra, no symlinks), verifies every SHA-256 and size before copying anything, then atomically moves the verified staging directory into `versions/<version>`.
- **Download install** accepts only `https://` URLs without credentials, only `checksumSource: "publisher"` descriptors, enforces a download size cap (default 2 GiB), checks the artifact SHA-256 (and declared `sizeBytes` when present), extracts ZIPs with the strict extractor, or installs a single-file artifact (`lightpanda`/`obscura` descriptors) with mode `0755`. `local-hash-only` downloads are rejected.
- **License gate**: any descriptor whose `license.id` is `"unknown"` is rejected with `ENGINE_LICENSE_UNKNOWN`; no license metadata or binaries ship in this repository.
- **Policy gates**: disabled engine → `ENGINE_DISABLED`; system-detected engine install/uninstall/rollback → `ENGINE_UNSUPPORTED`; pinned-version mismatch → `INVALID_REQUEST`; platform/arch mismatch → `ENGINE_UNSUPPORTED`; acquisition mode `disabled` blocks downloads; already active version → `ENGINE_ALREADY_INSTALLED`.
- **Integrity verification** (`verifyEngine`): re-hashes every declared file, checks sizes, rejects undeclared files and undeclared/mutated symlinks, checks the executable is listed; returns `{ ok:false, reason }` for corruption and throws only for unknown/not-installed engines.
- **Upgrade/rollback**: installing a new version sets `previousVersion` to the old active version, flips the old manifest's `active` flag, prunes versions beyond `keepPreviousVersions`; `rollbackEngine` re-verifies the previous version directory before swapping; no previous version → `ENGINE_NO_ROLLBACK`.
- **Reserved names**: payload files named `.nest-manifest.json` / `.nest-symlinks.json` are rejected so store metadata can never be overwritten by artifact content.
- **System Chrome** is reported by `listEngines()` as `ownership: "system-detected-read-only"`, `status: "detected" | "missing"`; it is never installed, updated or removed by the store.

### Unmodified / out of scope

- `manager/src/ui/view-model.js`, `manager/src/ui/nest-bridge.js`, `manager/src/server/http.js`, `manager/web/**`: unchanged. The Browser Runtime UI, bridge requests and HTTP routes stay on their existing `STAGE_LOCKED` ("Stage 4"/"Stage 5") responses — UI integration is Stage 5 item 14.
- `plugins/magpie-nest/lib/**` (27 channels), `index.mjs`, `package.json`: untouched.
- No third-party dependencies or lockfile changes.

## Test results (actual commands)

```
cd plugins/magpie-nest && npm test
→ tests 467, pass 467, fail 0
npm run smoke:nest
→ exit 0, 27 channels READY
node --test manager/test/stage4-zip-archive.test.mjs → 6/6 pass
node --test manager/test/stage4-engine-store.test.mjs → 11/11 pass
```

New tests: 17 (6 ZIP extractor, 11 engine store), see `STAGE4-TEST-REPORT.md`.

## Not executed / not verified

- No real Chrome/Chromium/Lightpanda/Obscura artifact was downloaded or installed; download tests use an injected `fetch` and synthetic ZIP/bytes. Real publisher URLs and checksums are intentionally not bundled.
- No engine process was launched (Stage 5).
- No Desktop/Web live run of this stage (no UI/route changes).
- Windows/Linux host detection paths are unit-tested via injected `platform`/`env`, not run on those OSes.

## Security notes / risks

- Real installs trust the operator-supplied artifact descriptor (URL + SHA-256 + license). Without a trusted source for those descriptors, a malicious descriptor could install a different binary; Stage 5/7 must define where descriptors come from and pin them.
- No signature verification (e.g. code signing) is performed; integrity is SHA-256 against the descriptor only.
- `lightpanda`/`obscura` single-file installs are supported only when the descriptor declares `executablePath`; their actual runtime formats are not validated beyond bytes.
- `LOCALAPPDATA`/`XDG_DATA_HOME` env vars are trusted for the default store root (per-user process environment), overridable explicitly.

## Dependencies / blockers

- Workstream A Stage 3.4.5 remains blocked on the Owner naming the authorized Host Fork remote/branch; untouched by this stage.
- No external dependency or permission is needed to review Stage 4.

## Next stage conditions (Stage 5)

- Stage 4 Owner Review approval.
- Stage 5 builds on `createEngineStore`/`getActiveEngine`/`verifyEngine`/`listEngines` for: Browser Process Manager, CDP Connection Manager, Capability Detection, Session Lifecycle, Health/Resource Monitoring, and Nest Manager UI integration.
