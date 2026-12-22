/* Magpie Plugin Pack release data — single source for the Roadmap & Changelog sections.
   Mirrors ROADMAP.md and CHANGELOG.md in the repository root, and `version` mirrors package.json.
   Update all three together; scripts/site-check.mjs fails the build when they drift. */
window.MAGPIE_RELEASES = {
  version: '0.5.0',
  updated: '2026-12-20',
  roadmap: [
    {
      id: 'now',
      status: 'now',
      titleZh: '正在进行',
      titleEn: 'Now',
      scopeZh: 'v0.5.0 · 主线',
      scopeEn: 'v0.5.0 · mainline',
      items: [
        {
          zh: '跨平台原生体验与签名离线分发：收敛 macOS / Linux 与 Windows 在托盘、点击穿透、全局快捷键与窗口前置上的差异，并将 Ed25519 验签接入离线整包与 Release 流水线。',
          en: 'Cross-Platform Native Shell & Signed Bundles: close macOS / Linux vs Windows gaps in tray, click-through, global hotkeys and window focus, and wire Ed25519 manifest signing into offline bundles and the Release pipeline.'
        }
      ]
    },
    {
      id: 'next',
      status: 'next',
      titleZh: '下一步',
      titleEn: 'Next',
      scopeZh: 'v0.5.x / v0.6',
      scopeEn: 'v0.5.x / v0.6',
      items: [
        {
          zh: '渠道协议回归常态化：27 家网页渠道离线 smoke 持续进 CI，并按上游改版节奏补充协议漂移回归用例。',
          en: 'Keep the 27-channel offline smoke suite in CI and add protocol-drift regressions as upstream vendors change.'
        },
        {
          zh: 'HUD 设置跨设备迁移：配置、便签与自定义皮肤包的一键导出 / 导入与版本兼容提示。',
          en: 'One-click export / import for HUD settings, Markdown notes and custom pet packs across machines with version compatibility hints.'
        },
        {
          zh: '社区皮肤包与插件模板：为自定义声明式宠物皮肤包、新渠道适配器与 HUD 面板提供脚手架与安全校验清单。',
          en: 'Community templates and safety verification checklists for declarative pet packs, new channel adapters and HUD panels.'
        }
      ]
    },
    {
      id: 'later',
      status: 'later',
      titleZh: '更远规划',
      titleEn: 'Later',
      scopeZh: 'v0.6+',
      scopeEn: 'v0.6+',
      items: [
        {
          zh: '更多 Agent 宿主与渠道适配：跟随主流 AI 编程宿主扩展协议与网页渠道改版持续补齐。',
          en: 'More AI coding host integrations and web-channel adapters following mainstream extension protocols and vendor changes.'
        },
        {
          zh: '双插件发布看板：在官网集中呈现两个包的历史版本、离线包与校验值。',
          en: 'A unified release dashboard for both packages on the site, with historical versions, bundles and checksums.'
        },
        {
          zh: '多端遥测与协作回执：面向团队或双机开发的本地只读状态镜像与会话导出。',
          en: 'Local read-only status mirroring and session export for multi-machine developer workflows.'
        }
      ]
    }
  ],
  changelog: [
    {
      version: '0.5.0',
      date: '2026-12-20',
      current: true,
      itemsZh: [
        '**鹊楼 HUD 超薄横屏、触边竖状屏与自适应刘海屏重构（`desktop-rust/src/`、`webapp/hud/`）**：桌面横屏压缩为 `40px` 超薄形态，拖触左右屏幕边缘自动变形为 `62px` 竖状屏并支持左右反向展开抽屉；全形态支持自由拖动与上下左右四边中心自动居中吸附；刘海屏升级为紧凑自适应宽度（`notchWidth: 0`）与离顶自由悬浮灵动岛；重绘 `35+` 主流 Agent 专属高辨识度品牌图标（同步至 `docs/receipt/icons.mjs`），并在横/竖态与抽屉中直显鲜明会话状态与工具阶段短标。',
        '**零宿主独立 PC 便携包、独立 CLI 与 Stdio MCP（`bin/magpie-hud.mjs`、`lib/standalone.mjs`、`lib/mcp-stdio.mjs`、`desktop-rust/src/sidecar.rs`）**：脱离 Magpie 宿主也可独立运行——Rust 原生壳内置侧车生命周期管理（自动拉起同级 `magpie-hud-server` 并随窗回收零孤儿进程），提供标准 `NDJSON` / `Content-Length` 双帧协议 Stdio MCP 服务暴露全部 10 个工具；新增 `scripts/build-standalone.mjs`、`scripts/installers/windows-magpie-hud.nsi` 与 `.github/workflows/hud-standalone.yml`，支持 Windows / macOS / Linux 便携包与安装包构建并可选内置 `magpie-hubd` 二进制。',
        '**多 Bot 工作区协作、阻塞式 Claude 审批与鹊枢 X 扫码配对（`lib/collab-hub.mjs`、`lib/claude-hooks.mjs`、`lib/hub-bridge.mjs`、`lib/qr-svg.mjs`）**：控制台新增「协作」视图与 `/api/collab/*` 路由，支持多 Bot 通讯录、项目群聊/私聊、`@Bot` / `@all` 并发派发、工作区文件树与安全附件上传、受管会话创建/分叉/删除/恢复及远端主机探测；`Claude PermissionRequest` 钩子升级为真实阻塞式审批（带单调防重应答锁 `ALREADY_ANSWERED` 与无心跳/超时 fail-open 保护）；新增零依赖 SVG 二维码生成与 `magpie-hubd` 本地桥（一键启停穿透网关、签发 `magpie://pair` 扫码配对与设备吊销）。',
        '**服务端热路径单飞防击穿与缓存提速（`lib/pageservice.mjs`、`lib/lifecycle.mjs`、`lib/network.mjs`、`lib/usage/`）**：新增按 `settings.json` stat 签名缓存的轻量 `readHostChinaMirror` 与 15 秒 `findMagpieCli` 缓存，彻底消除 `/api/network` 每次请求扫全 `PATH` 的阻塞（20 并发中位耗时提速 ~4.8×）；为 `/api/hud-snapshot` 补齐 `snapshotInflight` 单飞锁与 `snapshotEpoch` 防脏写回守卫；为 `/api/state`、`/api/quotas`、`/api/tokens` 复用序列化 `Buffer`，并为 `gateway` 账簿聚合新增文件签名缓存（新增 `test/hotpath-cache.test.mjs` 专项验证）。',
        '**双托管站点部署、Cloudflare Secrets 一键初始化与 CI-First 防线（`scripts/deploy-site.mjs`、`scripts/setup-secrets.mjs`、`scripts/release.mjs`）**：新增零依赖双托管部署工具与 `.github/workflows/deploy-cloudflare-pages.yml`（支持 GitHub Pages + Cloudflare Pages 自定义域名、默认 `cf` CLI、HTTPS 200 轮询核验与缺失 Secret 显式报错）；新增 PyNaCl SealedBox 加密写入 Secrets 工具与 `release-and-deploy.ps1/.cmd`；`release.mjs` 默认等待云端 5 平台 Rust 构建并校验 `SHA256SUMS.txt` 后再发布 npm；官网新增右下角快速回顶/直底按钮（`#quickJump`），开源规范升至 **v2.7**（§12 / §13），`site-check.mjs` 扩充至 36 项门禁。',
        '**鹊巢 (magpie-nest) 0.5.0 与全量回归验收**：`magpie-nest` 对齐 `0.5.0`（27 渠道离线巡检全部 `READY`、300/300 单测通过、零运行时依赖）；`magpie-hud` 单测增至 **347/347**、Rust 原生壳 `cargo test --release` **57/57**、轻量 npm 包体 `643 KB`（小于 `1 MB`）、80 条会话诚实性检查 0 违例。'
      ],
      itemsEn: [
        '**Magpie HUD thin bar, edge vertical rail & adaptive notch overhaul (`desktop-rust/src/`, `webapp/hud/`)**: slimmed the horizontal bar to `40px` and added automatic transformation into a `62px` vertical rail when dragged against the left/right screen edges (with inward-opening drawers); enabled free dragging with four-edge center snapping across all forms; upgraded notch mode to compact content-adaptive width (`notchWidth: 0`) and detached floating island styling; redrew `35+` distinct Agent brand icons (synced to `docs/receipt/icons.mjs`) with crisp status and active-tool pills across collapsed bars and drawers.',
        '**Zero-host standalone PC bundle, CLI & Stdio MCP (`bin/magpie-hud.mjs`, `lib/standalone.mjs`, `lib/mcp-stdio.mjs`, `desktop-rust/src/sidecar.rs`)**: runs independently without the Magpie host—the Rust native shell auto-spawns and cleanly reaps the adjacent `magpie-hud-server` sidecar (zero orphan processes), and ships a dual-framing (`NDJSON` / `Content-Length`) Stdio MCP server exposing all 10 tools; added `scripts/build-standalone.mjs`, `scripts/installers/windows-magpie-hud.nsi`, and `.github/workflows/hud-standalone.yml` for Windows / macOS / Linux portable archives and installers with optional bundled `magpie-hubd`.',
        '**Multi-bot workspace collab, blocking Claude hooks & Magpie Hub X QR pairing (`lib/collab-hub.mjs`, `lib/claude-hooks.mjs`, `lib/hub-bridge.mjs`, `lib/qr-svg.mjs`)**: added the Collab workspace view and `/api/collab/*` APIs supporting bot directories, project group/DM rooms, parallel `@Bot` / `@all` dispatch, safe workspace file browsing and attachment uploads, managed session create/fork/delete/restore, and remote host probing; upgraded Claude `PermissionRequest` hooks to true blocking approvals with monotonic `ALREADY_ANSWERED` fencing and fail-open timeout protection; added zero-dependency SVG QR generation and a local `magpie-hubd` bridge for one-click daemon start/stop, `magpie://pair` offers, and device revocation.',
        '**Server hot-path single-flight guard & response caching (`lib/pageservice.mjs`, `lib/lifecycle.mjs`, `lib/network.mjs`, `lib/usage/`)**: introduced stat-signature-cached `readHostChinaMirror` and a 15s `findMagpieCli` cache to eliminate full-`PATH` scans on `/api/network` (~4.8x faster median latency under 20x concurrency); added `snapshotInflight` single-flight deduplication and a `snapshotEpoch` stale-write guard to `/api/hud-snapshot`; reused pre-serialized `Buffer` responses on `/api/state`, `/api/quotas`, and `/api/tokens`, and added file-signature caching for `gateway` ledger aggregation (verified by `test/hotpath-cache.test.mjs`).',
        '**Dual-host site deployment, one-shot Cloudflare Secrets & CI-First release guard (`scripts/deploy-site.mjs`, `scripts/setup-secrets.mjs`, `scripts/release.mjs`)**: added zero-dependency dual-host deployment tooling and `.github/workflows/deploy-cloudflare-pages.yml` (GitHub Pages + Cloudflare Pages custom domains, `cf` CLI by default, HTTPS 200 verification, loud failure on missing secrets); added PyNaCl SealedBox secret provisioning and `release-and-deploy.ps1/.cmd`; `release.mjs` now waits for 5-platform Rust CI assets and validates `SHA256SUMS.txt` before npm publish; added floating site quick-jump buttons (`#quickJump`), bumped Open Source Guidelines to **v2.7** (§12 / §13), and expanded `site-check.mjs` to 36 checks.',
        '**Magpie Nest 0.5.0 & full regression verification**: aligned `magpie-nest` to `0.5.0` (all 27 channels `READY` in offline smoke checks, 300/300 unit tests passing, zero runtime dependencies); `magpie-hud` reaches **347/347** unit tests, **57/57** Rust `cargo test --release` tests, a `643 KB` lightweight npm tarball (under `1 MB`), and 0 violations across 80 honesty-check sessions.'
      ]
    },
    {
      version: '0.4.1',
      date: '2026-12-18',
      itemsZh: [
        '**鹊楼 HUD 跨进程探测与下载响应优化（`lib/desktop.mjs`、`lib/pageservice.mjs`）**：新增跨进程桌面 HUD PID 探测（Windows `tasklist` CSV / POSIX `pgrep -f`）并对齐 13 维体检文案，避免独立 CLI `status` / `doctor` 将宿主已拉起的 HUD 误报为未运行；修复 `POST /api/desktop {action:"download"}` 单次请求触发 3 次同步 `tasklist` 阻塞事件循环（预检查改用 `desktopStatus({ probeExternal: false })` 并复用单次 `desktopStatus()`），为 `detectExternalDesktopPids` 增加 2 秒短 TTL 内存缓存（`noteLaunch()` 自动清除，自定义 `spawnSyncImpl` 不走缓存）。',
        '**测试隔离与高负载压测加固（`plugins/magpie-hud/test/`）**：隔离 `test/desktop-download.test.mjs` 外网请求并补齐重复受理去重校验，在 `test/desktop.test.mjs` 补充 `probeExternal: false` 与自定义 `spawnSyncImpl` 单测，并将 `test/v6-overhaul.test.mjs` 并发压测扩大至 100 并发全接口预热及总耗时护栏。',
        '**鹊巢 (magpie-nest) 0.4.1**：对齐 `0.4.1` 主版本，27 家渠道离线巡检与 300 项单测全部通过，保持零运行时依赖。',
        '**CI 与文档门禁**：规范化文档同步脚本 CRLF 比对并为 `LICENSE` 强制 LF（`.gitattributes`、`scripts/sync-docs.mjs`、`scripts/site-check.mjs`）。'
      ],
      itemsEn: [
        '**Magpie HUD external-process probe & async download fix (`lib/desktop.mjs`, `lib/pageservice.mjs`)**: added cross-process desktop HUD PID detection (Windows `tasklist` CSV / POSIX `pgrep -f`) and aligned 13-dimension Doctor copy so standalone CLI `status` / `doctor` no longer misreport host-launched HUDs as stopped; fixed `POST /api/desktop {action:"download"}` triggering 3 synchronous `tasklist` probes on the event loop by pre-checking `desktopStatus({ probeExternal: false })` and reusing a single `desktopStatus()` call, and added a 2s short-TTL memory cache to `detectExternalDesktopPids` (cleared in `noteLaunch()`, bypassed for custom `spawnSyncImpl`).',
        '**Test isolation & high-load stress hardening (`plugins/magpie-hud/test/`)**: isolated external network requests in `test/desktop-download.test.mjs` with duplicate-request dedupe assertions, added `probeExternal: false` and custom `spawnSyncImpl` unit tests in `test/desktop.test.mjs`, and expanded `test/v6-overhaul.test.mjs` to 100 concurrent requests with full-endpoint warm-up and a wall-time guard.',
        '**Magpie Nest 0.4.1**: aligned to `0.4.1` with all 27 channels passing offline smoke checks and 300 unit tests passing while keeping zero runtime dependencies.',
        '**CI & doc sync gates**: normalized CRLF comparison in doc sync checks and enforced LF for `LICENSE` (`.gitattributes`, `scripts/sync-docs.mjs`, `scripts/site-check.mjs`).'
      ]
    },
    {
      version: '0.4.0',
      date: '2026-12-17',
      itemsZh: [
        '**鹊楼 HUD 双形态与六维交互（v8 Phase 1 + v9 Phase 1）**：收敛桌面形态为常规悬浮条（`bar`）与刘海屏（`notch`），自动迁移旧版 `dock` / `orb` 配置并清理冗余样式；补齐六维交互矩阵（单击 / 双击 / 长按 / 右键 / 滚轮 / 全局快捷键）与微环遥测胶囊（<= 96px）；`package.json` 与 `lib/tools.mjs` 全面对齐 **10 个 MCP 工具**，新增设置草案隔离预览（`/api/settings/draft`，含 TTL 过期与误读诊断）并在 HUD 顶栏提供内联接受/放弃横幅。',
        '**高危命令审批护栏（v9 Phase 2）**：新增零依赖 POSIX / Windows Shell 混淆还原与风险定级引擎（`lib/safety/`），精准拦截 32 类混淆绕过攻击载荷（14 类常规开发命令零误报）；`critical` 级别审批在审批卡与小鹊对话中强制禁用「总是允许」与盲批，要求二次确认。',
        '**双引擎流式语音转写与双门限 VAD（v8 Phase 2）**：新增 Windows SAPI 本地离线流式转写与 OpenAI 兼容转写 API 双引擎（API 异常自动回退 SAPI），配套 `AudioWorklet` 采集、双门限静音切分与 `voiceMode=off` 零占用硬开关。',
        '**小鹊桌宠物理、8 态导演与 Markdown 便签（v8 Phase 3）**：落地弹簧抛掷物理引擎（`webapp/pet/physics.mjs`，支持软边界回弹与 HUD 檐口落脚）、8 态工具级导演、TTS 同步自适应气泡、滚轮缩放、本地安全 Markdown 便签（`lib/notes.mjs`）与番茄钟专注模式。',
        '**本地中英 BM25 分层记忆、预算治理与分级静默（v9 Phase 4）**：新增零依赖中英混合 Okapi BM25 检索引擎（`lib/memory/bm25.mjs`，千篇便签召回 P95 < 10ms），统一召回便签、待办、聊天与活跃会话并在小鹊气泡底部附带可解释回合回执；新增三桶滑动窗口预算治理器（`lib/budget-governor.mjs`、`/api/budget`）与按 Agent 三档通知静默（`notifications.byAgent`）。',
        '**声明式安全皮肤包、三段睡觉、Ed25519 验签与 13 维自愈（v9 Phase 5）**：新增零脚本声明式宠物皮肤包（`lib/pet-packs.mjs`、`/api/pet/packs`），前后端双层白名单 100% 拦截 12 类 SVG XSS 载荷；落地三段式睡觉接力（600ms / 4.2s / 450ms）与 `prefers-reduced-motion` / `?anim=0` 静态门禁；新增内置 `node:crypto` Ed25519 多公钥轮换验签与 `.mh-new` 原子事务回滚（`lib/updater-verify.mjs`）；Doctor 体检扩充至 **13 维**（新增便签、对话记忆、语音就绪度与快捷键校验）并接入一键自愈。',
        '**Rust 原生壳模块化与看门狗（v9 Phase 3）**：将 `desktop-rust/src/main.rs` 精简至 <= 550 行，拆分为 `hotkey.rs` / `hud_window.rs` / `pet_window.rs` / `ipc.rs` / `mouse_lease.rs` / `watchdog.rs`；新增全局 `Esc×2` 急停、有限租约 `MouseLease` 点击穿透与系统休眠恢复看门狗。',
        '**鹊巢 (magpie-nest) 0.4.0**：27 家网页版 / IDE AI 渠道、Coding-Agent Tool Bridge、RiskGuard v2 与离线巡检对齐 `0.4.0` 主版本，保持零运行时依赖。',
        '**交互式 CLI 2.0 与多平台市场清单**：新增零依赖 `magpie-pack` CLI（`scripts/magpie-pack.mjs`），由 `install.ps1` / `install.sh` / `uninstall.*` 统一转发（带品牌横幅、计划摘要、脏工作区保护 `update`、默认保留数据的 `uninstall` 与 `PURGE` 二次确认、非 TTY 纯 JSON）；新增 `catalog/source.json` 与 `scripts/sync-marketplace.mjs`，单一数据源同步 4 份平台市场清单与双语 `catalog/LISTING*.md`。',
        '**官网全站体验、3D 热敏小票与发版门禁**：官网新增纯前端全站检索（`/` 或 `Ctrl / ⌘ K`）、`#docs` 站内 Markdown 文档中心与阅读器（含插件 README）、`#receipt` 3D 热敏算力小票在线体验（复用主项目 WebGL 物理引擎）、`#roadmap` / `#changelog` / `#tutorial` / `#faq` / `#feedback` 留言板与离线统计快照降级、`favicon.svg` 及 `npm run docs:sync` / `docs:check` 自动防漂移；补齐双语 `TUTORIAL.md` / `FAQ.md` 与开源规范 §9–§12，加固 `scripts/release.mjs`（消除 Windows `DEP0190` 警告与测试离线环境变量泄漏）。'
      ],
      itemsEn: [
        '**Magpie HUD dual forms & six-axis interaction (v8 Phase 1 + v9 Phase 1)**: converged desktop layouts to `bar` and `notch` with automatic migration from legacy `dock` / `orb` settings and dead-CSS cleanup; added a six-axis interaction matrix (click / double-click / hold / right-click / wheel / global hotkeys) and an ultra-compact micro-ring telemetry pill (<= 96px); aligned `package.json` and `lib/tools.mjs` on **10 MCP tools**, and added isolated settings draft previews (`/api/settings/draft` with TTL expiry and misreading diagnostics) rendered as an inline accept/discard banner.',
        '**Destructive command safety guard (v9 Phase 2)**: added a zero-dependency POSIX and Windows shell de-obfuscation and risk-grading engine (`lib/safety/`) blocking 32 obfuscated critical attack payloads with zero false positives across 14 benign dev commands; disabled always-allow and blind pet-chat approvals for `critical` risk and enforced two-step confirmation.',
        '**Dual-engine streaming STT & dual-threshold VAD (v8 Phase 2)**: added offline Windows SAPI and OpenAI-compatible API streaming transcription with automatic API-to-SAPI fallback, `AudioWorklet` capture, two-stage silence segmentation, and a zero-overhead `voiceMode=off` kill switch.',
        '**Desktop pet Xiaoque physics, 8-state director & Markdown notes (v8 Phase 3)**: shipped a spring-and-throw physics engine (`webapp/pet/physics.mjs` with soft-clamp bounce and HUD ledge landing), an 8-state tool-level director, TTS-synced balanced speech bubbles, wheel zoom, safe local Markdown notes (`lib/notes.mjs`), and a Pomodoro focus mode.',
        '**Local bilingual BM25 memory, budget governor & per-agent muting (v9 Phase 4)**: added a zero-dependency CJK+EN Okapi BM25 engine (`lib/memory/bm25.mjs`, P95 < 10ms over 1,000 notes) unifying notes, todos, chat, and active sessions with collapsible turn memory receipts; added a 3-bucket sliding-window budget governor (`lib/budget-governor.mjs`, `/api/budget`) and 3-tier per-agent notification muting (`notifications.byAgent`).',
        '**Declarative safe pet packs, 3-stage sleep, Ed25519 updates & 13-dimension doctor (v9 Phase 5)**: added script-free declarative pet packs (`lib/pet-packs.mjs`, `/api/pet/packs`) with dual server/client allowlists blocking 100% of 12 SVG XSS vectors; shipped a 3-stage sleep relay (600ms / 4.2s / 450ms) with `prefers-reduced-motion` and `?anim=0` static gates; added zero-dependency `node:crypto` Ed25519 multi-key manifest verification and `.mh-new` atomic rollback (`lib/updater-verify.mjs`); expanded Doctor self-heal to **13 dimensions** (adding notes, pet-chat, voice readiness, and hotkey sanity).',
        '**Modular Rust native shell & watchdogs (v9 Phase 3)**: refactored `desktop-rust/src/main.rs` to <= 550 lines by extracting `hotkey.rs`, `hud_window.rs`, `pet_window.rs`, `ipc.rs`, `mouse_lease.rs`, and `watchdog.rs`; added global `Esc x2` emergency stop, finite `MouseLease` click-through, and sleep/resume recovery.',
        '**Magpie Nest 0.4.0**: aligned all 27 web-session and IDE AI channels, Coding-Agent Tool Bridge, RiskGuard v2, and offline channel smoke checks to `0.4.0` while keeping zero runtime dependencies.',
        '**Interactive CLI 2.0 & multi-platform marketplace manifests**: added the zero-dependency `magpie-pack` CLI (`scripts/magpie-pack.mjs`) delegated by `install.ps1` / `install.sh` / `uninstall.*` (branded banner, plan summary, dirty-worktree-safe `update`, keep-data-by-default `uninstall` with `PURGE` double confirmation, non-TTY pure JSON); added single-source `catalog/source.json` and `scripts/sync-marketplace.mjs` generating 4 platform manifests and bilingual `catalog/LISTING*.md`.',
        '**Website experience, live 3D thermal receipt & release gates**: added pure front-end site-wide search (`/` or `Ctrl / Cmd K`), in-site `#docs` Markdown reader (including plugin READMEs), live `#receipt` 3D WebGL thermal receipt reusing the main physics engine, `#roadmap` / `#changelog` / `#tutorial` / `#faq` / `#feedback` guestbook with dated offline stats fallback, `favicon.svg`, and `npm run docs:sync` / `docs:check` drift checks; added bilingual `TUTORIAL.md` / `FAQ.md` and guidelines §9-§12, and hardened `scripts/release.mjs` (eliminating Windows `DEP0190` warnings and isolating offline test env vars).'
      ]
    },
    {
      version: '0.3.5',
      date: '2026-12-14',
      itemsZh: [
        '**鹊楼 (magpie-hud) 0.3.5**：增量尾读请求账簿、扫描缓存与 `ETag / 304` 快照/静态资源缓存带来热路径数量级提速；五态流体光晕边框与低闪烁渲染；互动桌宠「小鹊」v3.0（星轨灵鹊皮肤、阻尼眼动追踪、Q 弹物理、打盹勿扰与桌面待办）；8 维系统健康体检与一键自愈中心；Rust 原生壳轮询与托盘升级。',
        '**鹊巢 (magpie-nest) 0.3.5**：27 家网页版 / IDE 渠道与 Tool Bridge、RiskGuard v2 对齐当前主版本，保持零运行时依赖。',
        '**安装脚本**：`install.ps1` / `install.sh` 接入 `doctor` / `heal` 子命令。'
      ],
      itemsEn: [
        '**Magpie HUD 0.3.5**: incremental ledger tail reads, scanner caching and `ETag / 304` snapshot and static-asset caching deliver order-of-magnitude hot-path speedups; five-state fluid aura border and low-flicker rendering; desktop pet Xiaoque v3.0 (Starlight skin, damped eye tracking, squash physics, nap mode and desktop todos); 8-dimension doctor and one-click self-heal centre; Rust shell polling and tray upgrades.',
        '**Magpie Nest 0.3.5**: 27 web-session / IDE channels with Tool Bridge and RiskGuard v2 aligned to the current release, still zero runtime dependencies.',
        '**Install scripts**: `install.ps1` / `install.sh` gained `doctor` and `heal` subcommands.'
      ]
    },
    {
      version: '0.3.4',
      date: '2026-12-06',
      itemsZh: [
        '修复桌面 HUD 引擎下载在反代下 `Failed to fetch`：下载改为异步受理（202）并后台执行，前端轮询进度与真实错误，通过 SSE 广播完成/失败。',
        '新增 `test/desktop-download.test.mjs` 回归用例。'
      ],
      itemsEn: [
        'Fixed `Failed to fetch` when downloading the desktop HUD engine behind a reverse proxy: downloads are now accepted asynchronously (202) and run in the background, with progress polling and real error reporting on the front end plus SSE completion events.',
        'Added the `test/desktop-download.test.mjs` regression test.'
      ]
    },
    {
      version: '0.3.3',
      date: '2026-12-05',
      itemsZh: [
        '新增普通脚本启动守卫 `webapp/boot-guard.js`：前端模块异常或 6 秒未渲染时直接在页面顶部给出原因与升级指引。',
        '发布门禁增加包内前端脚本逐文件语法检查。'
      ],
      itemsEn: [
        'Added the classic-script boot guard `webapp/boot-guard.js` that surfaces the failure reason and upgrade hint when front-end modules crash or fail to render within 6 seconds.',
        'Added per-file syntax checking for bundled front-end scripts to the release gate.'
      ]
    },
    {
      version: '0.3.2',
      date: '2026-12-05',
      itemsZh: [
        '修复 npm 安装形态下整页空白（重复 `const` 声明）与反代下根绝对资源路径 404，页面资源统一改为相对路径。',
        '修复端口被占导致插件装载超时：先探测并复用自家服务，再短退避重试。'
      ],
      itemsEn: [
        'Fixed the blank page on npm installs (duplicate `const` declaration) and 404s for root-absolute assets behind a reverse proxy; all page assets now use relative paths.',
        'Fixed plugin load timeouts when the port is occupied by probing and reusing our own service first, then retrying with a short backoff.'
      ]
    },
    {
      version: '0.3.1',
      date: '2026-12-02',
      itemsZh: [
        '鹊楼桌面 HUD 四形态（灵动药丸 / 刘海双翼 / 圆形星环 / 侧边竖条）、四边磁吸与横竖自适应、独立互动桌宠「小鹊」。',
        '多源情报雷达、双口径用量与 3D 热敏算力小票、三路 Agent 钩子自动接入/同步/安全卸载。',
        '生命周期引擎 `lib/lifecycle.mjs` 与跨平台 `install` / `update` / `uninstall` / `status` 脚本体系。'
      ],
      itemsEn: [
        'Magpie HUD four desktop forms (bar / notch / orb / dock), four-edge snapping with adaptive orientation, and the standalone interactive pet Xiaoque.',
        'Multi-source intel radar, dual-ledger usage and 3D thermal compute receipt, plus automatic install / sync / safe uninstall for three Agent hook channels.',
        'Lifecycle engine `lib/lifecycle.mjs` and the cross-platform `install` / `update` / `uninstall` / `status` script family.'
      ]
    },
    {
      version: '0.3.0',
      date: '2026-11-22',
      itemsZh: [
        '鹊巢 27 家网页版 / IDE AI 渠道合订包：独立 `nest-*` 命名空间、一键浏览器 / OAuth 登录、Coding-Agent 工具调用桥与 RiskGuard v2 防封护栏。'
      ],
      itemsEn: [
        'Magpie Nest omnibus package with 27 web-session / IDE AI channels: isolated `nest-*` namespace, one-click browser / OAuth login, Coding-Agent Tool Bridge and RiskGuard v2 anti-ban guardrails.'
      ]
    }
  ]
};
