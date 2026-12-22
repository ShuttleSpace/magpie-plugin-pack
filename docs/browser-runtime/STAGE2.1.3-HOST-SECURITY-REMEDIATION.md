# Stage 2.1.3 — Host Security Remediation

Date: 2026-12-21
Status: **IMPLEMENTED — independent patch artifacts produced, focused Host tests green, real isolated Desktop/Web runs recorded; OWNER REVIEW PENDING**
Base: Magpie `0.1.6863`, commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f`
Frozen predecessor: `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch` — untouched
Upstream push / PR / merge / tag / release: **None**

## 1. What this stage changes

Stage 2.1.2 recorded six trust-boundary findings against the frozen Stage 2.1 patch
(`STAGE2.1.2-TRUST-BOUNDARY-REVIEW.md`, F-01…F-06). Stage 2.1.3 fixes them in **two
separate patch artifacts**, each with its own SHA-256, applied in order on top of the
frozen patch:

| # | Artifact | Files | Diff | SHA-256 |
|---|---|---|---|---|
| 1 | `patches/stage2.1-magpie-0.1.6863.patch` (frozen, unchanged) | 12 | +1706 / −68 | `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f` |
| 2 | `patches/stage2.1.3-security-magpie-0.1.6863.patch` | 11 | +841 / −200 | `be0804c5334488f0def91caef1ce978c9fe20fa1d0219b42396dbde2a5e8c640` |
| 3 | `patches/stage2.1.3-showwhen-magpie-0.1.6863.patch` | 4 | +104 / −2 | `1c017600f0a11c9520dee6ecd0c28239e24eb7ed84b4cace53cfa2b5e4d90ca4` |

The two new artifacts are two logical changes, not one: artifact 2 is the security
remediation of F-01…F-06, artifact 3 is the plugin-page `showWhen` option (the
`showTab` switch). They touch `internal/gui/pluginpage.go` in different hunks, so they
are recorded separately and integrated as ordered commits.

## 2. File inventory of the security artifact

| File | Diff | Role in the fix |
|---|---|---|
| `internal/gui/assets/pluginservice.js` | +131 / −0 | New lazy service bridge: the page's own service calls are turned into Host RPC (`service.fetch`, `service.stream.open/abort`); the page never learns a loopback URL, capability or nonce |
| `internal/gui/assets/pluginopen.js` | +33 / −0 | Frame lifecycle split out of the window's core scripts (keeps the core script budget) |
| `internal/gui/assets/pluginpages.js` | +29 / −39 | Delegates open/close to the lazy modules; no token in the frame URL |
| `internal/gui/pagebridge.js` | +95 / −7 | `magpie.service` surface plus the RPC client that carries capability/nonce in **headers** |
| `internal/gui/pageservice.go` | +164 / −39 | `serviceHostAllowed`, `serviceOriginAllowed`, `canonicalServicePath`, static-read exemption, nonce/secret enforcement, single canonical path for bind **and** forward |
| `internal/gui/pagesession.go` | +23 / −8 | Public non-secret page locator; capability returned out-of-band; nonce consumed atomically; capability never in a URL |
| `internal/gui/pluginpage.go` | +17 / −13 | Serves page/UI/service through the Host proxy for **both** Desktop and Web; capability handed to the page over RPC |
| `internal/plugin/host.go` | +2 / −2 | Host secret wiring into the plugin host environment |
| `internal/plugin/service_secret.go` | +18 / −0 | Per-run `MAGPIE_SERVICE_SECRET` (`newHostServiceSecret`, `ServiceSecret()`) |
| `internal/gui/pageservice_test.go` | +170 / −44 | F-02/F-04/F-06 coverage, canonical-path rejections, static-read exemption |
| `internal/gui/pagesession_test.go` | +134 / −47 | Capability lifecycle, restart isolation, atomic nonce, pruning, log redaction, expiry, reload/duplicate-navigation rotation, unload |

## 3. Finding-by-finding resolution

| Finding | Severity | Root cause | Fix as implemented | Verified by |
|---|---|---|---|---|
| **F-01** | HIGH | Desktop page bypassed the Host and called the loopback service with no page capability, no session and no nonce; Host's service proxy was Web-only | The page is served under a public non-secret locator; the capability is delivered to the page over Host RPC and kept in memory; every API/SSE call goes through the Host proxy, which validates session + one-time nonce and injects the per-run service secret. Desktop and Web use the same proxy path | `TestPluginPageServiceListedForBrowserAndDesktop`, `TestPluginPageServiceProxied`, `TestPluginPageSessionLifecycleAndNonceHTTP`, live Desktop run |
| **F-02** | HIGH | Control Center accepted `Origin: null` and answered `/api/*` with `Access-Control-Allow-Origin: *` | `originAllowed` rejects `"null"` and empty origins (`src/server/http.js:82`); `STATIC_CORS` is applied only to static files (`:147`, `:281`), never to `/api/*`; `serviceOriginAllowed` treats `null` as authorisation for nothing and allows it only beside a capability-free static GET/HEAD (`serviceOriginOpaque` + `serviceStaticRead`) | `TestPluginPageServiceProxied`, `TestPluginPageServiceNonceBindingEdgePaths`, live probes (403 for `Origin: null`, no CORS header on `/api`) |
| **F-03** | MEDIUM | Ping-matching adoption of a foreign listener, no-op `stop()` on the adopted handle, no duplicate refusal | Adoption removed: `startNestManagerPlugin` refuses `EADDRINUSE` (`src/server/plugin.js:58`), the handle is never `adopted` (`:65`), and `stop()` always closes the listener the plugin owns | `stage2-http-security.test.mjs`, `stage2-plugin-manifest.test.mjs`, live restart |
| **F-04** | MEDIUM | Host service proxy checked `Origin` only | `serviceHostAllowed` accepts only loopback/container names, the configured public gateway host, the gateway address or this host's own name; anything else is refused before the capability is looked at | `TestPluginPageServiceSpec`, `TestPluginPageServiceDown`, `TestPluginPagePolicyBehindProxyHost`, live probe (`Host: evil.example` → 403) |
| **F-05** | MEDIUM | Nonce in the request URL query and the capability as a URL path segment | URL carries only the public locator; the capability travels in `X-Magpie-Page-Capability` and the nonce in `X-Magpie-Request-Nonce` (`pagesession.go:37-38`), both stripped before forwarding; the transport rejects a nonce in a query | `TestPluginPageServiceNonceConcurrentHTTP`, `TestPluginPageReloadRotatesSessionHTTP`, `TestPluginPageDuplicateNavigationBeforeAssetsKeepsSessionHTTP` |
| **F-06** | LOW | Nonce bound the decoded path while the proxy forwarded `RawPath` | `canonicalServicePath` rejects encoded separators, double encoding, dot segments and backslashes; the identical canonical string is used for nonce binding and for forwarding (`pageservice.go:141-142`, `:306`) | `TestPluginPageServiceNonceBindingEdgePaths`, `TestPluginPageServiceNavigationRotatesSessionHTTP` |

## 4. Preserved safe behaviour

TTL and revocation, atomic one-use nonces, SSE cancellation on unload, cookie
stripping, `connect-src 'none'` page CSP, no credential forwarding upstream and the
Control Center's `Host`/`Origin`/secret gate all remain in force. The 27 channel
implementations in `plugins/magpie-nest/lib/**` are untouched.

## 5. Patch-chain integrity

The chain `pristine → stage2.1 → stage2.1.3-security → stage2.1.3-showwhen` was
re-applied on a clean copy of the pristine 0.1.6863 source:

- all three patches pass `git apply --check` and apply cleanly in order;
- all 14 files touched by the two new artifacts are **byte-identical** to the tree
  the tests and the live runs used (`/tmp/s213-work`).

Log: `docs/browser-runtime/evidence/stage2.1.3/patch-chain.log` (14 `identical`,
0 `DIFFERENT`).

## 6. Build identity used for the live runs

| Item | Value |
|---|---|
| Binary | `/tmp/s213-app/Contents/MacOS/magpie` |
| SHA-256 | `daa152e107d93ef0031ae67538b12506259d675cda6acc35122736d174178f9e` |
| Size / mtime | 112517138 bytes / 2026-12-21 16:14:25 |
| Build line | `go build -tags "production grpcnotrace" -trimpath -ldflags="-s -w -X main.version=0.1.6863"` with the footprint/leandeps overlays |
| Source | `/tmp/s213-work` = 0.1.6863 + the three patches above |

## 7. Live verification (real builds, not mocks)

### Desktop (isolated Wails app, profile `/tmp/s213-live2/home`)

- `showTab:true`: `鹊巢` tab present; page renders styled with the original icon,
  `MAGPIE BRIDGE · 已连接`, stat cards `14 Provider 渠道` / `17 账号条目` / `687 模型目录` /
  `— 认证有效性`, provider overview snapshot `2026-12-21 08:23:48 UTC`.
- All six views render (Providers, Chat with `Stage 3 Gate 前不会发送请求`, Browser Runtime
  `安装、更新、卸载与启动/停止尚未开放`, Activity `只读事件流已连接。`, Settings).
- `showTab:false`: **no** `鹊巢` tab in the top bar. `设置 → 插件` still shows the panel
  (`在侧边栏显示鹊巢页签`); toggling it on makes the tab appear immediately and
  `plugins.json` persists `{"port":3490,"showTab":true}`.
- Service hardening probes against the live plugin service on `127.0.0.1:3490`:
  no secret → 403, `Origin: null` → 403, `Host: evil.example` → 403, wrong secret → 403,
  and **no** `Access-Control-Allow-Origin` on `/api/*`.

### Web (`magpie web --addr 127.0.0.1:3513`, same profile)

- `showTab:false`: no `鹊巢` entry in the sidebar; `设置 → 插件` renders the sandboxed
  `plugin-panel` iframe (`sandbox="allow-scripts"`, `referrerpolicy="no-referrer"`) with the
  same switch; toggling it on restores the sidebar entry.
- Installed Plugins → 选项 shows the raw options JSON `{"port":3490,"showTab":false}`
  with `下一个请求起生效`; the plugin row lists all 27 `鹊巢 · …` providers as 未登录.
- With the tab shown, the full Manager page renders with live provider rows
  (`AutoSwitch` 1 个模型, `Cline` 2 个账号 363 个模型, `CodeArts` 9 个模型,
  `GitHub Copilot` 30 个模型) and quota snapshots (`WorkBuddy` `Credits: 500 / 500`,
  `读取于 2026-12-21 08:44:55 UTC`).

Screenshots: `docs/browser-runtime/evidence/nest-manager/stage2.1.3-split/`
(13 files: desktop overview + six views, `showTab:false` no-tab, both settings-switch
states, Web settings switch off/on, Web tab visible, Web installed-options JSON).

## 8. NOT VERIFIED

- Real provider credentials were absent in the isolated profiles, so quota/auth values
  surface as `Unknown`/unavailable rather than as live vendor data. This is by design of
  the read-only bridge, but it means **live authenticated provider data is NOT VERIFIED**.
- Web was driven through headless Chrome CDP against the loopback Web build; a real
  user browser session with the user's own Magpie instance is **NOT RUN**.
- The `showWhen` artifact has no upstream acceptance: it is a local patch artifact only,
  and integration into an authorized fork is still the owner's decision.
- Root `npm test` still exits non-zero because of the pre-existing HUD failure
  `list_quotas：不可用 —— 没有 CLI 时每项 status=failed 且带 notice`
  (`plugins/magpie-hud/test/list-quotas.test.mjs`); HUD source was not touched.

## 9. Integration ordering for an authorized fork

1. `stage2.1-magpie-0.1.6863.patch` (already accepted as history, unchanged hash).
2. `stage2.1.3-security-magpie-0.1.6863.patch` — security remediation.
3. `stage2.1.3-showwhen-magpie-0.1.6863.patch` — depends on 1 and 2 (its
   `pluginpage.go` hunk sits in the gate introduced by 2's file state).

Stage 3 remains BLOCKED until the owner signs off this stage with real accounts.
