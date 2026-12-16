# 更新日志 / Changelog

> 本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的组织方式与语义化版本。
> 官网同步展示：[hongmaple0820.github.io/magpie-plugin-pack/#changelog](https://hongmaple0820.github.io/magpie-plugin-pack/#changelog)
> 规划中的版本见 [ROADMAP.md](./ROADMAP.md)。插件级详细变更见 [`plugins/magpie-hud/CHANGELOG.md`](./plugins/magpie-hud/CHANGELOG.md)。

## [Unreleased]

### 中文
- **官网全站检索**：hero 新增纯前端检索框（按 `/` 或 `Ctrl / ⌘ K` 聚焦），可一次检索 27 家渠道、FAQ、更新日志（含版本号）、路线图、教程步骤与 12 篇站内文档；结果显示类型与摘要，方向键 / 回车或点击直达并高亮对应条目（文档直接打开站内阅读器），零后端、零外链脚本。
- **路线图回写**：`ROADMAP.md` 与 `docs/releases.js` 已将已完成项（交互式 CLI 2.0、官网路线图 / 更新日志、教程与 FAQ）移出 `Now`，`Now` 只保留进行中的 HUD v8；全站检索完成后同步从 `Next` 移除。
- **站点图标与统计降级**：新增 `docs/favicon.svg` 并在页面声明 `rel="icon"` / `apple-touch-icon`，浏览器标签栏与地址栏显示站点 Logo；GitHub 公开 API 限流 / 离线时，统计区改为展示 `docs/stats-snapshot.js` 的带日期快照（可用 `npm run stats:sync` 刷新）并保留 GitHub 静态入口，不再整片显示 `—`。
- **文档预览不再跳 GitHub**：文档卡片的 `↗` 外链与「阅读 ↗」箭头文案已移除，阅读只在站内 Markdown 阅读器完成；`plugins/magpie-hud/README.md` 与 `plugins/magpie-nest/README.md` 纳入 `#docs` 文档中心，插件抽屉的 README 按钮改为站内阅读；文档内的插件 README 相对链接按路径映射到对应文档，不再误落到根 README。
- **官网 3D 热敏算力小票在线体验（规范 §12，v2.4）**：新增 `#receipt` 章节与 `scripts/sync-receipt.mjs`，把主项目 `plugins/magpie-hud/webapp/shared` 的 `receipt-webgl.mjs` / `receipt3d.mjs` 及依赖闭包逐字同步到 `docs/receipt/` 并在官网直接挂载同一套 WebGL 小票（Verlet 纸张物理、热敏纸 / 赛博黑双主题、拖拽甩动、缩放、复制 3D 图片、保存 PNG、打印），配演示账单数据；官网章节编号顺延为 01–13。
- **文档站体验（规范 §12，v2.3）**：官网新增「文档中心」章节与站内 Markdown 阅读器（`docs/docs-data.js` + 零依赖 `docs/markdown.js`），`TUTORIAL.md` / `FAQ.md` / `README*` / `ROADMAP.md` / `CHANGELOG.md` / `CONTRIBUTING*` / `LICENSE` / 开源规范均可站内预览，原 GitHub blob 主入口改为站内阅读并保留「源文件 ↗」；新增「留言板与统计」章节（12.1 基于 `guestbook` 标签 GitHub Issues 的零后端留言、12.2 仅读 GitHub 公开 API 的仓库统计与本机访问计数），离线 / 限流自动降级，无第三方追踪脚本。
- **官网随发版自动同步**：新增 `scripts/sync-docs.mjs` 与 `scripts/sync-releases.mjs`（支持 `--check`），`npm run docs:sync` / `docs:check` 一键同步与校验；GitHub Pages 工作流在部署前自动同步文档与发版数据并运行 `site-check`，且 `package.json` / `CHANGELOG.md` 等变更也会触发部署。
- **教程与 FAQ 修正**：`doctor` 体检按代码实际为 9 项（含网络连通性）；修正 HUD 章节交叉引用；教程步骤补充双语截图配图并支持点击放大。
- **官网**：新增「更新路线图 / Roadmap」与「版本更新说明 / Changelog」章节并进入导航，中英双语、深浅主题一致；数据由 `docs/releases.js` 单一维护，版本占位符 `[data-version]` 绑定 `package.json`。
- **交互式安装 / 更新 / 卸载 2.0**：新增零依赖 `magpie-pack` CLI（`scripts/magpie-pack.mjs`），`install.ps1` / `install.sh` / `uninstall.*` 统一转发；交互流程带品牌横幅（版本、作者、作者官网、项目官网、协议）、编号步骤与默认项、计划摘要与结果总结；`update` 展示当前 → 最新版本并确认；`uninstall` 展示移除清单与保留数据路径，清除数据需二次确认；非 TTY / `--yes` 输出纯 JSON。
- **开源规范**：补齐 §9「更新路线图与版本更新说明」与 §10「交互式安装 / 更新 / 卸载体验」，升级至 v2.1。
- **自动化校验**：新增 `scripts/site-check.mjs` 与 `scripts/magpie-pack.test.mjs`，纳入根级测试流程。
- **教程与 FAQ**：新增根目录双语 `TUTORIAL.md` / `FAQ.md`，官网 `#tutorial` / `#faq` 由 `docs/guides.js` 单一数据源驱动并进入导航与页脚；CLI `--help` 与结果页脚同步给出教程 / FAQ 入口；开源规范补齐 §11，校验脚本覆盖双语条目、DOM 与链接。

### English
- **Site-wide search**: added a pure front-end search box in the hero (focus with `/` or `Ctrl / ⌘ K`) that searches all 27 channels, FAQ, changelog (including version numbers), roadmap, tutorial steps and all 12 in-site docs; results show a type tag and snippet, and Enter / click jumps to and highlights the match (docs open in the in-site reader) with zero backend and zero external scripts.
- **Roadmap writeback**: moved finished items (interactive CLI 2.0, site roadmap / changelog, tutorial & FAQ) out of `Now` in both `ROADMAP.md` and `docs/releases.js`, leaving only the in-progress HUD v8; the search item was moved out of `Next` once shipped.
- **Site icon and stats fallback**: added `docs/favicon.svg` with `rel="icon"` / `apple-touch-icon` so the site logo appears in browser tabs and the address bar. When the public GitHub API is rate-limited or offline, the stats panel now shows a dated snapshot from `docs/stats-snapshot.js` (refresh with `npm run stats:sync`) plus a static GitHub link instead of a panel full of `—`.
- **Docs preview stays on-site**: removed the `↗` external links from doc cards and the arrow from the "Read ↗" labels; reading now happens in the in-site Markdown reader. `plugins/magpie-hud/README.md` and `plugins/magpie-nest/README.md` joined the `#docs` centre and the plugin drawer's README button opens the in-site reader; relative links to plugin READMEs resolve by path instead of falling back to the root README.
- **Live 3D thermal receipt on the website (guidelines §12, v2.4)**: added the `#receipt` section and `scripts/sync-receipt.mjs`, which copies the main project's `receipt-webgl.mjs` / `receipt3d.mjs` and their dependency closure byte-for-byte from `plugins/magpie-hud/webapp/shared` into `docs/receipt/` so the site mounts the exact same WebGL receipt (Verlet paper physics, thermal / cyber themes, drag and flick, zoom, copy 3D image, save PNG, print) with sample billing data; site section numbers shifted to 01–13.
- **Docs site experience (guidelines §12, v2.3)**: added an in-site Docs centre and Markdown reader (`docs/docs-data.js` + zero-dependency `docs/markdown.js`) covering `TUTORIAL.md` / `FAQ.md` / `README*` / `ROADMAP.md` / `CHANGELOG.md` / `CONTRIBUTING*` / `LICENSE` / guidelines; GitHub blob links became secondary "Source ↗" links. Added a Guestbook & Stats section (12.1 zero-backend guestbook backed by `guestbook`-labelled GitHub Issues, 12.2 repository stats from the public GitHub API plus a local visit counter) with graceful offline / rate-limit fallback and no third-party tracking scripts.
- **Automatic site sync on release**: added `scripts/sync-docs.mjs` and `scripts/sync-releases.mjs` (both support `--check`) with `npm run docs:sync` / `docs:check`; the GitHub Pages workflow syncs docs and release data and runs `site-check` before deploying, and now also triggers on `package.json` / `CHANGELOG.md` and other source docs.
- **Tutorial & FAQ accuracy**: `doctor` now documented as 9 checks (including network connectivity), fixed the HUD section cross-reference, and added bilingual screenshots with click-to-zoom to tutorial steps.
- **Website**: added Roadmap and Changelog sections to the navigation, bilingual and theme-aware, driven by a single `docs/releases.js` data file with `[data-version]` placeholders bound to `package.json`.
- **Interactive install / update / uninstall 2.0**: added a zero-dependency `magpie-pack` CLI (`scripts/magpie-pack.mjs`) that `install.ps1` / `install.sh` / `uninstall.*` delegate to; interactive flows render a branded banner (version, author, author site, project site, license), numbered steps with defaults, a plan summary and a result recap; `update` previews current → latest before confirming; `uninstall` lists what is removed and which personal data path is kept, requiring a second confirmation to purge; non-TTY / `--yes` emits pure JSON.
- **Open-source guidelines**: added §9 Roadmap & Changelog and §10 Interactive install / update / uninstall UX, bumped to v2.1.
- **Automated checks**: added `scripts/site-check.mjs` and `scripts/magpie-pack.test.mjs` and wired them into the root test flow.
- **Tutorial & FAQ**: added bilingual `TUTORIAL.md` / `FAQ.md`, site `#tutorial` / `#faq` driven by the single `docs/guides.js` data file and added to navigation and footer; CLI help and result footer now link to both; open-source guidelines §11 and `site-check` cover bilingual entries, DOM and links.

## [0.3.5] — 2026-12-14

### 中文
- **鹊楼 (magpie-hud) 0.3.5**：增量尾读请求账簿、扫描缓存与 `ETag / 304` 快照/静态资源缓存带来热路径数量级提速；五态流体光晕边框与低闪烁渲染；互动桌宠「小鹊」v3.0（星轨灵鹊皮肤、阻尼眼动追踪、Q 弹物理、打盹勿扰与桌面待办）；8 维系统健康体检与一键自愈中心；Rust 原生壳轮询与托盘升级。
- **鹊巢 (magpie-nest) 0.3.5**：27 家网页版 / IDE 渠道与 Tool Bridge、RiskGuard v2 对齐当前主版本，保持零运行时依赖。
- **安装脚本**：`install.ps1` / `install.sh` 接入 `doctor` / `heal` 子命令。

### English
- **Magpie HUD 0.3.5**: incremental ledger tail reads, scanner caching and `ETag / 304` snapshot and static-asset caching deliver order-of-magnitude hot-path speedups; five-state fluid aura border and low-flicker rendering; desktop pet Xiaoque v3.0 (Starlight skin, damped eye tracking, squash physics, nap mode and desktop todos); 8-dimension doctor and one-click self-heal centre; Rust shell polling and tray upgrades.
- **Magpie Nest 0.3.5**: 27 web-session / IDE channels with Tool Bridge and RiskGuard v2 aligned to the current release, still zero runtime dependencies.
- **Install scripts**: `install.ps1` / `install.sh` gained `doctor` and `heal` subcommands.

## [0.3.4] — 2026-12-06

### 中文
- 修复桌面 HUD 引擎下载在反代下 `Failed to fetch`：下载改为异步受理（202）并后台执行，前端轮询进度与真实错误，通过 SSE 广播完成/失败。
- 新增 `test/desktop-download.test.mjs` 回归用例。

### English
- Fixed `Failed to fetch` when downloading the desktop HUD engine behind a reverse proxy: downloads are now accepted asynchronously (202) and run in the background, with progress polling and real error reporting on the front end plus SSE completion events.
- Added the `test/desktop-download.test.mjs` regression test.

## [0.3.3] — 2026-12-05

### 中文
- 新增普通脚本启动守卫 `webapp/boot-guard.js`：前端模块异常或 6 秒未渲染时直接在页面顶部给出原因与升级指引。
- 发布门禁增加包内前端脚本逐文件语法检查。

### English
- Added the classic-script boot guard `webapp/boot-guard.js` that surfaces the failure reason and upgrade hint when front-end modules crash or fail to render within 6 seconds.
- Added per-file syntax checking for bundled front-end scripts to the release gate.

## [0.3.2] — 2026-12-05

### 中文
- 修复 npm 安装形态下整页空白（重复 `const` 声明）与反代下根绝对资源路径 404，页面资源统一改为相对路径。
- 修复端口被占导致插件装载超时：先探测并复用自家服务，再短退避重试。

### English
- Fixed the blank page on npm installs (duplicate `const` declaration) and 404s for root-absolute assets behind a reverse proxy; all page assets now use relative paths.
- Fixed plugin load timeouts when the port is occupied by probing and reusing our own service first, then retrying with a short backoff.

## [0.3.1] — 2026-12-02

### 中文
- 鹊楼桌面 HUD 四形态（灵动药丸 / 刘海双翼 / 圆形星环 / 侧边竖条）、四边磁吸与横竖自适应、独立互动桌宠「小鹊」。
- 多源情报雷达、双口径用量与 3D 热敏算力小票、三路 Agent 钩子自动接入/同步/安全卸载。
- 生命周期引擎 `lib/lifecycle.mjs` 与跨平台 `install` / `update` / `uninstall` / `status` 脚本体系。

### English
- Magpie HUD four desktop forms (bar / notch / orb / dock), four-edge snapping with adaptive orientation, and the standalone interactive pet Xiaoque.
- Multi-source intel radar, dual-ledger usage and 3D thermal compute receipt, plus automatic install / sync / safe uninstall for three Agent hook channels.
- Lifecycle engine `lib/lifecycle.mjs` and the cross-platform `install` / `update` / `uninstall` / `status` script family.

## [0.3.0] — 2026-11-22

### 中文
- 鹊巢 27 家网页版 / IDE AI 渠道合订包：独立 `nest-*` 命名空间、一键浏览器 / OAuth 登录、Coding-Agent 工具调用桥与 RiskGuard v2 防封护栏。

### English
- Magpie Nest omnibus package with 27 web-session / IDE AI channels: isolated `nest-*` namespace, one-click browser / OAuth login, Coding-Agent Tool Bridge and RiskGuard v2 anti-ban guardrails.
