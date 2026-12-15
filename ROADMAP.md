# 更新路线图 / Roadmap

> 最后更新：2026-12-15 · 当前版本：v0.3.5
> 路线图表达方向而非合同；已完成项记录在 [CHANGELOG.md](./CHANGELOG.md)，官网同步展示在 [hongmaple0820.github.io/magpie-plugin-pack/#roadmap](https://hongmaple0820.github.io/magpie-plugin-pack/#roadmap)。

## 正在进行 / Now

### 交互式安装 / 更新 / 卸载 2.0 / Interactive install / update / uninstall 2.0
统一 `install.ps1` / `install.sh` 与 `magpie-pack` CLI 的交互体验：品牌横幅（版本、一句话价值、作者、作者官网、项目官网、协议）、编号步骤与默认项、执行前计划摘要、执行后结果总结；`update` 先展示「当前版本 → 最新版本」再确认；`uninstall` 默认保留个人数据、清除数据二次确认；非 TTY / `--yes` 输出可直接 `JSON.parse` 的纯 JSON。

### 官网路线图与更新日志 / Roadmap & Changelog on the site
在官网提供与仓库同步的路线图和版本更新说明：`#roadmap` / `#changelog` 进入导航，中英双语、深浅主题一致，数据由 `docs/releases.js` 单一维护，版本号通过 `[data-version]` 绑定 `package.json`。

### 使用教程与常见问题 / Tutorial & FAQ
补齐仓库根双语 `TUTORIAL.md` / `FAQ.md`，官网 `#tutorial` / `#faq` 进入导航与页脚，内容由 `docs/guides.js` 单一数据源驱动；README 家族与 CLI `--help` / 结果页脚同步给出入口。

### 鹊楼桌面 HUD v8 / Magpie HUD v8
落地六维交互矩阵（单击 / 双击 / 长按 / 右键 / 滚轮 / 全局快捷键）、桌宠物理引擎与 8 态导演、便签与专注模式，以及配套设置页（详见 `docs/magpie-hud-v8-master-plan.md`）。

## 下一步 / Next（v0.4）

- **离线整包完整性校验**：在 `SHA256SUMS.txt` 之外补充产物清单与签名校验提示，离线安装前即可发现不完整或被篡改的压缩包。
- **渠道协议回归常态化**：27 家网页渠道的离线 smoke 继续进 CI，并按上游改版节奏补充协议漂移回归用例。
- **官网全站检索**：纯前端检索渠道目录、更新日志与常见问题，按版本与关键词定位。
- **HUD 平台差异补齐**：持续收敛 macOS / Linux 与 Windows 在托盘、点击穿透、窗口前置上的差异。

## 之后 / Later（v0.5+）

- **更多 Agent 宿主与渠道适配**：跟随主流 AI 编程宿主扩展协议与网页渠道改版持续补齐。
- **HUD 设置跨设备迁移**：配置导出 / 导入的一键迁移与版本兼容提示。
- **社区插件模板**：为新渠道适配器与 HUD 面板提供脚手架与校验清单。
- **双插件发布看板**：在官网集中呈现两个包的历史版本、离线包与校验值。

---

## English

### Now
- **Interactive install / update / uninstall 2.0**: one coherent flow across `install.ps1`, `install.sh` and the `magpie-pack` CLI with a branded banner (version, one-line value, author, author site, project site, license), numbered steps with defaults, a plan summary before execution and a result recap afterwards; `update` previews current → latest before confirming; `uninstall` keeps personal data by default and requires a second confirmation to purge; non-TTY / `--yes` runs emit pure parseable JSON.
- **Roadmap & Changelog on the site**: bilingual, theme-aware `#roadmap` and `#changelog` sections linked from the navigation, driven by a single `docs/releases.js` data file with `[data-version]` bound to `package.json`.
- **Magpie HUD v8**: six-dimensional interaction matrix (click / double-click / hold / right-click / wheel / global hotkeys), pet physics engine and 8-state director, notes and focus mode, plus the matching settings page.

### Next (v0.4)
- Offline bundle manifest and signature verification on top of `SHA256SUMS.txt`.
- Keep the 27-channel offline smoke suite in CI and add protocol-drift regressions as upstream vendors change.
- Pure front-end search across the channel catalog, changelog and FAQ.
- Close the remaining macOS / Linux vs Windows gaps in tray, click-through and window focus behaviour.

### Later (v0.5+)
- More AI coding host integrations and web-channel adapters.
- One-click HUD settings export / import across machines.
- Community plugin templates and a verification checklist for new channel adapters and HUD panels.
- A unified release dashboard for both packages on the site.
