# Nest Manager Productization — Test Report

Date: 2026-12-21
Result: **PASS for executed local checks and isolated Desktop/Web live checks on the three-artifact Host chain (`stage2.1` + `stage2.1.3-security` + `stage2.1.3-showwhen`)**

## Commands executed

| Command | Exit | Result |
|---|---|---|
| `cd plugins/magpie-nest && npm test` | 0 | 380 tests, 380 pass, 0 fail |
| `cd plugins/magpie-nest && npm run smoke` | 0 | 27 channels READY; manager excluded from channel plugin smoke by design |
| `node scripts/site-check.mjs` (repository root) | 0 | 35/35 checks pass; Nest exports = 27 channels + 1 manager |
| `npm test` (repository root) | 1 | Nest group 380/380 pass; unchanged HUD `list_quotas` test fails (`plugins/magpie-hud/test/list-quotas.test.mjs`) |

## Requirement matrix

| Requirement | Evidence | Status |
|---|---|---|
| 27原有渠道功能不退化 | `npm test` 380/380; `npm run smoke` 27/27 READY | PASS (local) |
| Manager 插件正确导出 | `test/pack-install.test.mjs` expects 28 functions including `MagpieNestManagerPlugin`; `stage2-plugin-manifest.test.mjs` verifies manager module/package export | PASS |
| Tab 显隐设置可恢复 | `stage2-plugin-manifest.test.mjs`: `settings.html` panel declared in both `settings` and `provider` slots, loads with `showTab:false`, enables switch, toggles to `true`, persists `{port:3487,showTab:true}`, localizes `鵲巢`; live Web: switch off → sidebar `鹊巢` gone, switch on → restored; Installed Plugins Options JSON also re-enabled it; live Desktop: switch off → no top-bar `鹊巢`, switch on → `鹊巢` appears immediately | PASS on the three-artifact Host chain |
| 设置默认值及迁移正确 | Existing Stage 1 config tests in 380-test run; manifest asserts `magpie.options.showTab === false` and port default 3487 | PASS |
| Desktop / Web 页面行为一致 | Live isolated checks: Web and Desktop both render the same styled Manager page/assets with `MAGPIE BRIDGE · 已连接` and localized `鹊巢`; same `设置 → 插件` switch panel works on both; no surface-specific Manager code | PASS (isolated Host build); screenshots in `docs/browser-runtime/evidence/nest-manager/` |
| Provider、账号和模型展示正确 | Existing `stage2-ui-view-model.test.mjs`, `stage2-nest-bridge.test.mjs`, `stage2-controller.test.mjs` in 380-test run; `on:true` maps to enabled-not-authenticated; live Web listed all 27 `鹊巢 · ...` plugin providers with original icon | PASS (fixtures + provider list live); live account/model data unavailable in isolated profile |
| 配额快照时间正确 | Existing quota/`readAt`/fresh/stale tests in 380-test run | PASS (fixtures); live snapshot unavailable in isolated profile |
| 所有错误信息脱敏 | Existing contract/ViewModel/HTTP service error-redaction tests in 380-test run | PASS |
| 用户可见名称本地化 | `stage2-plugin-manifest.test.mjs` asserts page titles and both panels' titles for zh/zh-TW/en/ja/de/ko; `stage2-page-boot.test.mjs` asserts `zh-TW` title/error; settings VM test asserts `鵲巢`; manifest test forbids internal service name in page HTML | PASS |
| 原始 icon.svg | `stage2-nest-bridge.test.mjs` byte-equality check; `sha256` all three copies `caf30568e9...` | PASS; live sidebar/tab icon in screenshots |
| 不开放真实 Chat / 浏览器安装启动卸载 | Existing `stage2-nest-bridge.test.mjs` gating assertions in 380-test run | PASS |

## Test additions/updates in this pass

- `manager/test/stage2-plugin-manifest.test.mjs`
  - `manifest declares the manager page, settings switch, icon, read permission and service port` now expects localized `page.titles`, `settings` + `provider` panels, and each panel's localized titles.
  - `user-visible page and panel names use the localized Nest brand` asserts HTML title/sidebar/crumb brand and absence of `magpie-nest-manager`.
  - `showTab can be re-enabled from the plugin settings panel while the tab is hidden` runs `settings.js` in a VM with a Host bridge mock and verifies persistence and locale.
- `manager/test/stage2-page-boot.test.mjs`
  - `page boot localizes the page name and errors from the Host language` (`zh-TW`).
- Removed `<meta http-equiv="Content-Security-Policy">` from `manager/web/index.html` after the live Desktop regression check; Host response header CSP remains authoritative.

## Isolated live checks

Host binary used: isolated Magpie 0.1.6863 build of the recorded three-artifact chain (SHA-256 `daa152e107d93ef0031ae67538b12506259d675cda6acc35122736d174178f9e`). Profile: `/tmp/s213-live2/home` (Web port 3513, Desktop Wails, plugin port 3490). No user profile or real credentials touched.

- **Web**: `设置 → 插件` showed the `鹊巢` panel and switch; toggling off removed `鹊巢` from the sidebar, toggling on restored it (immediate). Installed Plugins → Options JSON also toggled `showTab`; the tab disappeared/reappeared. Manager page loaded styled with localized branding and `MAGPIE BRIDGE · 已连接`.
- **Desktop**: with `showTab:false` no `鹊巢` in top tab bar; `设置 → 插件` switch turned on made the tab appear immediately; opening it loaded the styled Overview with original icon and connected bridge.
- **Evidence files**: `docs/browser-runtime/evidence/nest-manager/settings/settings-panel-on-web.png`, `settings/settings-panel-off-web.png`, `web/web-tab-hidden.png`, `web/web-tab-visible.png`, `settings/settings-panel-off-desktop.png`, `settings/settings-panel-on-desktop.png`, `desktop/desktop-overview-connected.png`.

## Owner-requested follow-up checks (2026-12-21)

### 1. Both settings slots share one store

| Check | Evidence |
|---|---|
| `settings` and `provider` slots render the same panel file | `plugins/magpie-nest/package.json:76-104` — both entries point at `manager/page/settings.html`; asserted by `stage2-plugin-manifest.test.mjs` |
| One code path for both slots | `manager/page/settings.js` — no per-slot branch |
| Same persisted key | `window.magpie.options.get()` / `.set({ ...current, showTab: next })`; the VM test asserts the exact object `{port:3487,showTab:true}` |
| Live cross-check | Web: switch changed in `设置 → 插件` also showed the new value in Installed Plugins → Options JSON, and the sidebar tab followed; the provider panel (`web/web-provider-panel.png`) reads the same option |
| Conclusion | No second copy of the state exists, so the two entries cannot disagree |

### 2. Actual CSP response headers (Desktop + Web)

| Surface | Captured | Result |
|---|---|---|
| Web page `index.html` | `evidence/nest-manager/csp/web-page-headers.redacted.txt` | Exactly **1** CSP header; `connect-src 'none'`; `script-src` only the token folder + two `sha256-` hashes + `data:`; `frame-src 'none'`; `frame-ancestors 'self'`; `object-src 'none'`; `base-uri 'none'`; `form-action 'none'`; `Referrer-Policy: no-referrer`; `X-Content-Type-Options: nosniff` |
| Web service | `evidence/nest-manager/csp/web-service-headers.redacted.txt` | **2** CSP headers: the service's own (each `'self'` rewritten by `serviceSelf` to the proxy root) **plus** `sandbox allow-scripts; frame-ancestors 'self'`. Browsers intersect multiple CSP headers, so the effective policy is stricter than either alone; no `unsafe-eval`, no widened `connect-src` |
| Desktop service (Wails) | `evidence/nest-manager/csp/desktop-service-csp.txt` | Same shape with `wails://localhost/...` sources; the sandbox policy is added on top |

Notes recorded honestly: the second service header is by design (`pageServicePolicy`, `internal/gui/pageservice.go:50`), not an accidental double rewrite; removing the page's `<meta>` CSP did not remove or widen any header. Live probes on the isolated Host: `Host: evil.example` → 403; `Origin: null` → 200 (sandboxed-frame origin, Host behaviour tracked as F-01/F-02 on Track A); page asset without cookie → 200 (token path is the key; assets hold no data).

### 3. Freeze record

The frozen visual/behavioural contract is `docs/browser-runtime/NEST-MANAGER-VISUAL-BASELINE.md`; future changes must keep the six navigation responsibilities, the brand strings, the icon bytes, and add a Desktop + Web screenshot pair.

## Explicit NOT RUN

- `showWhen` is recorded as its own patch artifact (`stage2.1.3-showwhen-...patch`) with its own tests; the live tab-hiding evidence comes from a build of the exact chain, and upstream integration is the owner's decision.
- No Desktop provider-editor panel open (no saved/logged-in Nest provider in isolated profile); `settings` slot panel live-verified on Desktop, provider slot covered by manifest/VM tests and live Web panel infrastructure check.
- No real vendor/API calls, real Chat send, account mutations, browser install/start/uninstall, dependency install, or lockfile change.

## Owner decision (2026-12-21)

| Item | Decision |
|---|---|
| Nest Manager productization | **PASS** — 380/380 Nest, 27/27 channel smoke, 35/35 site-check, Desktop + Web checks on the three-artifact Host chain |
| Nest Manager UI | **FROZEN** — see `NEST-MANAGER-VISUAL-BASELINE.md`; defect fixes only, no restyling, Desktop + Web screenshot pair for any visual change |
| Track A — Host Security (Stage 2.1.3) | **Main line** — F-01…F-06 remediation with its own patch/base SHA/SHA-256/diff/build identity/regression |
| Track C — real Provider data + Stage 3 Unified Chat | **BLOCKED** until the Host Security Gate passes with real accounts |
| Official Host `showWhen` | **PATCH READY** — `stage2.1.3-showwhen` artifact with tests; upstream integration on an authorized fork PENDING |

## Conclusion

Executed local tests pass (380/380 Nest, 27/27 channel smoke, 35/35 site-check) and isolated Desktop + Web live checks on the recorded three-artifact Host chain confirm the plugin-settings switch hides/restores the tab and the Manager renders styled on both surfaces. Remaining gaps are explicit: upstream integration of the two new artifacts is the owner's decision, and live authenticated provider data was not exercised because the isolated profiles held no credentials. Root `npm test` retains the unrelated HUD `list_quotas` failure.
