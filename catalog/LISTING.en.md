# Magpie Plugin Pack

> Install 27 AI channels in one shot; paint every local agent's state right on your desktop.

**Author:** 鸿枫 / hongmaple · [Website](https://scale-os.hongmaple.top/) · Email 2496155694@qq.com · WeChat mapleCx330 · WeChat Official Account: 鸿枫技术栈 (Hongfeng Tech Stack)

[简体中文](LISTING.md) · [Docs](https://hongmaple0820.github.io/magpie-plugin-pack/#docs) · [Tutorials](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/TUTORIAL.md) · [FAQ](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/FAQ.md) · [Changelog](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/CHANGELOG.md) · [GitHub](https://github.com/hongmaple0820/magpie-plugin-pack) · [Issues](https://github.com/hongmaple0820/magpie-plugin-pack/issues)

[![License](https://img.shields.io/badge/License-Community_v2.0-10b981.svg)](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D_22-339933.svg)](https://nodejs.org/)
[![i18n](https://img.shields.io/badge/i18n-zh_%7C_en-0ea5e9.svg)](https://hongmaple0820.github.io/magpie-plugin-pack/#docs)
[![Plugins](https://img.shields.io/badge/Plugins-2-6366f1.svg)](https://hongmaple0820.github.io/magpie-plugin-pack/#docs)
[![AI Channels](https://img.shields.io/badge/AI_Channels-27-0ea5e9.svg)](https://hongmaple0820.github.io/magpie-plugin-pack/#docs)
[![MCP Tools](https://img.shields.io/badge/MCP_Tools-10-8b5cf6.svg)](https://hongmaple0820.github.io/magpie-plugin-pack/#docs)
[![GitHub Star](https://img.shields.io/badge/GitHub_Star-magpie--plugin--pack-f59e0b.svg)](https://github.com/hongmaple0820/magpie-plugin-pack)

## What is this

Magpie Plugin Pack ships two independent, separately installable plugins. **Nest (magpie-nest)** folds 27 web and IDE AI channels into one OpenCode v1 plugin package: install once, and each channel signs in and fails over on its own, with a bundled Coding-Agent tool bridge and RiskGuard v2 anti-ban guardrails. **HUD (magpie-hud)** is the desktop dashboard for local AI coding agents: a human-facing panel with quotas, usage, sessions, messages, an intel radar, a desktop pet and a 3D thermal receipt, plus 10 MCP tools for agents. Both ship full zh/en docs and bring scattered model quotas, sessions, messages and spend back into view.

**Who it is for:** Developers juggling multiple AI coding channels who want clear visibility into local agents and spend, and teams that want agents to message and coordinate with each other.

## Why pick it

- Two complementary plugins in one pack: Nest gathers 27 web and IDE AI channels; HUD paints local agents' quotas, usage, sessions and messages on your desktop
- Nest channels sign in independently with separate concurrency and failure isolation under the `nest-*` namespace, with zero conflicts with existing plugins
- Nest ships a Coding-Agent tool bridge (multi-turn memory + `tools`/`tool_calls`) and RiskGuard v2 guardrails (serial queue, human-like jitter, risk detection, exponential-backoff circuit breaking), sharing cooldown state live with HUD
- HUD covers 105+ agents, 27 session scanner types and 10 MCP tools, with a panel, desktop pet and 3D thermal compute receipt
- Honest data: `unpriced` requests are listed separately and never fabricated; `null` stays `null`
- Full zh/en docs and platform manifests generated from one source and guarded by `npm test` against drift

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/magpie-hud-showcase.jpg" alt="Magpie HUD: floating bar, desktop pet and overview panel" width="100%"/><br/><sub>Magpie HUD: floating bar, desktop pet and overview panel</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/hud-panel-sessions.png" alt="HUD cockpit: sessions view" width="100%"/><br/><sub>HUD cockpit: sessions view</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/magpie-channels.jpg" alt="Magpie Nest: 27 AI channel list" width="100%"/><br/><sub>Magpie Nest: 27 AI channel list</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/receipt-thermal.jpg" alt="3D thermal compute receipt" width="100%"/><br/><sub>3D thermal compute receipt</sub></td>
  </tr>
</table>

## Key facts

| Item | Details |
| --- | --- |
| Package / version | `magpie-plugin-pack` · v0.5.0 |
| Plugins | `magpie-nest` (v0.5.0) · `magpie-hud` (v0.5.0) |
| License | [Magpie Plugin Pack Community License v2.0](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/LICENSE) — Released artifacts (npm packages, releases, docs) are free to use, including commercial use, with no application needed. Commercial use of the source code (forking, modifying, redistributing, white-label hosting) requires a paid written license. Attribution and upstream links are required in both cases. |
| Requirements | Node.js >= 22 (interactive CLI and dev checks only; the plugins have no Node runtime requirement)<br/>The Magpie desktop app and its `magpie` CLI<br/>OpenCode v1 plugin package format; runs on Windows, macOS and Linux (see the HUD platform table for desktop differences) |
| Doc languages | 简体中文 · English |
| Source repository | [github.com/hongmaple0820/magpie-plugin-pack](https://github.com/hongmaple0820/magpie-plugin-pack) |
| Documentation site | [hongmaple0820.github.io/magpie-plugin-pack/](https://hongmaple0820.github.io/magpie-plugin-pack/) |
| Tutorial | [TUTORIAL.md](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/TUTORIAL.md) |
| Changelog | [CHANGELOG.md](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/CHANGELOG.md) · [ROADMAP.md](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/ROADMAP.md) |
| Issues | [github.com/hongmaple0820/magpie-plugin-pack/issues](https://github.com/hongmaple0820/magpie-plugin-pack/issues) |

## Plugins

### Magpie Nest · 27 AI Channels · `magpie-nest` v0.5.0

> One install, 27 web and IDE AI channels — each with its own login and isolation.

Nest folds 27 web and IDE AI channels into one OpenCode v1 plugin package: install once, and each channel runs as an independent plugin with its own login, concurrency limit and failure isolation. It bundles a Coding-Agent tool bridge (seven web channels support multi-turn memory and OpenAI `tools`/`tool_calls`; Gemini Code Assist uses native `functionDeclarations` with `thoughtSignature`), RiskGuard v2 guardrails (per-account serial queue, human-like jitter, risk and 402 detection, exponential-backoff circuit breaking that returns `429 + Retry-After` so the host can switch accounts), and shares redacted cooldown state live with HUD.

**Core capabilities**

- 27 web and IDE AI channels in one install under the `nest-*` namespace: each signs in on its own
- Coding-Agent tool bridge: multi-turn memory plus streaming and non-streaming `tools`/`tool_calls`
- RiskGuard v2: serial queue, human-like jitter, risk detection, exponential-backoff circuit breaking, live-linked with HUD
- One-click browser login on 10 web channels, plus OAuth, device-code, QR and SMS sign-in
- Zero third-party runtime dependencies; bundled sha3 wasm handles DeepSeek PoW
- Bilingual docs with per-channel sign-in guidance for all 27 channels

**Scale and facts:** 27 channel plugins · 0 third-party runtime deps · 1 install

**Install commands:**

```bash
# Install through the magpie CLI
magpie plugin add magpie-nest
# Or clone the repo and install either plugin
node scripts/magpie-pack.mjs install --plugin nest --yes
```

**Docs:** [README](../plugins/magpie-nest/README.md) · [npm](https://www.npmjs.com/package/magpie-nest)

#### All 27 channels

| Channel ID | Channel | Sign-in | Notes |
| --- | --- | --- | --- |
| `nest-inkstone` | Inkstone (Shusheng) | One-click import from the desktop Inkstone client on Windows, or web SSO | Orbit Agent and TokenPlan APIs, ink-dot quota |
| `nest-lobsterai` | LobsterAI (Youdao) | Local callback OAuth (recommended), or paste redirect URL / token | Dynamic catalog of 18 models, daily check-in |
| `nest-zai-web` | Z.ai Web | One-click browser login (recommended), or paste web token | OpenAI-compatible endpoint passthrough |
| `nest-opencode-free` | OpenCode Free | One-click enable (no input) | 9 anonymous free models |
| `nest-glm` | GLM Web (Zhipu Qingyan) | One-click browser login (recommended), or paste `chatglm_refresh_token` | Auto-renewal, tool bridge |
| `nest-qwen-ai` | Qwen AI Web | One-click browser login (recommended), or paste web token | Create session then send, plus tool bridge |
| `nest-perplexity` | Perplexity Web | One-click browser login (recommended), or paste session Cookie | SSE diff patch stream |
| `nest-kimi-web` | Kimi Web | One-click browser login (recommended), or paste access token | gRPC-Web framing + tool bridge |
| `nest-qwen-web` | Qwen Web (Tongyi Qianwen) | One-click browser login (recommended), or paste Cookie / `tongyi_sso_ticket` | Full multi-turn memory, thinking chunks, tool bridge |
| `nest-doubao` | Doubao Web (ByteDance) | One-click browser login (recommended), or paste Cookie | Real-browser `pageStream` channel + tool bridge |
| `nest-loomy` | Loomy (iFlytek) | SMS code login (recommended), or paste session token | Dynamic catalog, credit quota, daily check-in |
| `nest-gemini-code-assist` | Gemini Code Assist | Google local callback OAuth (recommended), or paste credential JSON | Native function calling with `thoughtSignature`, 5h/7d quota |
| `nest-raccoon` | Raccoon Work (SenseTime) | WeChat QR polling (recommended), browser login or paste token | Dynamic catalog, credit balance, auto-renewal |
| `nest-agnes` | Agnes AI | Paste API Key | Text models |
| `nest-deepseek-web` | DeepSeek Web | One-click browser login (recommended), or paste token / credential JSON | Bundled sha3 wasm PoW, delayed session cleanup, tool bridge |
| `nest-chatgpt-web` | ChatGPT Web (experimental) | One-click browser login (recommended), or paste access token / credential JSON | Sentinel handshake + local PoW / turnstile + `/f/conversation` |
| `nest-qoder` | Qoder International (Alibaba) | Device-code OAuth, or paste PAT | 17 models, COSY encrypted envelope |
| `nest-qoder-cn` | Qoder CN (Alibaba) | Device-code OAuth, or paste PAT | 11 models with CN-specific model keys |
| `nest-trae-global` | TRAE Global (ByteDance) | Local callback OAuth (recommended), or paste IDE token | SOLO protocol, auto-renewal |
| `nest-trae-cn` | TRAE CN (ByteDance) | Local callback OAuth (recommended), or paste IDE token | SOLO protocol, auto-renewal |
| `nest-workbuddy-ai` | WorkBuddy AI (Tencent) | One-click OAuth, or paste access token | 21 models |
| `nest-workbuddy` | WorkBuddy CN (Tencent) | One-click OAuth, or paste access token | 17 models |
| `nest-codebuddy` | CodeBuddy CN (Tencent) | One-click OAuth, or paste access token | Tencent coding assistant channel |
| `nest-autoclaw` | AutoClaw (Zhipu) | One-click OAuth (with slider guide), or paste token | Official client fingerprint headers |
| `nest-autoclaw-cn` | AutoClaw CN (Zhipu) | SMS code login, or paste token | Hosted acceleration channel |
| `nest-cline` | Cline | Browser device-code OAuth (recommended), or paste `workos:` token | Remote model catalog, auto-renewal |
| `nest-minimax` | MiniMax Code (CN) | Device-code OAuth | Anthropic Messages bridge |

**Known limitations:**

- All 27 channels are reverse-engineered web protocols, not official APIs; upstream changes may break them at any time and accounts face rate-limit or ban risk — do not use primary accounts.
- `nest-chatgpt-web` is experimental: without a browser TLS fingerprint in the host, upstream checks may prevent it from working.
- `nest-agnes` is text-only (image/video not implemented); image input is not implemented on any channel.
- Daily check-in for `nest-loomy` has not been ported yet.

<table>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/magpie-channels.jpg" alt="Magpie Nest: 27 channels listed in Magpie's plugin page" width="100%"/><br/><sub>Magpie Nest: 27 channels listed in Magpie's plugin page</sub></td>
    <td></td>
  </tr>
</table>

### Magpie HUD · Desktop Dashboard · `magpie-hud` v0.5.0

> A dashboard for your local agents: quotas, usage, sessions and messages in one place, plus 10 MCP tools that let agents talk to each other.

HUD is the desktop dashboard for local AI coding agents — one plugin, two halves: a human-facing panel and 10 MCP tools for agents. The panel shows quotas (concentric rings, per-window progress, 24h sparkline), usage (24h/7d/30d bars with cost), sessions and message alerts, a multi-source reset radar and an AI daily briefing. It reads magpie's request ledger first and only falls back to transcript scans; requests without a known price are listed as `unpriced`, never fabricated. The desktop layer is a Rust + system WebView floating window with four forms (bar, notch, orb, dock), edge snapping, a desktop pet and a 3D thermal compute receipt.

**Core capabilities**

- 105+ agent detection (aligned with the magpie host and dynamic WSL sync) and 27 local session scanner types
- 10 MCP tools: session messaging, quotas, usage, HUD settings, reset radar, AI briefing and free-token deals
- Quota panel: concentric rings, per-window progress and reset countdown, 24h sparkline, burn rate
- Usage and spend: 24h / 7d / 30d / 90d, transparent dual-metric comparison, `unpriced` listed separately
- Desktop HUD: bar / notch / orb / dock forms, edge snapping, multi-monitor and fullscreen retreat, desktop pet and 3D thermal receipt
- Message pipeline: queued messages, cross-client approval and question answering, terminal-state toast alerts

**Scale and facts:** 10 MCP tools · 105+ agent detection · 27 session scanner types

**Install commands:**

```bash
# Install through the magpie CLI
magpie plugin add magpie-hud
# Or clone the repo and install either plugin
node scripts/magpie-pack.mjs install --plugin hud --yes
```

**Docs:** [README](../plugins/magpie-hud/README.md) · [npm](https://www.npmjs.com/package/magpie-hud)

#### All 10 MCP tools

| Tool | What it does |
| --- | --- |
| `list_sessions` | List local agent sessions this plugin sees, with id, client, folder, state and reachability |
| `send_message` | Send text to another agent session (Claude Code / Codex queues and headless CLI delivery) |
| `start_session` | Start a new session for Claude Code, Codex, OpenCode, MiMo Code, Gemini CLI or Qwen Code |
| `get_message` | Check a sent message's state and the recipient's final answer |
| `list_quotas` | Read quotas, percentages and reset times for local agents and all configured magpie providers |
| `get_usage_summary` | Summarize usage, spend, cache hit rate and model breakdown for 24h, 7d, 30d or 90d |
| `update_hud_settings` | Read or update HUD mode, position, theme, opacity, currency, privacy mode and more |
| `get_reset_radar` | Read the multi-source cross-checked reset radar |
| `get_ai_briefing` | Get the AI daily briefing and hot topics, filterable by product |
| `get_free_token_deals` | Scan free compute and free-token deals |

#### Platform support

| Platform | Desktop HUD | Notes |
| --- | --- | --- |
| Windows 10/11 x64 | Full | Tray, click-through, instant edge snap, single-instance raise |
| macOS 12+ (Apple Silicon / Intel) | Supported | Borderless transparent window, four forms, pet, tray, click-through; edge snap falls back to 220ms polling |
| Linux x64 | Supported | Requires `libwebkit2gtk-4.1` and GTK3; no click-through and no tray |

**Known limitations:**

- Desktop capabilities differ by platform: Linux has no click-through and no tray; macOS edge snap falls back to 220ms polling.
- One small runtime dependency `fzstd` (zstd transcript decompression) is used; if the engine fails to load, only the panel degrades and all 10 MCP tools still work.
- All data is read locally; transcript-derived requests without a price have cost `null`, and requests without a known price are listed as `unpriced` and excluded from totals.
- When installed from a local repo checkout with a dirty worktree, `update` skips `git pull --ff-only` so your changes are never overwritten.

<table>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/hud-panel-sessions.png" alt="HUD cockpit: sessions view" width="100%"/><br/><sub>HUD cockpit: sessions view</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/view-quotas.jpg" alt="Quota view: concentric rings and per-window progress" width="100%"/><br/><sub>Quota view: concentric rings and per-window progress</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/view-usage.png" alt="Usage and performance view: transparent dual metrics" width="100%"/><br/><sub>Usage and performance view: transparent dual metrics</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/view-intel-radar.png" alt="Intel radar: multi-source cross-check" width="100%"/><br/><sub>Intel radar: multi-source cross-check</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/receipt-thermal.jpg" alt="3D thermal compute receipt" width="100%"/><br/><sub>3D thermal compute receipt</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/settings-pet-skins.jpg" alt="Settings: desktop pet skins and moods" width="100%"/><br/><sub>Settings: desktop pet skins and moods</sub></td>
  </tr>
</table>

## Quick start in 5 minutes

### Check the prerequisites

You need **Node.js >= 22** (for the interactive CLI and dev checks), the **Magpie desktop app** and its `magpie` CLI. Confirm both are available:

```bash
node --version    # should be v22.x or newer
magpie plugin     # listing plugin help means the CLI works
```

### Install the plugins (either one alone works)

The two plugins are independent. Install directly with `magpie`, or clone the repo and use the unified CLI:

```bash
# Option 1: install through the magpie CLI (recommended)
magpie plugin add magpie-nest
magpie plugin add magpie-hud

# Option 2: clone the repo and install what you need
git clone https://github.com/hongmaple0820/magpie-plugin-pack.git
cd magpie-plugin-pack
node scripts/magpie-pack.mjs install --plugin nest --yes
node scripts/magpie-pack.mjs install --plugin hud --yes
```

### Sign in to your first channel and verify (Nest)

Each channel signs in independently; channels you skip never interfere with the ones you use. Example with Inkstone:

```bash
magpie plugin login nest-inkstone   # follow the prompts to sign in
magpie provider test nest-inkstone  # verify connectivity with a small request
magpie quota                        # check quota / balance
magpie plugin                       # inspect plugins, accounts and models
```

### Open the HUD and connect your agents

After installing `magpie-hud` a persistent floating HUD appears on the desktop; click it to expand the panel. Switch HUD form, pet skin, currency and privacy display under Magpie -> Plugins -> Installed -> HUD -> Settings. The same engine exposes 10 MCP tools through magpie's plugin tools server (`/mcp/magpie/tools`; shared-server tool names carry the `magpie-hud_` prefix). If the HUD does not appear, confirm the plugin is enabled and run the health checks:

```bash
magpie plugin
node scripts/magpie-pack.mjs status
node scripts/magpie-pack.mjs doctor
```

### Update and health-check

`update` first previews current -> latest and asks for confirmation; in a local checkout it runs `git pull --ff-only` only when the worktree is clean.

```bash
node scripts/magpie-pack.mjs update --check-only   # check for a new version only
node scripts/magpie-pack.mjs update
node scripts/magpie-pack.mjs doctor   # 13-point environment health check
node scripts/magpie-pack.mjs heal     # one-shot self-heal
```

### Uninstall (personal data is kept by default)

Uninstall keeps your personal settings and history under `~/.magpie-agents` by default, and reinstalling restores them. Only an explicit `--purge-data` removes them, with a second confirmation.

```bash
node scripts/magpie-pack.mjs uninstall --dry-run   # preview only, deletes nothing
node scripts/magpie-pack.mjs uninstall
node scripts/magpie-pack.mjs uninstall --yes --purge-data   # purge everything (careful)
```

Full steps, troubleshooting and developer checks: [full tutorial](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/TUTORIAL.md)

## FAQ

### Is it free? Can I use it commercially?

Released artifacts (npm packages, releases, docs) are free to use, including internal and commercial projects, with no application needed. Commercial use of the source code (forking, modifying, redistributing, white-label hosting) requires a paid written license. Attribution and upstream links are required in both cases; see LICENSE for the full text.

### What are the requirements?

Node.js >= 22 (interactive CLI and checks), the Magpie desktop app and its `magpie` CLI. Plugins use the OpenCode v1 plugin package format. The desktop HUD supports Windows 10/11 x64 (full), macOS 12+, and Linux x64 (requires `libwebkit2gtk-4.1` and GTK3; no tray).

### Does Nest use official APIs? Any ban risk?

No. All 27 channels are reverse-engineered web protocols, not official APIs: upstream changes may break them at any time, and accounts face rate-limit or ban risk, so do not use primary accounts. RiskGuard v2 adds serial queues, human-like jitter, risk detection and exponential-backoff circuit breaking, but it cannot remove the risk.

### Will it conflict with plugins I already have?

No. All 27 Nest channels use the dedicated `nest-*` namespace, fully isolated from existing community plugins with separate credentials and config. If a community plugin with the same id is installed, use `magpie plugin use` to choose which one serves it.

### Where does HUD data come from? Does it fabricate missing data?

Usage reads magpie's request ledger first and only falls back to local transcript scans; quotas come from provider endpoints and magpie state. Requests without a known price are listed separately as `unpriced` and excluded from totals; transcript-derived cost is `null` rather than invented. Data is read and displayed locally only.

### The HUD does not show up. What should I do?

Run `magpie plugin` to confirm the plugin is enabled, then run `node scripts/magpie-pack.mjs status` and `doctor`. If the engine fails to load (usually a broken `fzstd` dependency) only the panel degrades and all 10 MCP tools still work.

### Will uninstalling delete my data?

Your settings and history under `~/.magpie-agents` are kept by default and restored when you reinstall. Only an explicit `--purge-data` removes them, with a second confirmation (`PURGE`, plus `--yes` in non-interactive mode).

### How do I update? How are these docs kept in sync?

Run `node scripts/magpie-pack.mjs update --check-only` to see whether a new version exists, then run `update`. This page and every platform manifest are generated from the single source `catalog/source.json`; `npm run docs:sync` regenerates them and `npm run marketplace:check` (also part of `npm test`) fails on drift.

### Where do I report issues or request a commercial license?

File bugs and feature requests on GitHub Issues. For commercial licensing, partnerships or anything private, email 2496155694@qq.com or add WeChat mapleCx330. The QQ group 628043364 is for technical discussion only.

Still stuck? Read the [FAQ](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/FAQ.md) or open an [Issue](https://github.com/hongmaple0820/magpie-plugin-pack/issues).

## Community

- **License:** [Magpie Plugin Pack Community License v2.0](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/LICENSE) — Released artifacts (npm packages, releases, docs) are free to use, including commercial use, with no application needed. Commercial use of the source code (forking, modifying, redistributing, white-label hosting) requires a paid written license. Attribution and upstream links are required in both cases.
- **Docs and website:** [hongmaple0820.github.io/magpie-plugin-pack/](https://hongmaple0820.github.io/magpie-plugin-pack/) · [Tutorial](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/TUTORIAL.md)
- **Issues:** [github.com/hongmaple0820/magpie-plugin-pack/issues](https://github.com/hongmaple0820/magpie-plugin-pack/issues)
- **Author:** 鸿枫 / hongmaple · [Author website](https://scale-os.hongmaple.top/) · Commercial licensing / contact email: 2496155694@qq.com
- **WeChat Official Account:** 鸿枫技术栈 · **WeChat:** mapleCx330 · **QQ:** 2496155694 · **QQ group (technical discussion only):** 628043364
- **Bilibili:** https://space.bilibili.com/435181713 · **X (Twitter):** https://x.com/hongmaple0820
- **Changelog:** [CHANGELOG.md](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/CHANGELOG.md) · **Roadmap:** [ROADMAP.md](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/ROADMAP.md)

> ⭐ **If Nest or HUD saved you time, a Star ⭐ on the repo is the biggest motivation to keep maintaining them.**

[⭐ Star magpie-plugin-pack on GitHub](https://github.com/hongmaple0820/magpie-plugin-pack)
