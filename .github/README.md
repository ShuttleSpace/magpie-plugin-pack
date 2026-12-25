<p align="center"><img src="../logo.svg" width="128" alt="Magpie Plugin Pack logo"/></p>

<h1 align="center">Magpie Plugin Pack · <code>magpie-plugin-pack</code></h1>

> **Author:** 鸿枫 / [hongmaple](https://scale-os.hongmaple.top/) · **Upstream:** [github.com/hongmaple0820/magpie-plugin-pack](https://github.com/hongmaple0820/magpie-plugin-pack)
> **License:** [Magpie Plugin Pack Community License v2.0](../LICENSE) — artifacts are free for any use, commercial use included; commercial use of the source code requires a paid license
> **Author Website:** <https://scale-os.hongmaple.top/> · **GitHub Pages Site:** <https://hongmaple0820.github.io/magpie-plugin-pack/> · **Cloudflare Primary Site:** <https://magpie-plugin-pack.hongmaple.top/> · **Commercial Licensing:** [2496155694@qq.com](mailto:2496155694@qq.com)

<p align="center">Two independent Magpie / OpenCode v1 plugins: <strong>27 web-session &amp; IDE AI channels (<code>magpie-nest</code>)</strong> + <strong>Desktop HUD &amp; 7 MCP tools for local AI coding agents (<code>magpie-hud</code>)</strong></p>

<p align="center">
  <strong><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a></strong> · <strong><a href="https://hongmaple0820.github.io/magpie-plugin-pack/">GitHub Pages Site</a></strong> · <strong><a href="https://magpie-plugin-pack.hongmaple.top/">Cloudflare Primary Site</a></strong> · <strong><a href="../CHANGELOG.md">Changelog</a></strong> · <strong><a href="../ROADMAP.md">Roadmap</a></strong> · <strong><a href="../TUTORIAL.md">Tutorial</a></strong> · <strong><a href="../FAQ.md">FAQ</a></strong> · <strong><a href="../CONTRIBUTING.md">Contributing</a></strong>
</p>

> \[ ✅ **Artifacts free — any use, commercial included, no application** \] · 💼 \[ **Commercial use of the source requires a paid written license** \] · 📌 \[ **Attribution &amp; upstream link required either way** \] · [Full license](../LICENSE)

<p align="center">
  <a href="https://github.com/hongmaple0820/magpie-plugin-pack/actions/workflows/test.yml"><img src="https://github.com/hongmaple0820/magpie-plugin-pack/actions/workflows/test.yml/badge.svg" alt="tests"/></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-Community%20v2.0%20(Artifacts%20Free)-10b981.svg" alt="License"/></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%3E%3D22-339933.svg" alt="Node.js"/></a>
  <a href="https://hongmaple0820.github.io/magpie-plugin-pack/"><img src="https://img.shields.io/badge/Website-GitHub%20Pages-6366f1.svg" alt="Docs Website (GitHub Pages)"/></a>
  <a href="https://magpie-plugin-pack.hongmaple.top/"><img src="https://img.shields.io/badge/Website-Cloudflare%20Pages-f6821f.svg" alt="Docs Website (Cloudflare Pages)"/></a>
  <a href="../CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-f59e0b.svg" alt="PRs Welcome"/></a>
</p>

This repository (`magpie-plugin-pack`) publishes **two independent plugins** under `plugins/`, both standard OpenCode v1 packages that you can install separately or together:

| Plugin | What it is | Install |
| --- | --- | --- |
| **`magpie-nest`** | One zero-dependency omnibus package for **27 web-session & IDE AI channels** (`config` / `auth` / `provider`); its entry exports 27 plugin functions with a built-in **Coding-Agent Tool Bridge**, **RiskGuard v2 anti-ban guardrails**, and **one-click OAuth / browser login** — **one install, 27 independently signed-in providers**. | `magpie plugin add <repo>/plugins/magpie-nest` |
| **`magpie-hud`** | A desktop HUD for local AI coding agents: two halves sharing one engine — a **panel** (105+ host-aligned agents, 27 local session scanners, provider quotas, usage/cost, RiskGuard cooldown visibility, message delivery) plus **7 MCP tools** (`list_sessions` / `send_message` / `start_session` / `get_message` / `list_quotas` / `get_usage_summary` / `update_hud_settings`); on Windows it spawns an always-on-top native window as soon as the plugin loads. | `magpie plugin add <repo>/plugins/magpie-hud` |

Multi-account pools, failover, quota display, and auto-update are handled by `magpie`.

---

## Included Plugins

### `magpie-nest`: 27 Web-Session & IDE AI Channels

Everything lives in [plugins/magpie-nest](../plugins/magpie-nest). Each channel's implementation lives under `lib/<id>/` with its own README.

| Provider ID | Channel | Sign-in |
| --- | --- | --- |
| `nest-inkstone` | Shusheng Inkstone (Discovery): Orbit Agent + TokenPlan API, credit usage | Windows desktop client import (one click, no browser), or web SSO |
| `nest-lobsterai` | Youdao LobsterAI: 18 models (DeepSeek V4 / Kimi K2.x / Qwen3.x / MiniMax M3 / Doubao Seed 2.x / GLM-5.x), SSE-only endpoints, daily check-in | One-click loopback OAuth (recommended), or paste redirect URL / token |
| `nest-zai-web` | Z.ai web: GLM-5.3 / 5.2 / 5.1 / 5, OpenAI-compatible passthrough | One-click browser login (recommended), or paste web token |
| `nest-opencode-free` | OpenCode free anonymous pool: 9 models, no account | One click, no input |
| `nest-glm` | Zhipu ChatGLM web: GLM-5.3 / 5.2 / 5, signed requests + cumulative shard stream + tool bridge | One-click browser login (recommended), or paste `chatglm_refresh_token` |
| `nest-qwen-ai` | Qwen AI web (`chat.qwen.ai`): 10 models, session-then-message + tool bridge | One-click browser login (recommended), or paste web token |
| `nest-perplexity` | Perplexity web: 11 models (auto / sonar / pplx_pro / GPT-5.4 / Claude / Gemini / Grok), SSE differential patch stream | One-click browser login (recommended), or paste session cookie |
| `nest-kimi-web` | Kimi web: K3 / K2.7-Code / K2.6 / K2.5, gRPC-Web framing + tool bridge | One-click browser login (recommended), or paste access token |
| `nest-qwen-web` | Tongyi Qianwen web: 9 Qwen3 models, full multi-turn memory + reasoning + tool bridge | One-click browser login (recommended), or paste cookie / `tongyi_sso_ticket` |
| `nest-doubao` | Doubao web: real-browser `pageStream` / `pageRequest` + multi-turn memory + tool bridge | One-click browser login (recommended), or paste cookie |
| `nest-loomy` | iFlytek Loomy: 8 models + dynamic catalog + points quota + daily check-in | SMS verification login (recommended), or paste session token |
| `nest-gemini-code-assist` | Gemini Code Assist: v1internal native Function Calling (`thoughtSignature`) + 5h/7d quota | Google loopback OAuth (recommended), or paste credential JSON |
| `nest-raccoon` | SenseTime Raccoon Work: dynamic catalog + points balance + auto-refresh | WeChat QR pure-API polling (recommended), browser login, or paste token |
| `nest-agnes` | Agnes AI text models (image/video not implemented) | Paste API key |
| `nest-deepseek-web` | DeepSeek web: sha3 PoW (wasm bundled) + deferred cleanup + tool bridge | One-click browser login (recommended), or paste token / JSON |
| `nest-chatgpt-web` | ChatGPT web (**experimental**): sentinel + PoW/turnstile + `/f/conversation` + optional real-browser channel + tool bridge | One-click browser login (recommended), or paste token / JSON |
| `nest-qoder` | Alibaba Qoder **Global** (`qoder.com`): 17 models, COSY encrypted envelope | Device-code OAuth, or PAT |
| `nest-qoder-cn` | Alibaba Qoder **China** (`qoder.cn`): 11 models (`qmodel_*` family) | Device-code OAuth, or PAT |
| `nest-trae-global` | ByteDance TRAE **Global** (`trae.ai`): ~67 models, SOLO protocol + auto-refresh | One-click loopback OAuth (recommended), or paste IDE token |
| `nest-trae-cn` | ByteDance TRAE **China** (`trae.cn`): ~88 models, SOLO protocol + auto-refresh | One-click loopback OAuth (recommended), or paste IDE token |
| `nest-workbuddy-ai` | Tencent WorkBuddy **Global** (`workbuddy.ai`): 21 models, OpenAI-compatible | One-click OAuth, or paste token |
| `nest-workbuddy` | Tencent WorkBuddy **China** (`workbuddy.cn`): 17 models | One-click OAuth, or paste token |
| `nest-codebuddy` | Tencent CodeBuddy **China** (`copilot.tencent.com`) | One-click OAuth, or paste token |
| `nest-autoclaw` | Zhipu AutoClaw **Global** (`autoglm.ai`): 4 models | One-click OAuth, or paste token |
| `nest-autoclaw-cn` | Zhipu AutoClaw **China** (`zhipuai.cn`): 4 models | SMS login, or paste token |
| `nest-cline` | Cline: OpenAI-compatible, dynamic remote catalog (Free / Recommended / Cline Pass) | Device-code OAuth (recommended), or paste `workos:` token |
| `nest-minimax` | MiniMax Code (China): Anthropic Messages bridge, 4 models (M3.1-Flash / M3 / M2.7-highspeed / M2.7) | Device-code OAuth |

> **Zero-conflict namespace**: All 27 channels carry a `nest-*` provider ID prefix (and the vendor's own display name, e.g. ChatGPT, Qwen) so `magpie-nest` never collides with, overrides, or shares credential slots with any existing or future community plugins.
>
> **Both editions ship** where a vendor separates accounts: Qwen (`nest-qwen-ai` / `nest-qwen-web`), Zhipu (`nest-zai-web` / `nest-glm`), Qoder, TRAE, Tencent WorkBuddy, and Zhipu AutoClaw each get independent provider IDs and credentials.
>
> ⚠️ All channels use reverse-engineered web/IDE protocols rather than official APIs: upstream changes may break them at any time, and accounts carry rate-limit or ban risks — do not use a primary account.

#### One-Click Browser Login & RiskGuard v2 Guardrails

- **10 web-session channels with automated browser token capture**: `zai-web`, `glm`, `qwen-web`, `qwen-ai`, `kimi-web`, `doubao`, `perplexity`, `raccoon`, `deepseek-web`, and `chatgpt-web`. Cross-platform Chrome/Edge discovery (Windows / macOS / Linux), proxy env passthrough (`MAGPIE_NEST_PROXY` / `HTTPS_PROXY`), stale JWT rejection, clean abort on manual window close, and distinct `accountId` derivation for **multi-account pools**.
- **5 pure-API automated OAuth / QR / SMS flows**: `gemini-code-assist`, `trae-cn` / `trae-global`, `lobsterai` (loopback OAuth), `raccoon` (WeChat QR polling + auto-refresh), and `loomy` (HMAC-SHA1 SMS + quota + daily check-in).
- **Coding-Agent Tool Bridge (`lib/bridge/toolBridge.mjs`)**: Brings `tools` / `tool_calls` and full multi-turn context to reverse-engineered web channels for OpenCode / DSH / Claude Code workflows; `gemini-code-assist` supports native `functionDeclarations` + `thoughtSignature` continuation.
- **RiskGuard v2 & HUD Integration**: Strict per-account serialization (`maxConcurrency: 1`), human-like jitter, HTTP 200/4xx risk & 402 quota-exhaustion detection, exponential-backoff local circuit breaker (`429 + Retry-After` triggers automatic host failover), and sanitized cooldown telemetry synced to `magpie-hud`.

### `magpie-hud`: Desktop HUD & 7 MCP Tools for Local AI Coding Agents

<p align="center">
  <img src="../docs/magpie-hud-showcase.jpg" alt="Magpie HUD (鹊楼) frameless floating desktop HUD, desktop pet Xiaoque, and overview dashboard with 24h usage chart and 3D thermal receipt" width="100%"/>
  <br/>
  <sub>Magpie HUD preview: frameless floating top HUD pill, desktop pet Xiaoque, overview dashboard, and interactive 3D thermal compute receipt</sub>
</p>

| Floating HUD (bar / notch) | Side dock (auto-switches at screen edge) |
| --- | --- |
| ![Floating HUD pill](../docs/assets/hud-bar.png) | ![Side dock mode](../docs/assets/hud-dock-vertical.png) |

| Dashboard · sessions | Quotas (risk alert + 429 log) |
| --- | --- |
| ![Dashboard sessions view](../docs/assets/hud-panel-sessions.png) | ![Quotas view](../docs/assets/view-quotas.jpg) |

| Usage and performance (dual-ledger) | Intel radar (multi-source cross-check) |
| --- | --- |
| ![Usage view](../docs/assets/view-usage.png) | ![Intel radar view](../docs/assets/view-intel-radar.png) |

| Settings · pet skins \& moods | 3D thermal compute receipt |
| --- | --- |
| ![Pet skins settings](../docs/assets/settings-pet-skins.jpg) | ![3D thermal receipt](../docs/assets/receipt-thermal.jpg) |

| Magpie "Plugins → Providers" channel list | HUD floating over the host window |
| --- | --- |
| ![Magpie provider list](../docs/assets/magpie-channels.jpg) | ![HUD over Magpie](../docs/assets/hud-in-chat.jpg) |

Two halves sharing one data engine (session scanner / journal / quota reader):

- **Panel half**: Full parity with host `magpie` (105+ built-in agent definitions + dynamic sync from `applied.json` / `wsl.json` including WSL instances, plus **27 local session scanners** with strict honesty invariants); quota ring cards across local & host providers (progress, reset countdown, 24h sparkline, burn rate, smart recommendations), 24h/7d/30d/90d usage and cost (`unpriced` separated honestly); RiskGuard cooldown status and message delivery with 15-second reminder cards. Works both as a plugin page and inside `magpie`'s panel slots.
- **Tool half**: **7 MCP tools** available to any MCP-capable agent — `list_sessions` / `send_message` / `start_session` / `get_message` / `list_quotas` / `get_usage_summary` / `update_hud_settings`.
- **Desktop HUD (Windows)**: An always-on-top native window spawned as soon as the plugin loads. Default is the **Rust + WebView2 shell** (`desktop-rust/`, sharing the panel's design tokens: 52px floating status bar, double-click to expand running sessions, pending approvals with approve/deny, and totals); the **Go + Win32 GDI** build (`desktop-native/`) serves as a zero-WebView2 fallback. When neither binary is present the plugin skips it cleanly and the web page continues working.
- **Answer for you**: Approvals and user-question prompts live in the agent client's process memory, so a companion DSH plugin can be installed directly from Settings ("Install to DSH", restart to apply) to surface approval/question prompts right in the panel.
- **Platform boundary**: The desktop HUD ships on all three platforms (Windows x64 / macOS Apple Silicon + Intel / Linux x64, built in the cloud by GitHub Actions). Per-platform differences are documented in [plugins/magpie-hud/README.md](../plugins/magpie-hud/README.md#平台支持矩阵): Linux has no tray icon and no click-through, and macOS cannot raise an existing HUD window from a second instance. The web panel and the 7 MCP tools work everywhere.

---

## Install & Quick Start

> **Requirements**: Node.js `>= 22`, Magpie (or OpenCode v1 compatible host).

```powershell
git clone https://github.com/hongmaple0820/magpie-plugin-pack.git
cd magpie-plugin-pack

# Interactive entry: branded banner with author info, numbered menu for install / update / status / doctor / heal / uninstall
.\install.ps1                  # Windows
# ./install.sh                 # macOS / Linux

# Silent one-shot install for both plugins (non-interactive, stdout is pure parseable JSON)
.\install.ps1 -Action install -Yes
# ./install.sh install --yes

# Or install individually
magpie plugin add "<path-to-repo>/plugins/magpie-nest"   # 27-channel omnibus
magpie plugin add "<path-to-repo>/plugins/magpie-hud"    # Desktop HUD + 7 MCP tools
```

- Or in the Magpie app: **Plugins → Add plugin** and paste either plugin folder path. Each plugin is independent.
- Channels you do not sign in to stay inert and never affect other channels.

### Sign In & Smoke Test

```powershell
magpie plugin login nest-inkstone     # One-click desktop client import on Windows, or web SSO
magpie provider test nest-inkstone    # Send a minimal health-check request
magpie quota                          # View balance & 5h/7d windows
magpie plugin                         # Inspect installed plugins, accounts, and models
```

### Update, Status & Uninstall

The root scripts and the zero-dependency `magpie-pack` CLI (`scripts/magpie-pack.mjs`, also exposed as `bin` via `node scripts/magpie-pack.mjs` or `npx .`) share one experience: every interactive flow opens with a **branded banner** (product + current version, one-line value, author 鸿枫 / hongmaple, author website, project website, license); the install wizard has numbered steps, defaults, a plan summary and a result recap; `update` previews current → latest before confirming; `uninstall` lists what is removed and which data path is kept (personal data under `~/.magpie-agents` is kept by default and purging requires a second confirmation); `NO_COLOR` is honoured and Ctrl+C reports cancellation clearly. Non-TTY runs or `-Yes` / `--yes` / `--json` print **no banner or prompts** and emit pure JSON on stdout.

```powershell
# Interactive menu (Enter = 1 install; switch to update / status / doctor / heal / uninstall)
.\install.ps1                             # Windows
# ./install.sh                            # macOS / Linux

# Inspect versions, registration, desktop HUD process & agent hook health
.\install.ps1 -Action status              # Windows (JSON when non-TTY)
# ./install.sh status                     # macOS / Linux

# Safe update (TTY previews current → latest and confirms; stops HUD, protects dirty git trees, syncs outdated hooks)
.\install.ps1 -Action update              # Windows
# ./install.sh update                     # macOS / Linux
.\install.ps1 -Action update -CheckOnly   # check only, pure JSON
.\install.ps1 -Action update -Auto        # non-interactive update, pure JSON

# Safe uninstall (stops HUD, removes managed hooks without overwriting user configs, keeps ~/.magpie-agents by default)
.\uninstall.ps1                           # Windows
.\uninstall.ps1 -DryRun                   # preview only, deletes nothing
# ./uninstall.sh --dry-run
# ./uninstall.sh --purge-data             # interactive mode requires typing PURGE as a second confirmation; non-TTY requires --yes
```

- CLI directly: `node scripts/magpie-pack.mjs <install|update|uninstall|status|doctor|heal> [--plugin all|hud|nest] [--magpie <path>] [--yes|--json|--check-only|--auto|--dry-run|--purge-data]`.
- **Managed (`npm` / `github:`) installs**: Can enable automatic update checks & silent updates in **Magpie HUD Settings → Section 8 (Version, Auto-Update & Safe Uninstall)**, aligned with `magpie plugin autoupdate`.
- **Local folder / Git installs**: Toggle off & back on in **Plugins → Installed**, or restart Magpie after pulling updates.

---

## Static Documentation Website

- **Two entries (both kept online so a single provider outage cannot cut you off)**:
  - **GitHub Pages mirror**: [https://hongmaple0820.github.io/magpie-plugin-pack/](https://hongmaple0820.github.io/magpie-plugin-pack/)
  - **Cloudflare Pages custom-domain primary site**: [https://magpie-plugin-pack.hongmaple.top/](https://magpie-plugin-pack.hongmaple.top/) (origin: [https://magpie-plugin-pack.pages.dev/](https://magpie-plugin-pack.pages.dev/))
- **Single source of truth**: [`docs/site-links.js`](../docs/site-links.js) — the site footer, all four READMEs, the release guide and `site-check` read from it; change the domain there first, then run `docs:sync`.
- **Source**: [`docs/index.html`](../docs/index.html) / [`docs/site.css`](../docs/site.css) / [`docs/site.js`](../docs/site.js) (zero build step, English default with live `中文 / EN` toggle, Dark/Light theme switcher, searchable 27-channel directory, interactive install command generator, Roadmap, Changelog, and Community section).
- **Roadmap & Changelog**: [site `#roadmap`](https://hongmaple0820.github.io/magpie-plugin-pack/#roadmap) / [site `#changelog`](https://hongmaple0820.github.io/magpie-plugin-pack/#changelog), driven by the single [`docs/releases.js`](../docs/releases.js) data file and kept in sync with [`ROADMAP.md`](../ROADMAP.md) / [`CHANGELOG.md`](../CHANGELOG.md).
- **Auto-Deploy**: [`.github/workflows/pages.yml`](./workflows/pages.yml) publishes the GitHub Pages mirror; [`.github/workflows/deploy-cloudflare-pages.yml`](./workflows/deploy-cloudflare-pages.yml) deploys to Cloudflare Pages and binds the custom domain (see [docs/RELEASE.md §8](../docs/RELEASE.md)).
- **Local Preview**: Open `docs/index.html` directly in a browser or run `npx serve docs`.

---

## Tests & Verification

One command at the repo root runs both plugins' test suites across platforms:

```bash
npm test
# Runs node scripts/test-all.mjs across plugins/*/package.json

# Optional: HUD honesty + packaging check & offline channel smoke
npm --workspace=plugins/magpie-hud run check
npm run smoke:nest
```

Each package's load & packaging invariants are verified automatically: `magpie-nest` exports exactly 27 plugin functions (plus bundled deepseek wasm), and `magpie-hud` exports exactly 1 plugin function (`MagpieHudPlugin`). GitHub Actions ([`.github/workflows/test.yml`](./workflows/test.yml)) runs the full suite on **Ubuntu + Windows** on every push and PR.

---

## Repository Layout

```text
magpie-plugin-pack/
├── .github/
│   ├── README.md / README.zh-CN.md     # GitHub default EN + ZH READMEs
│   ├── PULL_REQUEST_TEMPLATE.md        # PR checklist
│   ├── ISSUE_TEMPLATE/                 # Bug & Feature templates
│   └── workflows/                      # test.yml, hud-native.yml, pages.yml
├── docs/                               # Static docs website (GitHub Pages) & design notes
│   ├── index.html / site.css / site.js / .nojekyll
│   ├── magpie-hud-showcase.jpg
│   └── assets/                         # Sponsorship QR codes (wxPay.jpg, zfb.jpg)
├── README.md                           # Root Simplified Chinese README (for Gitee / domestic hosts)
├── CONTRIBUTING.md / .zh-CN.md         # Bilingual contributor guides
├── LICENSE                             # Magpie Plugin Pack Community License v2.0 (artifacts free, source paid)
├── install.ps1 / install.sh            # One-shot installer for both plugins
├── scripts/test-all.mjs                # Cross-platform test runner
└── plugins/
    ├── magpie-nest/                    # 27-channel omnibus (zero runtime dependencies)
    │   ├── index.mjs                   # Exports exactly 27 plugin functions
    │   ├── lib/<id>/                   # Per-channel protocol code + README
    │   ├── assets/                     # deepseek-web sha3 wasm
    │   └── test/                       # Unit & packaging tests
    └── magpie-hud/                     # Desktop HUD: panel + 7 MCP tools
        ├── index.mjs                   # Exports exactly 1 plugin function
        ├── lib/                        # Engine (sessions / journal / quotas / 7 MCP tools)
        ├── page/ webapp/               # Zero-build web panel assets
        ├── desktop-rust/               # Windows native shell (Rust + WebView2, default)
        ├── desktop-native/             # Windows fallback shell (Go + Win32 GDI)
        └── test/                       # Unit & integrity tests
```

---

## Contributing

Bug fixes, protocol adaptations, new channels, translations, and HUD improvements are warmly welcome! Please read [CONTRIBUTING.md](../CONTRIBUTING.md) ([简体中文贡献指南](../CONTRIBUTING.zh-CN.md)) and open a [Pull Request](https://github.com/hongmaple0820/magpie-plugin-pack/pulls).

---

## License

This project is licensed under the **[Magpie Plugin Pack Community License v2.0](../LICENSE)**. The short version: **using the artifacts we publish is free; making money out of our source code is what needs a paid license.** (Built on the PolyForm Perimeter License 1.0.1, plus the artifact/source split and attribution terms. Copies obtained under v1.0 remain licensed under v1.0.)

### ✅ Free — use the artifacts, no license needed

The npm packages (`magpie-nest` / `magpie-hud`), the four-platform GitHub Release bundles and offline `.tgz`, the `dist/` output, and the documentation site are **free for any purpose**, including:

- **internal use by any company**, in development and production, at any scale, no application required;
- **deployment inside your own commercial product or service** — sold, subscribed, metered, or ad-supported; the artifact is a dependency and your product stays entirely yours;
- **delivery of paid client work** — install and configure the plugins for a paying client and charge for it;
- **paid training, courses and support** (without misrepresenting yourself as the author or an official channel);
- **any personal, teaching, research or non-profit use**.

No copyleft, no source disclosure, no royalty. Your product, your code and your data remain yours.

### 💼 Paid — commercial use of the source code

A paid written commercial source license is required when you:

- **fork or modify the source** for a commercial purpose (including private internal forks);
- **redistribute a modified source**, or ship a closed-source derivative as your own product (rebranded, re-skinned, repackaged);
- offer a **paid hosted, managed, packaged or white-labelled service** built on the source (including a commercial relay pool built on the channel implementations);
- **merge a substantial part of the source** into another product instead of consuming it as a dependency.

### 📌 Applies either way

- **Mandatory attribution** — keep `LICENSE` and the bundled third-party notices, and credit the original author and upstream repository in at least two prominent places; a single credit in your dependency list is enough when you consume an unmodified artifact.
- **Do not sell a product whose main purpose is to replace Magpie Plugin Pack.**

### Required Attribution Notice

Every redistributed copy and derivative must display the following notice both at the top of its documentation and in its UI or release notes:

```text
This project is a derivative of Magpie Plugin Pack (magpie-nest / magpie-hud)
Original author: 鸿枫 / hongmaple
Upstream repository: https://github.com/hongmaple0820/magpie-plugin-pack
Licensed under the Magpie Plugin Pack Community License v2.0 — see the LICENSE file
```

### Commercial Licensing

Contact **[2496155694@qq.com](mailto:2496155694@qq.com)** (subject line: `"Magpie Plugin Pack Commercial License"`) and state the legal entity, intended commercial use, deployment model, expected revenue scale, and requested term. WeChat `mapleCx330` / QQ `2496155694` also work; QQ Group `628043364` is technical discussion only — for commercial licensing use email or the website.

### Disclaimer

This software is provided **"AS IS"**, without warranty or condition of any kind, express or implied. **You assume all risk** for using, modifying, deploying, or distributing it (including any upstream protocol changes, rate limits, or third-party account restrictions). The author is not liable for any direct or indirect damages — including device damage, account suspension, data loss, business interruption, or lost profits — arising from its use. To the maximum extent permitted by applicable law, the author's total liability is zero.

---

## Community

> This project calls the whole block — license, author, knowledge base, more products, sponsorship, community — **Community** (社区). Navigation, section headings (`06 / COMMUNITY`), README section names and all external communication use that name; the license terms themselves live in the section above.

**Author:** 鸿枫 / hongmaple · WeChat: `mapleCx330` · QQ: `2496155694` · Author Website: [https://scale-os.hongmaple.top/](https://scale-os.hongmaple.top/) · Project Docs: [GitHub Pages](https://hongmaple0820.github.io/magpie-plugin-pack/) / [Cloudflare Primary](https://magpie-plugin-pack.hongmaple.top/) · Email: [2496155694@qq.com](mailto:2496155694@qq.com)

### 🪐 Knowledge Planet · 枫琳agent社群 (¥99/year)

Grow together with serious AI coding developers in **枫琳agent社群** (hosted by 夏韵鸿枫 / 鸿枫):

- Exclusive skill packs & config templates
- Deep real-world case study breakdowns
- 1v1 Q&A with community experts
- Early access to new features

> 📌 Join Knowledge Planet: [https://t.zsxq.com/6T5Eq](https://t.zsxq.com/6T5Eq)
>
> ⚠️ Knowledge Planet is a **paid learning community, not a commercial licensing channel**. Any commercial use requires a separate written commercial source license via email or the author website; joining the community grants no commercial source rights.

<p align="center">
  <img src="../docs/assets/zsxq.jpg" alt="Knowledge Planet — 枫琳agent社群" width="220" />
</p>

### 📚 Knowledge Base (public)

**Agent OS knowledge &amp; engineering governance** — a continuously updated public knowledge base covering Agent OS blueprints, field practice, memory and context strategy, evaluation methods, open-source recommendations and model rankings. The Magpie channel protocol notes, guardrail design and honesty invariants land here too.

> 📌 Open the knowledge base: [https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb](https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb)

### 🤝 Sponsorship & Partners

- **[OpenDesign Router](https://go.open-design.ai/?utm_source=affiliate&utm_medium=creator&utm_campaign=affiliate_evergreen&utm_content=aff_097&ref=899f3749b63f4190961a5d37396e860a)** *(sponsored link)*: an AI model gateway for multi-agent teams — one API key for 100+ language, image, video and audio models with unlimited team seats and usage-based per-member budgets, handy when running many `magpie-nest` channels under one cost line. Signing up through this link may support the project at no extra cost to you; we never see your prompts or usage.

Partner picks follow three rules: we use the product ourselves for at least two weeks, it must genuinely help people running several AI agents or channels, and every commercial link is labelled and dismissible — a sponsorship never buys a technical conclusion. See the [site's sponsorship section](https://magpie-plugin-pack.hongmaple.top/#sponsor) for the full disclosure.

### 🧩 More Products

More open-source products, components and tools live on the author website: **[https://scale-os.hongmaple.top/](https://scale-os.hongmaple.top/)**

- [Memloom](https://github.com/hongmaple0820/memloom) · layered cognition and procedural memory OS
- [DSH Plugin Pack](https://github.com/hongmaple0820/dsh-plugin-pack) · native plugin suite for DeepSeek Harness
- [MapleStrike (枫击)](https://github.com/hongmaple0820/maple-strike) · browser tactics game with zero external assets
- [Magpie Plugin Pack](https://github.com/hongmaple0820/magpie-plugin-pack) · this project: multi-host plugin suite (27 Magpie Nest channels + Magpie HUD)

### ☕ Voluntary Sponsorship

Magpie Plugin Pack ships **27 web-session & IDE AI channels (`magpie-nest`)** alongside a **native Desktop HUD + 7 MCP tools (`magpie-hud`)**. If these plugins saved you time or improved your AI coding workflow, a voluntary sponsorship is warmly appreciated to support ongoing protocol maintenance and new features.

> Sponsorship is entirely voluntary and does not affect any right granted by the license — using the artifacts is free anyway.

<p align="center">
  <img src="../docs/assets/wxPay.jpg" alt="Sponsor via WeChat Pay" width="220" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="../docs/assets/zfb.jpg" alt="Sponsor via Alipay" width="220" />
</p>

**Community & Follow the Author:**

| Channel | Link |
| --- | --- |
| Knowledge Planet | **枫琳agent社群** (¥99/year): https://t.zsxq.com/6T5Eq (paid learning community, not a commercial licensing channel) |
| Knowledge Base (public) | https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb |
| WeChat Official Account | **鸿枫技术栈** (scan QR code below for release notes & technical deep dives) |
| X (Twitter) | https://x.com/hongmaple0820 |
| Bilibili | https://space.bilibili.com/435181713 |
| WeChat | `mapleCx330` (author direct contact & commercial licensing) |
| QQ | `2496155694` (author direct contact & commercial licensing) |
| QQ Group | `628043364` (technical discussion & feedback; **for commercial licensing use email, website, or author WeChat/QQ**) |
| Email | [2496155694@qq.com](mailto:2496155694@qq.com) |
| Author Website (more products) | https://scale-os.hongmaple.top/ |
| Project Docs Site (GitHub Pages) | https://hongmaple0820.github.io/magpie-plugin-pack/ |
| Project Docs Site (Cloudflare) | https://magpie-plugin-pack.hongmaple.top/ |
| GitHub Upstream | https://github.com/hongmaple0820/magpie-plugin-pack |

<p align="center">
  <img src="../docs/assets/wechat-mp.png" alt="WeChat Official Account: 鸿枫技术栈" width="200" />
  <br/>
  <sub>WeChat Official Account: <strong>鸿枫技术栈</strong></sub>
</p>

---

## Changelog & Roadmap

- **Changelog**: [`CHANGELOG.md`](../CHANGELOG.md) (Keep a Changelog, bilingual, latest version aligned with `package.json`) · site [`#changelog`](https://hongmaple0820.github.io/magpie-plugin-pack/#changelog)
- **Roadmap**: [`ROADMAP.md`](../ROADMAP.md) (Now / Next / Later — a direction, not a contract; shipped work is written back to the changelog) · site [`#roadmap`](https://hongmaple0820.github.io/magpie-plugin-pack/#roadmap)

## Tutorial & FAQ

- **Tutorial**: [`TUTORIAL.md`](../TUTORIAL.md) (prerequisites → install → sign-in verification → HUD → update / uninstall → developer checks, bilingual) · site [`#tutorial`](https://hongmaple0820.github.io/magpie-plugin-pack/#tutorial)
- **FAQ**: [`FAQ.md`](../FAQ.md) (licensing, environment, channels, HUD, updates, uninstall, non-TTY and contacts, bilingual) · site [`#faq`](https://hongmaple0820.github.io/magpie-plugin-pack/#faq)

---

## ⭐ Star History

[![Star History Chart](https://api.star-history.com/svg?repos=hongmaple0820/magpie-plugin-pack&type=Date)](https://star-history.com/#hongmaple0820/magpie-plugin-pack&Date)

---

<p align="center">
  <sub>Magpie Plugin Pack · built by 鸿枫 (hongmaple) · <a href="https://github.com/hongmaple0820/magpie-plugin-pack">GitHub</a> · <a href="https://hongmaple0820.github.io/magpie-plugin-pack/">Docs</a> · <a href="../CHANGELOG.md">Changelog</a> · <a href="../ROADMAP.md">Roadmap</a> · <a href="../TUTORIAL.md">Tutorial</a> · <a href="../FAQ.md">FAQ</a> · <a href="https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb">Knowledge Base</a> · <a href="https://t.zsxq.com/6T5Eq">Knowledge Planet</a></sub>
</p>
