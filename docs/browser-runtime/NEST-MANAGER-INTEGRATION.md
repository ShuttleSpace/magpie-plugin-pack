# Nest Manager Productization — Integration Record

Date: 2026-12-21
Status: **IMPLEMENTED IN WORKING TREE — live isolated Desktop/Web checks recorded below; OWNER REVIEW PENDING**
Scope: `plugins/magpie-nest/manager/` and its package manifest/entry wiring. No change to the 27 channel providers, no frozen Host patch change, no Stage 3 start.

## 1. Audit of current Manager page and settings entry

| Area | Finding |
|---|---|
| Package/manifest | `plugins/magpie-nest/package.json` declares one `magpie.page` (`manager/page/index.html`, `manager/page/icon.svg`, service port 3487 option `port`, `showWhen: "showTab"`), **two panels** using `manager/page/settings.html`: one in `magpie.panels` `slot: "settings"` (Magpie `设置 → 插件`) and one in `slot: "provider"` (Nest provider editor); `magpie.options: { port: 3487, showTab: false }`, `permissions: ["providers:list"]` |
| Entry export | `plugins/magpie-nest/index.mjs` exports the 27 existing channel plugins plus `MagpieNestManagerPlugin` from `manager/index.mjs` (28 exports total) |
| Service | `manager/src/server/plugin.js` starts the loopback service only after validating `MAGPIE_SERVICE_SECRET`; existing listener is refused without stopping it |
| Settings entry | Magpie `设置 → 插件` (`slot: "settings"`) renders the Nest panel with the `showTab` switch; Magpie Installed Plugins → Options (`magpie.options` hook) exposes the same boolean as JSON; the Nest provider editor panel (`slot: "provider"`) renders the same switch. All persist through Host bridge `magpie.options.get/set` |
| User-visible names | Page/panel titles and boot/settings page text use localized Nest names; internal service identity `magpie-nest-manager` is not shown in the UI |
| Icon | `icon.svg`, `manager/page/icon.svg`, and `manager/web/icon.svg` are byte-identical (`sha256 caf30568e9794a1a12609c710ef5f7e43cf8f93ef23dca4813abbf59f6a304b9`) |
| Pages | Overview, Providers, Provider Detail (modal), Chat, Browser Runtime, Activity, Settings are implemented in `manager/web/app.js`; Chat and Browser install/start/uninstall actions remain disabled |
| Bridge | `manager/src/ui/nest-bridge.js` wraps existing transport/controller/view models; no Provider DTO or Session manager reimplementation; errors are sanitized by existing ViewModel/contracts |
| Dependencies | No new runtime dependencies; no lockfile changes |

## 2. Localized user-visible names

Page and panel titles (`magpie.page.titles`, both `magpie.panels[].titles`) and the boot/settings pages use:

| Locale | Name |
|---|---|
| `zh` (Simplified Chinese) | 鹊巢 |
| `zh-TW` (Traditional Chinese) | 鵲巢 |
| `en` | Nest |
| `ja` | ネスト |
| `de` | Nest |
| `ko` | 둥지 |

`manager/page/boot.js` and `manager/page/settings.js` include all six locales; unknown locales fall back to English. The Manager web UI resolves the brand from the Magpie Host language (`document.documentElement.lang` / Host `magpie.ready`), updating the document title (brand only), sidebar brand, and breadcrumb. Settings' language row reports the Host-controlled language instead of claiming an unimplemented in-page switch.

Known Host limitation: the plugin list row name comes from the marketplace listing or the single package `magpie.name` string and has no localized title field in the audited Magpie 0.1.6863 source. Page tab/panel titles are localized; the package row name remains `鹊巢` unless the marketplace listing or Host adds a localized name mechanism.

## 3. showTab switch and recovery path

- Default: `showTab: false` in `magpie.options`; the Manager tab is intended to be hidden by default.
- Primary setting: Magpie `设置 → 插件` → `鹊巢` panel (`manager/page/settings.html`, `slot: "settings"`) renders a real switch and persists `{ ...options, showTab: next }` via `window.magpie.options.set`.
- Recovery when hidden: the `settings` panel is not affected by `magpie.page.showWhen`; it remains reachable with the tab hidden. Installed Plugins → Options (`magpie.options` JSON) is an additional fallback and also persists `showTab`.
- The Nest provider editor panel (`slot: "provider"`) uses the same `settings.html` and remains available beside a Nest provider while the page tab is hidden.
- Switch copy reports only what is known: "已开启。设置已保存。" / "已关闭。设置已保存。" (localized for all six locales). Live Web and Desktop checks showed the Host updating the sidebar tab immediately after the option changed; no reload claim is made in UI copy.
- `manager/page/settings.js` is standalone and does not depend on the Manager page being visible.

## 4. Desktop / Web tab visibility and live audit

### Host contract

| Surface | Behavior |
|---|---|
| Shared Host window | Desktop and Web both use Magpie's `internal/gui/assets/pluginpages.js` page/panel loader; Desktop WebKit framework `wails://localhost` and Web server share the Host filter path; no surface-specific logic exists in Manager |
| Manifest contract | `magpie.page.showWhen: "showTab"` is declared; filtering requires Host support for `showWhen` |
| Frozen Stage 2.1 patch | Does **not** contain `showWhen` (verified by search); modifying it is prohibited by this task |
| Host `showWhen` support | Implemented as its own artifact `patches/stage2.1.3-showwhen-magpie-0.1.6863.patch` (SHA-256 `1c017600...`), applied third after the frozen patch and `stage2.1.3-security`; the live checks below ran on a build of that exact chain |

### Live checks (isolated Magpie 0.1.6863 builds, test profiles only)

- **Web (`http://127.0.0.1:3513`, profile `/tmp/s213-live2/home`)** — with `showTab: false` the `鹊巢` entry was absent from the sidebar while Installed Plugins listed `鹊巢 v0.4.1`; `设置 → 插件` showed the `鹊巢` panel (`magpie-nest`) with switch `在侧边栏显示鹊巢页签` off. Turning the switch on restored the sidebar `鹊巢` tab; turning it off removed it again immediately. Installed Plugins → Options (`{"port":3490,"showTab":...}`) also restored `showTab: true`. Sidebar text, original icon, and page title `鹊巢`/`Nest` localized as declared.
- **Desktop (Wails app, profile `/tmp/s213-live2/home`, plugin port 3490)** — with `showTab: false` the top tab bar had no `鹊巢` tab; `设置 → 插件` rendered the `鹊巢` panel with switch off. Turning it on made the `鹊巢` tab appear in the top bar immediately; opening the tab loaded the styled six-view Manager page with the original icon and `MAGPIE BRIDGE · 已连接`.
- **CSP regression found and fixed** — `manager/web/index.html` carried a `<meta http-equiv="Content-Security-Policy">` using `'self'`. In Wails' sandboxed plugin frame (opaque origin), the meta `'self'` matched no subresource and blocked CSS/JS before they reached the Host, producing an unstyled Desktop page. Removing that meta leaves the Host response header CSP authoritative (it is rewritten with `wails://localhost` scheme sources) and both Desktop and Web now render styled pages.
- **Data honesty in isolated profiles** — the live host had no Magpie API key configured for the Manager's read-only sources, so data surfaced as unavailable rather than fabricated; Provider/account/model and quota assertions below use the package fixtures, not synthetic live data.

Evidence screenshots: `docs/browser-runtime/evidence/nest-manager/settings/settings-panel-on-web.png`, `settings/settings-panel-off-web.png`, `web/web-tab-hidden.png`, `web/web-tab-visible.png`, `settings/settings-panel-off-desktop.png`, `settings/settings-panel-on-desktop.png`, `desktop/desktop-overview-connected.png`.

### Not verified in this pass

- No upstream integration: `showWhen` lives in its own patch artifact with its own tests, and neither it nor the security artifact is pushed, merged or tagged; integration remains the owner's decision.
- Desktop provider panel inside a saved Nest provider editor was not opened in the isolated profile (no logged-in/saved Nest provider); `slot: "settings"` was live-verified on Desktop and both slots render the same standalone `settings.html`, whose state transitions are covered by the VM test.

## 5. Manager pages audit

- **Overview**: read-only summary cards, data provenance/stale banners, quick links; no fabricated provider state.
- **Providers**: list from cached Host snapshot, search/filter/status display; `on: true` is described as enabled in Magpie configuration, never "Authenticated".
- **Provider Detail**: modal with provider, accounts, models, quota windows and `readAt` provenance; provider rows omit sensitive credentials/pins.
- **Chat**: locked read-only shell; no account/session creation, sending, streaming, or storage; Stage 3 remains blocked.
- **Browser Runtime**: inventory and security constraints only; no engine download, install, start, or uninstall action.
- **Activity**: sanitized page events/preferences only; no prompts, tokens, cookies, or PINs.
- **Settings**: local non-sensitive UI preferences (theme, refresh interval, compact layout) plus Host-controlled language display; reset-to-defaults; no credential storage.

## 6. 27-channel non-regression

No file under `plugins/magpie-nest/lib/` or the 27 channel auth/request implementations was modified for this task. The manager is an additional export; channel tests, channel smoke (`27/27 READY`), and packaging tests pass (see `NEST-MANAGER-TEST-REPORT.md`).

## 7. Files changed in this productization pass

- `plugins/magpie-nest/package.json` — localized page titles, `settings` + `provider` panels with localized titles.
- `plugins/magpie-nest/manager/page/index.html`, `boot.js` — localized branding/status/errors.
- `plugins/magpie-nest/manager/page/settings.html`, `settings.js` — plugin/provider settings switch, localized strings, honest save status, safe `globalThis.navigator` access.
- `plugins/magpie-nest/manager/web/index.html`, `app.js` — removed the blocking meta CSP, Host-language brand resolution, sidebar/breadcrumb localization, settings language row.
- `plugins/magpie-nest/manager/test/stage2-plugin-manifest.test.mjs`, `stage2-page-boot.test.mjs` — localized names, settings/provider panel declarations, switch persistence/localization tests.
- `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md`, `NEST-MANAGER-INTEGRATION.md`, `NEST-MANAGER-TEST-REPORT.md`, and evidence screenshots under `docs/browser-runtime/evidence/nest-manager/`.

## 8. Explicit NOT RUN / limitations

- No upstream integration; frozen Stage 2.1 patch untouched; `showWhen` and the security remediation are separate artifacts applied in a recorded order.
- Live Desktop/Web tab hiding was verified on a build of the exact three-artifact chain; the remaining gap is upstream integration, not Host behaviour.
- No real Chat, account login/mutation, vendor API calls, browser engine install/start/uninstall, or external network calls.
- No additional live Provider/account/model/quota data assertions (fixtures cover them); isolated profiles had no usable data source credentials.
- No dependency install or lockfile change; no commit, push, PR, tag, or release.
