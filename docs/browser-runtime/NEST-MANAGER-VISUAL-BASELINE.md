# Nest Manager — Frozen Visual Baseline

Date: 2026-12-21
Status: **FROZEN** (Owner decision, 2026-12-21). Track B is closed for feature work; only defects found in real use are fixed.
Applies to: `plugins/magpie-nest/manager/**` (page, panels, web UI, bridge glue) and its manifest entries in `plugins/magpie-nest/package.json`.

## 1. What is frozen

| Frozen item | Contract |
|---|---|
| Six primary navigation entries | Overview (总览), Providers, Chat, Browser Runtime, Activity (活动记录), Settings (设置) — same responsibilities, same order, same grouping (`工作区` / `系统`) |
| Brand | Simplified `鹊巢`, Traditional `鵲巢`, English `Nest`, `ja` ネスト, `de` Nest, `ko` 둥지 — in page title, sidebar brand, breadcrumb, and both panel titles |
| Icon | Original `plugins/magpie-nest/icon.svg`, byte-identical in all four places |
| Layout | Nest design: dark sidebar rail + light content column, hero card, metric cards, provider/quota cards — **not** a generic admin console |
| Data honesty | `on: true` renders as enabled-in-config, never "Authenticated"; missing fields stay `Unknown`; quota snapshots show `readAt`/fresh/stale; no demo data |
| Gating | Chat read-only; browser engine install/start/uninstall disabled |
| Architecture | No re-implemented Provider DTO, no re-implemented Bridge or Session manager; page talks only to the typed bridge over existing transports |

Icon identity (verified in this pass):

```
caf30568e9794a1a12609c710ef5f7e43cf8f93ef23dca4813abbf59f6a304b9  plugins/magpie-nest/icon.svg
caf30568e9794a1a12609c710ef5f7e43cf8f93ef23dca4813abbf59f6a304b9  plugins/magpie-nest/manager/page/icon.svg
caf30568e9794a1a12609c710ef5f7e43cf8f93ef23dca4813abbf59f6a304b9  plugins/magpie-nest/manager/web/icon.svg
caf30568e9794a1a12609c710ef5f7e43cf8f93ef23dca4813abbf59f6a304b9  plugins/magpie-nest/package.json magpie.icon (decoded)
```

## 2. Evidence layout (canonical)

```
docs/browser-runtime/
├── NEST-MANAGER-INTEGRATION.md      implementation record
├── NEST-MANAGER-TEST-REPORT.md      test evidence + requirement matrix
├── NEST-MANAGER-VISUAL-BASELINE.md  this file (freeze contract)
└── evidence/nest-manager/
    ├── desktop/    Desktop (Wails) rendering evidence
    ├── web/        Web (magpie web) rendering evidence
    ├── settings/   settings-panel switch on/off, Desktop + Web
    └── csp/        actual response headers (page + service), tokens redacted
```

Any future visual change must add a Desktop/Web pair of screenshots to `desktop/` and `web/` before it can be considered done.

## 3. Settings entry consistency (both slots, one store)

Both panels point at the same file and the same persisted option, so there is no per-slot state:

| Aspect | Value |
|---|---|
| Panel file | `manager/page/settings.html` for `slot: "settings"` and `slot: "provider"` (`plugins/magpie-nest/package.json:76-104`) |
| Script | `manager/page/settings.js` — one code path for both slots |
| Read | `window.magpie.options.get()` → `options.showTab` |
| Write | `window.magpie.options.set({ ...current, showTab: next })` |
| Store | Magpie `plugins.json` `options` of the `magpie-nest` spec (verified live: `{"port":3487,"showTab":false|true}`) |
| Guard | `stage2-plugin-manifest.test.mjs` asserts both panels use the same file, and the VM test asserts the exact persisted object |

Because both slots read and write the same `showTab` key in the same plugin options object, a change made in Settings → 插件 is immediately visible in the provider editor panel and vice versa (same store, no cached copy).

## 4. CSP ownership after removing the meta policy

The page no longer declares a `<meta http-equiv="Content-Security-Policy">`; the Host response header is the single source of truth. Verified headers (tokens redacted, full files under `evidence/nest-manager/csp/`):

| Response | Headers | Key directives |
|---|---|---|
| Web page `/_magpie/plugin/<token>/index.html` | **1** `Content-Security-Policy` | `sandbox allow-scripts`; `default-src 'none'`; `script-src <token folder> 'sha256-…' 'sha256-…' data:`; `style-src <token folder> 'unsafe-inline'`; `connect-src 'none'`; `frame-src 'none'`; `frame-ancestors 'self'`; `object-src 'none'`; `base-uri 'none'`; `form-action 'none'`; plus `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff` |
| Web service `/_magpie/plugin/<token>/_magpie/service/` | **2** `Content-Security-Policy` (service's own, `'self'` rewritten by `serviceSelf` to the proxy root, **plus** `sandbox allow-scripts; frame-ancestors 'self'`) | `connect-src 'self' <token folder>`; `script-src 'self' <service root> <token folder>`; no `unsafe-eval`; the second header only adds the sandbox and frame-ancestors |
| Desktop service (Wails) | service policy rewritten with `wails://localhost/...` sources, then the sandbox policy | same shape, scheme-specific sources (`evidence/nest-manager/csp/desktop-service-csp.txt`) |

Multiple `Content-Security-Policy` headers are intersected by browsers, so the service response is stricter than either header alone, not looser. No `connect-src` widening, no `unsafe-eval`, no `frame-ancestors *`.

Negative probes on the isolated Host (Web, `127.0.0.1:3512`):

| Probe | Result |
|---|---|
| Service request with `Host: evil.example` | `403` |
| Page asset without the window cookie | `200` (token in the path is the key; assets hold no data) |
| Service request with `Origin: null` | `200` — the sandboxed frame's own origin; documented Host behaviour, and the remaining reason F-02/F-01 stay open on the Desktop track |
| Service request with the window cookie and the page token | `200` |

The last two rows are Host behaviour, not Manager behaviour; they are recorded here so the CSP/authorization boundary is not mistaken for "Manager passes Host security".

## 5. What this baseline does NOT claim

- Not a Host security verdict. `showWhen` and the F-01…F-06 remediations live on Track A (Stage 2.1.3).
- Not real-data verification: provider/account/quota assertions are fixture-based; live isolated profiles had no vendor credentials, so data surfaced as `unavailable`, never as fake `Ready`.
- Not proof of the frozen Stage 2.1 Host: tab show/hide was verified on the isolated exploratory Host only.

## 6. Change rules from here

1. Do not rename, reorder, or repurpose the six navigation entries.
2. Do not change the brand strings or the icon bytes.
3. Do not add Provider DTO, Bridge, or Session logic in `manager/`.
4. Never render `Unknown` as ready/authenticated.
5. Every visual change ships a Desktop + Web screenshot pair under `evidence/nest-manager/`.
6. Any new panel or option must keep the `settings` entry reachable while the tab is hidden.
