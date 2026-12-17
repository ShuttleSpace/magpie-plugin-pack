# 常见问题 / FAQ

> 安装、登录、额度、HUD、更新、卸载与授权的高频问题。没有找到答案？见文末联系方式。
> Frequent questions about install, sign-in, quotas, HUD, update, uninstall and licensing. Still stuck? See the contacts at the end.
>
> 作者：鸿枫 / hongmaple · 官网 <https://scale-os.hongmaple.top/> · 项目官网 <https://hongmaple0820.github.io/magpie-plugin-pack/>
> 官网入口：[使用教程 `#tutorial`](https://hongmaple0820.github.io/magpie-plugin-pack/#tutorial) · [常见问题 `#faq`](https://hongmaple0820.github.io/magpie-plugin-pack/#faq)

---

## 中文

### 安装与环境

**Q1：必须安装两个插件吗？**
不必。`magpie-nest`（27 家网页版 / IDE AI 渠道）和 `magpie-hud`（桌面 HUD + 10 个 MCP 工具）相互独立。用 `--plugin nest` 或 `--plugin hud` 只装其一。

**Q2：为什么要 Node.js >= 22？插件不是零依赖吗？**
「零运行时依赖」指插件包本身不引入第三方运行时库。交互式安装 / 更新 / 卸载 CLI 是仓库内的零依赖 Node 脚本，需要 Node >= 22；已经装好的插件运行不依赖 Node。

**Q3：提示找不到 `magpie` 怎么办？**
确认 Magpie 桌面应用已安装、`magpie plugin` 可执行；若 CLI 不在 PATH，用 `--magpie <完整路径>` 指定，或在交互向导第 2 步输入完整路径。`findMagpieCli` 也会在 Windows 的 Program Files / LOCALAPPDATA 常见位置查找。

**Q4：Windows 与 macOS / Linux 都能装吗？**
插件是跨平台的；桌面 HUD 的原生壳目前主要面向 Windows（WebView2）。macOS / Linux 可使用面板 / WebApp 与 CLI，原生桌面壳支持情况以 GitHub Releases 为准。

### 渠道与登录

**Q5：登录一个渠道会影响其他渠道吗？**
不会。27 个渠道使用隔离的 `nest-*` 命名空间，各自独立登录与凭据，不登录的渠道也不会干扰其他渠道。

**Q6：登录后为什么还是没有模型？**
依次执行 `magpie plugin`（看插件 / 账号 / 模型列表）、`magpie provider test <渠道 id>`（小请求验证）、`magpie quota`（看额度）。部分网页渠道需要浏览器登录态，Cookie 过期需重新登录；本地路径安装的插件在 GUI「插件 → 已安装」重载或重启 Magpie 后生效。

**Q7：为什么渠道请求很慢 / 频繁切号？**
RiskGuard v2 采用单账号严格串行、拟人抖动，并在 429 + `Retry-After` 时切换账号，以降低风控风险。这是有意的保护策略，不是卡死。

### 鹊楼 HUD

**Q8：安装后桌面没有 HUD？**
先运行 `magpie plugin` 确认已启用；再执行 `node scripts/magpie-pack.mjs status` 看桌面 HUD 与钩子状态；`doctor` 做 13 维体检（配置 / 引擎 / 钩子 / 渠道 / 缓存 / 二进制 / 宿主 / 待办 / 网络 / 便签 / 对话记忆 / 语音 / 快捷键），`heal` 可一键自愈。原生壳二进制由 GitHub Releases 分发，若被安全软件拦截需手动放行。未配置网络检查时该项会显示警告，不影响其它维度。

**Q9：HUD 会上传我的会话数据吗？**
HUD 扫描的是本机 Agent / 会话与本地额度数据，个人设置与历史统计保存在 `~/.magpie-agents`。可在鹊楼设置中心调整隐私与货币显示；卸载默认保留这些数据。

**Q10：10 个 MCP 工具分别做什么？**
`list_sessions` / `start_session` / `send_message` / `get_message` 管理会话与消息，`list_quotas` / `get_usage_summary` 查询额度与用量，`update_hud_settings` 更新或预览 HUD 设置，`get_reset_radar` / `get_ai_briefing` / `get_free_token_deals` 查询厂商重置雷达、AI 简报与免费算力情报。

### 更新与卸载

**Q11：更新会覆盖我未提交的改动吗？**
不会。`update` 只有在 Git 工作区干净时才执行 `git pull --ff-only`；检测到未提交改动会跳过并给出警告。它还会先停止桌面 HUD 释放文件锁，并同步过期 Agent 钩子。

**Q12：卸载会删除我的个人数据吗？**
默认不会。`~/.magpie-agents`（设置、额度历史等）会被保留，下次重装自动恢复。要用 `--purge-data` 才会清除，且交互模式下必须输入 `PURGE` 二次确认；非 TTY 还必须显式 `--yes`。

**Q13：`--dry-run` 是什么？**
只预览将移除 / 将保留的清单，不删除任何文件、也不调用外部命令，适合卸载前确认。`install.ps1` 用 `-DryRun`，shell 用 `--dry-run`。

**Q14：自动化脚本怎么调用？**
stdin / stdout 非 TTY，或传 `--yes` / `--json` 时，CLI 不输出横幅、进度和提问，stdout 是可直接 `JSON.parse` 的纯 JSON。参数错误退出码 2，取消 / EOF 退出码 130。`NO_COLOR` 生效，Ctrl+C 会明确提示已取消。

### 授权与支持

**Q15：可以商用吗？**
使用**发布的制品**免费且允许商用；**源码商用**需要书面授权。两种情形都必须保留署名与上游链接。详见 [LICENSE](./LICENSE)。

**Q16：哪里反馈问题？**
GitHub Issues：<https://github.com/hongmaple0820/magpie-plugin-pack/issues>。技术交流 QQ 群 **628043364**（仅限技术交流；商业授权请走邮箱、官网或作者微信 / QQ）。

- 商业授权邮箱：<2496155694@qq.com>
- 作者官网：<https://scale-os.hongmaple.top/>
- 微信公众号：**鸿枫技术栈** · X：<https://x.com/hongmaple0820> · B 站：<https://space.bilibili.com/435181713>
- 微信号：`mapleCx330` · QQ：`2496155694`

---

## English

### Install and environment

**Q1: Do I have to install both plugins?**
No. `magpie-nest` (27 web-session / IDE AI channels) and `magpie-hud` (desktop HUD + 10 MCP tools) are independent. Use `--plugin nest` or `--plugin hud` to install just one.

**Q2: Why Node.js >= 22 if the plugins are "zero dependency"?**
"Zero runtime dependencies" refers to the plugin packages themselves. The interactive install / update / uninstall CLI is a zero-dependency Node script in this repo and needs Node >= 22; installed plugins do not need Node at runtime.

**Q3: `magpie` is not found.**
Make sure the Magpie desktop app is installed and `magpie plugin` works. If the CLI is not on PATH, pass `--magpie <full path>` or type it in step 2 of the wizard. `findMagpieCli` also checks common Windows Program Files / LOCALAPPDATA locations.

**Q4: Windows, macOS and Linux?**
The plugins are cross-platform. The native HUD shell currently targets Windows (WebView2); on macOS / Linux use the panel / web app and the CLI. Check GitHub Releases for native shell availability.

### Channels and sign-in

**Q5: Does signing in to one channel affect the others?**
No. All 27 channels use isolated `nest-*` namespaces with independent credentials. Unconfigured channels never interfere with the others.

**Q6: I signed in but see no models.**
Run `magpie plugin` (plugins / accounts / models), `magpie provider test <channel-id>` (small request) and `magpie quota` (limits). Browser-session channels need a valid login state; expired cookies require a new sign-in. Plugins loaded from a local folder need a reload in Plugins → Installed or a Magpie restart.

**Q7: Why are requests slow or switching accounts?**
RiskGuard v2 deliberately serialises each account, adds human-like jitter and rotates accounts on 429 + `Retry-After` to reduce ban risk. This is protection, not a hang.

### Desktop HUD

**Q8: No HUD appears after installing.**
Run `magpie plugin` to confirm it is enabled, then `node scripts/magpie-pack.mjs status` to inspect HUD / hook state; `doctor` runs 13 checks (settings / engine / hooks / channels / cache / binaries / host / todos / network / notes / pet-chat / voice / hotkeys) and `heal` fixes what it can. The native shell binary ships via GitHub Releases — allow it if security software blocks it. An unconfigured network check warns without failing the other dimensions.

**Q9: Does the HUD upload my sessions?**
No. It scans local agents, sessions and quota state. Personal settings and history live in `~/.magpie-agents`; privacy and currency display are configurable in HUD settings, and uninstall keeps that data by default.

**Q10: What do the 10 MCP tools do?**
`list_sessions` / `start_session` / `send_message` / `get_message` manage sessions and messages; `list_quotas` / `get_usage_summary` report quotas and usage; `update_hud_settings` updates or previews HUD settings; `get_reset_radar` / `get_ai_briefing` / `get_free_token_deals` query vendor reset radar, AI briefings and free token deals.

### Update and uninstall

**Q11: Will an update overwrite my uncommitted work?**
No. `update` runs `git pull --ff-only` only when the Git worktree is clean; dirty worktrees are skipped with a warning. It also stops the desktop HUD to release file locks and syncs outdated Agent hooks.

**Q12: Does uninstall delete my personal data?**
No, not by default. `~/.magpie-agents` (settings, history) is kept and restored on reinstall. `--purge-data` removes it, and interactive mode requires typing `PURGE` to confirm; non-TTY also requires explicit `--yes`.

**Q13: What is `--dry-run`?**
It previews what would be removed and what would be kept, deleting nothing and calling no external commands. Use `-DryRun` in `install.ps1` and `--dry-run` in the shell scripts.

**Q14: How do I call this from automation?**
With non-TTY stdin/stdout, or with `--yes` / `--json`, the CLI prints no banner, progress or prompts, and stdout is pure `JSON.parse`-able JSON. Exit code 2 means argument / refusal; 130 means cancel / EOF. `NO_COLOR` is honoured and Ctrl+C reports cancellation clearly.

### Licensing and support

**Q15: Can I use this commercially?**
Released **artifacts** are free for commercial use; commercial use of the **source code** requires a written licence. Both cases require attribution and the upstream link. See [LICENSE](./LICENSE).

**Q16: Where do I report problems?**
GitHub Issues: <https://github.com/hongmaple0820/magpie-plugin-pack/issues>. Technical discussion QQ group **628043364** (technical topics only; commercial licensing via email, the author website, WeChat or QQ).

- Licensing email: <2496155694@qq.com>
- Author website: <https://scale-os.hongmaple.top/>
- WeChat Official Account: **鸿枫技术栈** · X: <https://x.com/hongmaple0820> · Bilibili: <https://space.bilibili.com/435181713>
- WeChat: `mapleCx330` · QQ: `2496155694`
