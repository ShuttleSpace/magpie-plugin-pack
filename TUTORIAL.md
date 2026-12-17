# 使用教程 / Tutorial

> 从零开始安装、登录、验证、更新与卸载鹊巢 / 鹊楼。面向使用者，不需要修改源码。
> From zero to a working setup: install, sign in, verify, update and uninstall Magpie Nest / HUD. No source edits required.
>
> 作者：鸿枫 / hongmaple · 官网 <https://scale-os.hongmaple.top/> · 项目官网 <https://hongmaple0820.github.io/magpie-plugin-pack/>

---

## 中文

### 0. 前置条件

- **Node.js >= 22**（仅交互式 CLI 与开发校验需要；插件本身不依赖 Node 运行时）。
- **Magpie 桌面应用**及其 `magpie` 命令行工具（安装后一般在 PATH 中；也可通过 `--magpie <path>` 明确指定）。
- 从源码安装时需要 Git；从 GitHub Releases 下载离线整包时不需要。

确认环境：

```bash
node --version     # v22.x 或更高
magpie plugin      # 能列出插件说明即表示 CLI 可用
```

### 1. 获取项目

```bash
git clone https://github.com/hongmaple0820/magpie-plugin-pack.git
cd magpie-plugin-pack
```

`plugins/magpie-nest`（27 家网页版 / IDE AI 渠道）与 `plugins/magpie-hud`（桌面 HUD + 10 个 MCP 工具）是两个**互相独立**的插件，可以只装其中一个。

### 2. 安装

在仓库根目录运行交互向导（直接回车接受默认项）：

```powershell
# Windows
.\install.ps1
```

```bash
# macOS / Linux / Git Bash
./install.sh
```

向导会依次让你确认：要安装的插件、Magpie CLI 路径、是否同步 Agent 托管钩子（仅鹊楼），然后展示**执行计划**，确认后才真正安装，最后给出结果总结与下一步命令。

只想装一个插件，或需要非交互（stdout 为纯 JSON）：

```bash
node scripts/magpie-pack.mjs install --plugin nest --yes
node scripts/magpie-pack.mjs install --plugin hud --yes
```

等价的静默脚本写法：`./install.sh install --plugin nest --yes` / `.\install.ps1 -Action install -Plugin nest -Yes`。

### 3. 登录并验证第一个渠道

在 Magpie 里打开「插件 → 已安装」，进入对应渠道登录；或用 CLI：

```bash
magpie plugin login nest-inkstone      # 按提示完成登录
magpie provider test nest-inkstone     # 用小请求验证连通性
magpie quota                           # 查看额度 / 余额
magpie plugin                          # 查看插件、账号与模型列表
```

渠道 id 见 [README.md 的渠道表](./README.md#包含的插件) 或官网 `#channels`。每个渠道独立登录、**互不影响**，不登录的渠道不会干扰其他渠道。

![Magpie 渠道列表：27 家网页 / IDE 渠道按命名空间分组](./docs/assets/magpie-channels.jpg)

### 4. 使用鹊楼桌面 HUD

1. 安装 `magpie-hud` 后，桌面会出现常驻悬浮 HUD；点击可展开面板。
2. 在 Magpie → 插件 → 已安装 → 鹊楼 → 设置中心，可切换悬浮模式、桌宠皮肤、货币与隐私显示；版本、自动更新与安全卸载见第 5、6 节。
3. HUD 展示本机 Agent / 会话、额度、用量与风控冷却状态；同一套数据也通过 10 个 MCP 工具（`list_sessions`、`send_message`、`start_session`、`get_message`、`list_quotas`、`get_usage_summary`、`update_hud_settings`、`get_reset_radar`、`get_ai_briefing`、`get_free_token_deals`）暴露给 AI Agent。
4. 如果 HUD 没出现，先运行 `magpie plugin` 确认插件已启用，再执行下面的体检命令。

桌面悬浮条与展开后的会话面板：

![鹊楼桌面悬浮条：AGY / Codex 会话状态与 24h 用量](./docs/assets/hud-bar.png)

![鹊楼面板：最近会话、风控提示与 TOKEN 计量](./docs/assets/hud-panel-sessions.png)

### 5. 状态、体检与更新

```bash
node scripts/magpie-pack.mjs status     # 版本 / 注册状态 / HUD / 钩子
node scripts/magpie-pack.mjs doctor     # 13 维深度体检（配置 / 引擎 / 钩子 / 渠道 / 缓存 / 二进制 / 宿主 / 待办 / 网络 / 便签 / 对话记忆 / 语音 / 快捷键）
node scripts/magpie-pack.mjs heal       # 一键自愈
node scripts/magpie-pack.mjs update     # 先预览 当前 → 最新，确认后更新
node scripts/magpie-pack.mjs update --check-only   # 仅检查，纯 JSON
```

`update` 会先停止桌面 HUD 释放文件锁；本地 Git 仓库**只有在工作区干净时**才执行 `git pull --ff-only`，有未提交改动会跳过以免覆盖代码。

### 6. 安全卸载

```bash
node scripts/magpie-pack.mjs uninstall --dry-run   # 只预览，不删除
node scripts/magpie-pack.mjs uninstall             # 交互预览后确认
```

卸载默认**保留** `~/.magpie-agents` 下的个人设置与历史统计，下次重装自动恢复。只有显式要求清除时才删除，且必须输入 `PURGE` 二次确认（非 TTY 还必须加 `--yes`）：

```bash
node scripts/magpie-pack.mjs uninstall --yes --purge-data
```

### 7. 开发者本地验证

```bash
npm test                                       # 仓库级门禁 + 两个插件测试
cd plugins/magpie-hud && npm run check           # 诚实性与打包检查（tarball < 1 MB）
npm run smoke:nest                             # 27 渠道离线冒烟
npm run release:dry                            # 只读发版预演
```

提交信息使用 Conventional Commits；不要把 Cookie、Token、本地路径或密钥写进提交。

### 8. 下一步

- [常见问题 / FAQ](./FAQ.md) · [更新日志](./CHANGELOG.md) · [更新路线图](./ROADMAP.md) · [参与贡献](./CONTRIBUTING.zh-CN.md)
- 官网：[教程](https://hongmaple0820.github.io/magpie-plugin-pack/#tutorial) · [FAQ](https://hongmaple0820.github.io/magpie-plugin-pack/#faq)

---

## English

### 0. Prerequisites

- **Node.js >= 22** (only for the interactive CLI and development checks; the plugins themselves have no Node runtime requirement).
- The **Magpie desktop app** and its `magpie` CLI (normally on PATH; otherwise pass `--magpie <path>`).
- Git for a source checkout; not needed if you use an offline bundle from GitHub Releases.

```bash
node --version     # v22.x or newer
magpie plugin      # lists plugin help when the CLI is available
```

### 1. Get the project

```bash
git clone https://github.com/hongmaple0820/magpie-plugin-pack.git
cd magpie-plugin-pack
```

`plugins/magpie-nest` (27 web-session / IDE AI channels) and `plugins/magpie-hud` (desktop HUD + 10 MCP tools) are **independent** plugins. Install either one or both.

### 2. Install

Run the wizard from the repository root and press Enter to accept defaults:

```bash
./install.sh              # macOS / Linux / Git Bash
# .\install.ps1            # Windows
```

The wizard asks which plugins to install, confirms the Magpie CLI path, asks whether to sync managed Agent hooks (HUD only), shows a **plan summary**, then executes and prints a result recap with next steps.

For a single plugin or machine-readable output:

```bash
node scripts/magpie-pack.mjs install --plugin nest --yes
node scripts/magpie-pack.mjs install --plugin hud --yes
```

### 3. Sign in and verify a channel

Open Magpie → Plugins → Installed, then sign in to a channel; or use the CLI:

```bash
magpie plugin login nest-inkstone
magpie provider test nest-inkstone
magpie quota
magpie plugin
```

Channel IDs are listed in the [README channel table](./README.md#包含的插件) and on the site at `#channels`. Each channel signs in independently; unconfigured channels never affect the others.

![Magpie channel list: 27 web / IDE channels grouped by namespace](./docs/assets/magpie-channels.jpg)

### 4. Use the desktop HUD

1. After installing `magpie-hud`, a persistent floating HUD appears on the desktop; click it to expand the panel.
2. Open Magpie → Plugins → Installed → HUD → Settings to switch floating mode, pet skins, currency and privacy display. Version, auto-update and safe uninstall are covered in sections 5 and 6.
3. The HUD shows local agents and sessions, quotas, usage and cooldown state. The same data is exposed through 10 MCP tools: `list_sessions`, `send_message`, `start_session`, `get_message`, `list_quotas`, `get_usage_summary`, `update_hud_settings`, `get_reset_radar`, `get_ai_briefing`, `get_free_token_deals`.
4. If the HUD does not appear, run `magpie plugin` to confirm it is enabled, then run the health checks below.

Desktop floating bar and the expanded session panel:

![Magpie HUD floating bar: AGY / Codex session state and 24h usage](./docs/assets/hud-bar.png)

![Magpie HUD panel: recent sessions, risk alert and TOKEN metering](./docs/assets/hud-panel-sessions.png)

### 5. Status, doctor and update

```bash
node scripts/magpie-pack.mjs status
node scripts/magpie-pack.mjs doctor     # 13 checks: settings / engine / hooks / channels / cache / binaries / host / todos / network / notes / pet-chat / voice / hotkeys
node scripts/magpie-pack.mjs heal
node scripts/magpie-pack.mjs update
node scripts/magpie-pack.mjs update --check-only   # check only, pure JSON
```

`update` first stops the desktop HUD to release file locks. In a local Git checkout it runs `git pull --ff-only` **only when the worktree is clean**; uncommitted changes are skipped so your code is never overwritten.

### 6. Safe uninstall

```bash
node scripts/magpie-pack.mjs uninstall --dry-run
node scripts/magpie-pack.mjs uninstall
```

Uninstall **keeps** personal settings and history under `~/.magpie-agents` by default, so reinstalling restores them. Purging that data requires an explicit `PURGE` confirmation (and `--yes` in non-interactive mode):

```bash
node scripts/magpie-pack.mjs uninstall --yes --purge-data
```

### 7. Developer verification

```bash
npm test                                       # root gates + both plugin test suites
cd plugins/magpie-hud && npm run check           # honesty and packaging checks (tarball < 1 MB)
npm run smoke:nest                             # offline smoke test for 27 channels
npm run release:dry                            # read-only release dry run
```

Use Conventional Commits and never include cookies, tokens, local paths or secrets in a commit.

### 8. Next steps

- [FAQ](./FAQ.md) · [Changelog](./CHANGELOG.md) · [Roadmap](./ROADMAP.md) · [Contributing](./CONTRIBUTING.md)
- Website: [Tutorial](https://hongmaple0820.github.io/magpie-plugin-pack/#tutorial) · [FAQ](https://hongmaple0820.github.io/magpie-plugin-pack/#faq)
