/* Magpie Plugin Pack release data — single source for the Roadmap & Changelog sections.
   Mirrors ROADMAP.md and CHANGELOG.md in the repository root, and `version` mirrors package.json.
   Update all three together; scripts/site-check.mjs fails the build when they drift. */
window.MAGPIE_RELEASES = {
  version: '0.3.5',
  updated: '2026-12-14',
  roadmap: [
    {
      id: 'now',
      status: 'now',
      titleZh: '正在进行',
      titleEn: 'Now',
      scopeZh: 'v0.3.5 · 主线',
      scopeEn: 'v0.3.5 · mainline',
      items: [
        {
          zh: '交互式安装 / 更新 / 卸载 2.0：install.ps1 / install.sh 与 magpie-pack CLI 统一品牌横幅、编号步骤、计划摘要与结果总结；更新先预览版本再确认；卸载默认保留数据、清除数据二次确认；非 TTY / --yes 输出纯 JSON。',
          en: 'Interactive install / update / uninstall 2.0: one coherent flow across install.ps1, install.sh and the magpie-pack CLI with a branded banner, numbered steps, plan summary and result recap; update previews versions before confirming; uninstall keeps data by default and requires a second confirmation to purge; non-TTY / --yes emits pure JSON.'
        },
        {
          zh: '官网路线图与更新日志：中英双语、深浅主题一致，数据由 docs/releases.js 单一维护，版本占位符 [data-version] 绑定 package.json。',
          en: 'Roadmap & Changelog on the site: bilingual and theme-aware, driven by a single docs/releases.js data file with [data-version] placeholders bound to package.json.'
        },
        {
          zh: '使用教程与 FAQ：仓库根双语 TUTORIAL.md / FAQ.md，官网 #tutorial / #faq 进入导航与页脚，内容由 docs/guides.js 单一维护。',
          en: 'Tutorial & FAQ: bilingual TUTORIAL.md / FAQ.md at the repo root, site #tutorial / #faq in navigation and footer, driven by a single docs/guides.js data file.'
        },
        {
          zh: '鹊楼桌面 HUD v8：六维交互矩阵、桌宠物理引擎与 8 态导演、便签与专注模式（详见 docs/magpie-hud-v8-master-plan.md）。',
          en: 'Magpie HUD v8: six-dimensional interaction matrix, pet physics engine and 8-state director, notes and focus mode (see docs/magpie-hud-v8-master-plan.md).'
        }
      ]
    },
    {
      id: 'next',
      status: 'next',
      titleZh: '下一步',
      titleEn: 'Next',
      scopeZh: 'v0.4',
      scopeEn: 'v0.4',
      items: [
        {
          zh: '离线整包完整性校验：在 SHA256SUMS.txt 之外补充产物清单与签名校验提示，离线安装前即可发现不完整或被篡改的压缩包。',
          en: 'Offline bundle manifest and signature verification on top of SHA256SUMS.txt so incomplete or tampered archives fail before install.'
        },
        {
          zh: '渠道协议回归常态化：27 家网页渠道离线 smoke 持续进 CI，并按上游改版节奏补充协议漂移回归用例。',
          en: 'Keep the 27-channel offline smoke suite in CI and add protocol-drift regressions as upstream vendors change.'
        },
        {
          zh: '官网全站检索：纯前端检索渠道目录、更新日志与常见问题，按版本与关键词定位。',
          en: 'Pure front-end search across the channel catalog, changelog and FAQ by version and keyword.'
        },
        {
          zh: 'HUD 平台差异补齐：持续收敛 macOS / Linux 与 Windows 在托盘、点击穿透、窗口前置上的差异。',
          en: 'Close the remaining macOS / Linux vs Windows gaps in tray, click-through and window focus behaviour.'
        }
      ]
    },
    {
      id: 'later',
      status: 'later',
      titleZh: '更远规划',
      titleEn: 'Later',
      scopeZh: 'v0.5+',
      scopeEn: 'v0.5+',
      items: [
        {
          zh: '更多 Agent 宿主与渠道适配：跟随主流 AI 编程宿主扩展协议与网页渠道改版持续补齐。',
          en: 'More AI coding host integrations and web-channel adapters following mainstream extension protocols and vendor changes.'
        },
        {
          zh: 'HUD 设置跨设备迁移：配置导出 / 导入的一键迁移与版本兼容提示。',
          en: 'One-click HUD settings export / import across machines with version compatibility hints.'
        },
        {
          zh: '社区插件模板：为新渠道适配器与 HUD 面板提供脚手架与校验清单。',
          en: 'Community plugin templates and a verification checklist for new channel adapters and HUD panels.'
        },
        {
          zh: '双插件发布看板：在官网集中呈现两个包的历史版本、离线包与校验值。',
          en: 'A unified release dashboard for both packages on the site, with historical versions, bundles and checksums.'
        }
      ]
    }
  ],
  changelog: [
    {
      version: '0.3.5',
      date: '2026-12-14',
      current: true,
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
