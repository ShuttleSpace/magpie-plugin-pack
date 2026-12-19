# 更新日志 / Changelog

> 本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的组织方式与语义化版本。
> 官网同步展示：[hongmaple0820.github.io/magpie-plugin-pack/#changelog](https://hongmaple0820.github.io/magpie-plugin-pack/#changelog)
> 规划中的版本见 [ROADMAP.md](./ROADMAP.md)。插件级详细变更见 [`plugins/magpie-hud/CHANGELOG.md`](./plugins/magpie-hud/CHANGELOG.md)。

## [Unreleased]

### 中文
- **双托管站点部署与自定义域名（GitHub Pages + Cloudflare Pages）**：新增零依赖 `scripts/deploy-site.mjs` 及 `deploy-site.ps1/.sh/.cmd` 包装脚本，支持 `--target github-pages|cloudflare|both`、`--domain`（Cloudflare 主站自定义域名）、`--pages-domain`（GitHub Pages `docs/CNAME`）、`--dir`、`--verify-url`、`--dry-run`、`--json`、`--skip-verify`；无 Wrangler 配置时走 `cf` CLI，检测到 `wrangler.*` 配置才使用 `npx wrangler`；部署后以 HTTPS 200 轮询校验。新增 `.github/workflows/deploy-cloudflare-pages.yml` 与仓库变量 `CLOUDFLARE_PAGES_DOMAIN` 绑定自定义域名（CNAME / Proxy On / SSL Full strict），缺少 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 时强制 `::error::` + `exit 1`，禁止静默跳过。
- **Cloudflare Secrets 一键初始化与 CI-First 发版防线**：新增 `scripts/setup-secrets.mjs` / `setup-secrets.cmd`，经 Git Credential Manager（回退 `gh auth token`）取凭据并校验仓库 admin 权限，隐藏输入 Cloudflare Token 后校验并自动获取 Account ID，用 GitHub Actions 公钥 + **PyNaCl SealedBox** 加密写入 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 并 `workflow_dispatch`；Secret 仅通过 stdin JSON 传给 Python。`release.mjs` / `release.ps1` 的 `split` / `github` 模式默认等待 CI 构建 Release 资产，核验 `SHA256SUMS.txt` 与 `REQUIRED_RELEASE_ASSETS` 后才发布 npm（应急开关 `--no-wait-ci` / `--skip-release-verify`），演练同步清理临时 `dist/`。
- **双端联动与门禁**：新增 `release-and-deploy.ps1/.cmd`（一键发版 + 双托管部署）与 `scripts/release-both.cmd`；`package.json` 新增 `deploy:site` / `deploy:github` / `deploy:cloudflare` / `deploy:both` / `deploy:dry` / `secrets` / `secrets:dry` / `test:deploy`；开源规范升至 **v2.7** 并新增 §13「发版部署：CI-First 防线与 GitHub Pages + Cloudflare 双托管」；`scripts/site-check.mjs` 新增 `dual-deploy` 契约门禁，配合 `deploy-site.test.mjs` / `setup-secrets.test.mjs` / `dual-deploy-gate.test.mjs` 共 16 项单测与负向断言。
- **官网快速上到顶 / 快速下到底**：页面右下角新增固定悬浮的「顶部 / 底部」按钮（`#quickJump` / `#jumpTop` / `#jumpBottom`），点击平滑滚动直达页面首尾；到达边界自动弱化，尊重 `prefers-reduced-motion`，支持键盘聚焦与中英双语 `aria-label`，移动端仅显图标、打印时隐藏。开源规范升至 **v2.6** 并在 §12 增补该约定，`scripts/site-check.mjs` 增至 35 项门禁。

### English
- **Dual-host site deployment & custom domains (GitHub Pages + Cloudflare Pages)**: added zero-dependency `scripts/deploy-site.mjs` and `deploy-site.ps1/.sh/.cmd` wrappers supporting `--target github-pages|cloudflare|both`, `--domain` (Cloudflare primary custom domain), `--pages-domain` (GitHub Pages `docs/CNAME`), `--dir`, `--verify-url`, `--dry-run`, `--json`, `--skip-verify`; falls back to `cf` CLI when no Wrangler config exists and only uses `npx wrangler` when `wrangler.*` config is present; verifies HTTPS 200 after deploy. Added `.github/workflows/deploy-cloudflare-pages.yml` and repository variable `CLOUDFLARE_PAGES_DOMAIN` for custom-domain binding (CNAME / Proxy On / SSL Full strict); missing `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` fails loudly with `::error::` + `exit 1` and never skips silently.
- **One-shot Cloudflare Secrets setup & CI-First release guard**: added `scripts/setup-secrets.mjs` / `setup-secrets.cmd`, reading credentials via Git Credential Manager (falling back to `gh auth token`), verifying repo admin permission, taking hidden Cloudflare Token input, validating it and deriving the Account ID, encrypting with the GitHub Actions public key + **PyNaCl SealedBox**, writing `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` and dispatching the workflow; secrets pass to Python only via stdin JSON. `release.mjs` / `release.ps1` in `split` / `github` modes now wait for CI-built release assets and verify `SHA256SUMS.txt` against `REQUIRED_RELEASE_ASSETS` before publishing to npm (emergency switches `--no-wait-ci` / `--skip-release-verify`), and dry-run runs clean up temporary `dist/`.
- **Dual-host orchestration & gates**: added `release-and-deploy.ps1/.cmd` (one-shot release + dual-host deploy) and `scripts/release-both.cmd`; `package.json` gained `deploy:site` / `deploy:github` / `deploy:cloudflare` / `deploy:both` / `deploy:dry` / `secrets` / `secrets:dry` / `test:deploy`; Open Source Guidelines bumped to **v2.7** with a new §13 "Release deployment: CI-First defense & GitHub Pages + Cloudflare dual hosting"; `scripts/site-check.mjs` adds a `dual-deploy` contract gate backed by 16 tests and negative assertions in `deploy-site.test.mjs` / `setup-secrets.test.mjs` / `dual-deploy-gate.test.mjs`.
- **Site quick jump top / bottom**: added fixed floating "Top / Bottom" buttons (`#quickJump` / `#jumpTop` / `#jumpBottom`) at the bottom-right; smooth-scrolls to either end of the page, dims at the boundary, honors `prefers-reduced-motion`, is keyboard-focusable with bilingual `aria-label`, collapses to icons on mobile and hides when printing. Open Source Guidelines bumped to **v2.6** with a new §12 requirement, and `scripts/site-check.mjs` now runs 35 checks.

## [0.4.1] — 2026-12-18

### 中文
- **鹊楼 HUD 跨进程探测与下载响应优化（`lib/desktop.mjs`、`lib/pageservice.mjs`）**：新增跨进程桌面 HUD PID 探测（Windows `tasklist` CSV / POSIX `pgrep -f`）并对齐 13 维体检文案，避免独立 CLI `status` / `doctor` 将宿主已拉起的 HUD 误报为未运行；修复 `POST /api/desktop {action:"download"}` 单次请求触发 3 次同步 `tasklist` 阻塞事件循环（预检查改用 `desktopStatus({ probeExternal: false })` 并复用单次 `desktopStatus()`），为 `detectExternalDesktopPids` 增加 2 秒短 TTL 内存缓存（`noteLaunch()` 自动清除，自定义 `spawnSyncImpl` 不走缓存）。
- **测试隔离与高负载压测加固（`plugins/magpie-hud/test/`）**：隔离 `test/desktop-download.test.mjs` 外网请求并补齐重复受理去重校验，在 `test/desktop.test.mjs` 补充 `probeExternal: false` 与自定义 `spawnSyncImpl` 单测，并将 `test/v6-overhaul.test.mjs` 并发压测扩大至 100 并发全接口预热及总耗时护栏。
- **鹊巢 (magpie-nest) 0.4.1**：对齐 `0.4.1` 主版本，27 家渠道离线巡检与 300 项单测全部通过，保持零运行时依赖。
- **CI 与文档门禁**：规范化文档同步脚本 CRLF 比对并为 `LICENSE` 强制 LF（`.gitattributes`、`scripts/sync-docs.mjs`、`scripts/site-check.mjs`）。

### English
- **Magpie HUD external-process probe & async download fix (`lib/desktop.mjs`, `lib/pageservice.mjs`)**: added cross-process desktop HUD PID detection (Windows `tasklist` CSV / POSIX `pgrep -f`) and aligned 13-dimension Doctor copy so standalone CLI `status` / `doctor` no longer misreport host-launched HUDs as stopped; fixed `POST /api/desktop {action:"download"}` triggering 3 synchronous `tasklist` probes on the event loop by pre-checking `desktopStatus({ probeExternal: false })` and reusing a single `desktopStatus()` call, and added a 2s short-TTL memory cache to `detectExternalDesktopPids` (cleared in `noteLaunch()`, bypassed for custom `spawnSyncImpl`).
- **Test isolation & high-load stress hardening (`plugins/magpie-hud/test/`)**: isolated external network requests in `test/desktop-download.test.mjs` with duplicate-request dedupe assertions, added `probeExternal: false` and custom `spawnSyncImpl` unit tests in `test/desktop.test.mjs`, and expanded `test/v6-overhaul.test.mjs` to 100 concurrent requests with full-endpoint warm-up and a wall-time guard.
- **Magpie Nest 0.4.1**: aligned to `0.4.1` with all 27 channels passing offline smoke checks and 300 unit tests passing while keeping zero runtime dependencies.
- **CI & doc sync gates**: normalized CRLF comparison in doc sync checks and enforced LF for `LICENSE` (`.gitattributes`, `scripts/sync-docs.mjs`, `scripts/site-check.mjs`).

## [0.4.0] — 2026-12-17

### 中文
- **鹊楼 HUD 双形态与六维交互（v8 Phase 1 + v9 Phase 1）**：收敛桌面形态为常规悬浮条（`bar`）与刘海屏（`notch`），自动迁移旧版 `dock` / `orb` 配置并清理冗余样式；补齐六维交互矩阵（单击 / 双击 / 长按 / 右键 / 滚轮 / 全局快捷键）与微环遥测胶囊（<= 96px）；`package.json` 与 `lib/tools.mjs` 全面对齐 **10 个 MCP 工具**，新增设置草案隔离预览（`/api/settings/draft`，含 TTL 过期与误读诊断）并在 HUD 顶栏提供内联接受/放弃横幅。
- **高危命令审批护栏（v9 Phase 2）**：新增零依赖 POSIX / Windows Shell 混淆还原与风险定级引擎（`lib/safety/`），精准拦截 32 类混淆绕过攻击载荷（14 类常规开发命令零误报）；`critical` 级别审批在审批卡与小鹊对话中强制禁用「总是允许」与盲批，要求二次确认。
- **双引擎流式语音转写与双门限 VAD（v8 Phase 2）**：新增 Windows SAPI 本地离线流式转写与 OpenAI 兼容转写 API 双引擎（API 异常自动回退 SAPI），配套 `AudioWorklet` 采集、双门限静音切分与 `voiceMode=off` 零占用硬开关。
- **小鹊桌宠物理、8 态导演与 Markdown 便签（v8 Phase 3）**：落地弹簧抛掷物理引擎（`webapp/pet/physics.mjs`，支持软边界回弹与 HUD 檐口落脚）、8 态工具级导演、TTS 同步自适应气泡、滚轮缩放、本地安全 Markdown 便签（`lib/notes.mjs`）与番茄钟专注模式。
- **本地中英 BM25 分层记忆、预算治理与分级静默（v9 Phase 4）**：新增零依赖中英混合 Okapi BM25 检索引擎（`lib/memory/bm25.mjs`，千篇便签召回 P95 < 10ms），统一召回便签、待办、聊天与活跃会话并在小鹊气泡底部附带可解释回合回执；新增三桶滑动窗口预算治理器（`lib/budget-governor.mjs`、`/api/budget`）与按 Agent 三档通知静默（`notifications.byAgent`）。
- **声明式安全皮肤包、三段睡觉、Ed25519 验签与 13 维自愈（v9 Phase 5）**：新增零脚本声明式宠物皮肤包（`lib/pet-packs.mjs`、`/api/pet/packs`），前后端双层白名单 100% 拦截 12 类 SVG XSS 载荷；落地三段式睡觉接力（600ms / 4.2s / 450ms）与 `prefers-reduced-motion` / `?anim=0` 静态门禁；新增内置 `node:crypto` Ed25519 多公钥轮换验签与 `.mh-new` 原子事务回滚（`lib/updater-verify.mjs`）；Doctor 体检扩充至 **13 维**（新增便签、对话记忆、语音就绪度与快捷键校验）并接入一键自愈。
- **Rust 原生壳模块化与看门狗（v9 Phase 3）**：将 `desktop-rust/src/main.rs` 精简至 <= 550 行，拆分为 `hotkey.rs` / `hud_window.rs` / `pet_window.rs` / `ipc.rs` / `mouse_lease.rs` / `watchdog.rs`；新增全局 `Esc×2` 急停、有限租约 `MouseLease` 点击穿透与系统休眠恢复看门狗。
- **鹊巢 (magpie-nest) 0.4.0**：27 家网页版 / IDE AI 渠道、Coding-Agent Tool Bridge、RiskGuard v2 与离线巡检对齐 `0.4.0` 主版本，保持零运行时依赖。
- **交互式 CLI 2.0 与多平台市场清单**：新增零依赖 `magpie-pack` CLI（`scripts/magpie-pack.mjs`），由 `install.ps1` / `install.sh` / `uninstall.*` 统一转发（带品牌横幅、计划摘要、脏工作区保护 `update`、默认保留数据的 `uninstall` 与 `PURGE` 二次确认、非 TTY 纯 JSON）；新增 `catalog/source.json` 与 `scripts/sync-marketplace.mjs`，单一数据源同步 4 份平台市场清单与双语 `catalog/LISTING*.md`。
- **官网全站体验、3D 热敏小票与发版门禁**：官网新增纯前端全站检索（`/` 或 `Ctrl / ⌘ K`）、`#docs` 站内 Markdown 文档中心与阅读器（含插件 README）、`#receipt` 3D 热敏算力小票在线体验（复用主项目 WebGL 物理引擎）、`#roadmap` / `#changelog` / `#tutorial` / `#faq` / `#feedback` 留言板与离线统计快照降级、`favicon.svg` 及 `npm run docs:sync` / `docs:check` 自动防漂移；补齐双语 `TUTORIAL.md` / `FAQ.md` 与开源规范 §9–§12，加固 `scripts/release.mjs`（消除 Windows `DEP0190` 警告与测试离线环境变量泄漏）。

### English
- **Magpie HUD dual forms & six-axis interaction (v8 Phase 1 + v9 Phase 1)**: converged desktop layouts to `bar` and `notch` with automatic migration from legacy `dock` / `orb` settings and dead-CSS cleanup; added a six-axis interaction matrix (click / double-click / hold / right-click / wheel / global hotkeys) and an ultra-compact micro-ring telemetry pill (<= 96px); aligned `package.json` and `lib/tools.mjs` on **10 MCP tools**, and added isolated settings draft previews (`/api/settings/draft` with TTL expiry and misreading diagnostics) rendered as an inline accept/discard banner.
- **Destructive command safety guard (v9 Phase 2)**: added a zero-dependency POSIX and Windows shell de-obfuscation and risk-grading engine (`lib/safety/`) blocking 32 obfuscated critical attack payloads with zero false positives across 14 benign dev commands; disabled always-allow and blind pet-chat approvals for `critical` risk and enforced two-step confirmation.
- **Dual-engine streaming STT & dual-threshold VAD (v8 Phase 2)**: added offline Windows SAPI and OpenAI-compatible API streaming transcription with automatic API-to-SAPI fallback, `AudioWorklet` capture, two-stage silence segmentation, and a zero-overhead `voiceMode=off` kill switch.
- **Desktop pet Xiaoque physics, 8-state director & Markdown notes (v8 Phase 3)**: shipped a spring-and-throw physics engine (`webapp/pet/physics.mjs` with soft-clamp bounce and HUD ledge landing), an 8-state tool-level director, TTS-synced balanced speech bubbles, wheel zoom, safe local Markdown notes (`lib/notes.mjs`), and a Pomodoro focus mode.
- **Local bilingual BM25 memory, budget governor & per-agent muting (v9 Phase 4)**: added a zero-dependency CJK+EN Okapi BM25 engine (`lib/memory/bm25.mjs`, P95 < 10ms over 1,000 notes) unifying notes, todos, chat, and active sessions with collapsible turn memory receipts; added a 3-bucket sliding-window budget governor (`lib/budget-governor.mjs`, `/api/budget`) and 3-tier per-agent notification muting (`notifications.byAgent`).
- **Declarative safe pet packs, 3-stage sleep, Ed25519 updates & 13-dimension doctor (v9 Phase 5)**: added script-free declarative pet packs (`lib/pet-packs.mjs`, `/api/pet/packs`) with dual server/client allowlists blocking 100% of 12 SVG XSS vectors; shipped a 3-stage sleep relay (600ms / 4.2s / 450ms) with `prefers-reduced-motion` and `?anim=0` static gates; added zero-dependency `node:crypto` Ed25519 multi-key manifest verification and `.mh-new` atomic rollback (`lib/updater-verify.mjs`); expanded Doctor self-heal to **13 dimensions** (adding notes, pet-chat, voice readiness, and hotkey sanity).
- **Modular Rust native shell & watchdogs (v9 Phase 3)**: refactored `desktop-rust/src/main.rs` to <= 550 lines by extracting `hotkey.rs`, `hud_window.rs`, `pet_window.rs`, `ipc.rs`, `mouse_lease.rs`, and `watchdog.rs`; added global `Esc x2` emergency stop, finite `MouseLease` click-through, and sleep/resume recovery.
- **Magpie Nest 0.4.0**: aligned all 27 web-session and IDE AI channels, Coding-Agent Tool Bridge, RiskGuard v2, and offline channel smoke checks to `0.4.0` while keeping zero runtime dependencies.
- **Interactive CLI 2.0 & multi-platform marketplace manifests**: added the zero-dependency `magpie-pack` CLI (`scripts/magpie-pack.mjs`) delegated by `install.ps1` / `install.sh` / `uninstall.*` (branded banner, plan summary, dirty-worktree-safe `update`, keep-data-by-default `uninstall` with `PURGE` double confirmation, non-TTY pure JSON); added single-source `catalog/source.json` and `scripts/sync-marketplace.mjs` generating 4 platform manifests and bilingual `catalog/LISTING*.md`.
- **Website experience, live 3D thermal receipt & release gates**: added pure front-end site-wide search (`/` or `Ctrl / Cmd K`), in-site `#docs` Markdown reader (including plugin READMEs), live `#receipt` 3D WebGL thermal receipt reusing the main physics engine, `#roadmap` / `#changelog` / `#tutorial` / `#faq` / `#feedback` guestbook with dated offline stats fallback, `favicon.svg`, and `npm run docs:sync` / `docs:check` drift checks; added bilingual `TUTORIAL.md` / `FAQ.md` and guidelines §9-§12, and hardened `scripts/release.mjs` (eliminating Windows `DEP0190` warnings and isolating offline test env vars).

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
