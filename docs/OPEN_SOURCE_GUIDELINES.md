# 鸿枫开源项目规范 / Open Source Guidelines

> **适用范围：** `magpie-plugin-pack`、`dsh-plugin-pack`、`memloom`、`maple-strike` 及其它由鸿枫维护的开源项目。
> **版本：** v2.10 · 2026-12-22
> **协议基准：** Community License v2.0 = PolyForm Perimeter License 1.0.1 + Additional Terms（制品免费 / 源码商用付费）。
> **效力顺序：** 单个项目仓库的 `AGENTS.md`、`README*`、`LICENSE` 与本文冲突时，以项目文件为准，并同步修订本文。旧版本项目文件尚未升级时，仍按其自身版本执行。

这份文档把过去散落在各项目 README、发版清单和长期约定里的规则收拢成一处，供新项目照抄、老项目对照。共 14 项。

---

## 1. 作者署名

- 作者统一写 **鸿枫 / hongmaple**。
- 版权行统一写 `Copyright 2026 鸿枫 (hongmaple)`。
- **严禁**写成「黄枫」或 `huangmaple`，包括中文正文、英文正文、署名块、二维码说明和 git commit message。
- 每个项目的 README 头部必须有作者块，至少含作者、上游仓库、许可证、作者官网、项目官网、商业授权邮箱。
- 协议里的 `Required Notice:` 行必须原样保留，不得删改作者名或上游链接。

### 1.1 多位开发者与贡献者展示（Contributors）

- **触发条件**：当开源项目存在多位开发者 / 贡献者参与（例如 Git 历史 ≥ 2 位非 Bot 贡献者、`package.json#contributors` 多人或已合入社区 PR）时，**三份 README（根 `README.md`、`.github/README.md`、`.github/README.zh-CN.md`）与静态官网（「社区 / Community」章节）均必须展示贡献者列表（Contributors）**。
- **三项必备要素**：每位贡献者必须展示 ① **头像（Avatar）**、② **名称 / 账号名**、③ **作者个人仓库 / GitHub 主页地址**（如 `https://github.com/<login>`），可选附贡献方向或角色简述。
- **README 落地形式**：推荐标准可渲染 HTML 头像网格（`<a href="https://github.com/<login>"><img src="https://github.com/<login>.png?size=96" width="64" height="64" alt="<name>" /></a>` 配合名称与主页链接）或 `contrib.rocks`（辅以个人仓库直链），确保无外链失效时依然可读。
- **静态官网落地与零构建降级**：若通过 GitHub 公开 API（`GET /repos/<owner>/<repo>/contributors?per_page=100`）动态拉取，须**无 Token 只读**并配本地静态兜底列表（如 `docs/contributors.js` 或配置数组）；头像固定宽高并带 `onerror` 首字母占位兜底，离线/限流时展示静态兜底列表，**严禁伪造贡献者或留空白报错**；头像与二维码均禁破坏首屏布局。
- **单人项目边界**：仅主作者一人维护的项目按 `§1` 展示主作者信息，一旦新增协作开发者/合并贡献者 PR 须同步开启贡献者列表展示。

## 2. 作者与商业授权入口

| 用途 | 统一值 |
| --- | --- |
| 作者官网（更多产品） | <https://scale-os.hongmaple.top/> |
| 商业授权邮箱 | <2496155694@qq.com> |
| 微信 | `mapleCx330` |
| QQ | `2496155694` |
| QQ 群 | `628043364`，**仅限技术交流**；商业授权走邮箱、官网或作者微信 / QQ，不在群里谈授权 |

商业授权必须走**付费书面授权**，不能用「赞赏」「加群」「加入付费社群」代替。这条边界在 README、官网和知识星球页面里都要写明。

## 3. 自媒体与二维码

- X (Twitter)：<https://x.com/hongmaple0820>
- B 站（Bilibili）：<https://space.bilibili.com/435181713>
- 微信公众号：**鸿枫技术栈**
- 公众号二维码源图：`magpie-plugin-pack/docs/assets/wechat-mp.png` 或 `memloom/docs/assets/wechat-public.jpg`；新项目复制到自己的 `docs/assets/` 后展示。
- **官网的公众号二维码禁用 `loading="lazy"`**：首屏可见的二维码若懒加载，灯箱和离线预览会出现空白框。
- 所有二维码保留点击放大（`data-zoom-src`），并写入 `onerror` 的 raw.githubusercontent.com 兜底，避免 GitHub Pages 缓存旧资源时显示破图。

## 4. 社区命名

「**协议 + 作者 + 知识库 + 更多产品 + 赞赏 + 社群**」这一整块统一叫 **社区 / Community**。

- 官网导航、章节标题（如 `08 / COMMUNITY`）、README 章节名、文档与对外沟通一律用这个名称；英文一律首字母大写 **Community**。
- **不再使用**「许可与支持 / License & Support」「作者与打赏支持 / Author & Sponsorship」这类叫法；旧锚点与 i18n key 一并改名，不留旧键。
- 协议**条款内容**本身仍放在「开源协议 / License」小节；「社区」只是这一块的统一名字，两者不冲突。

## 5. 许可证双轨

- 统一使用 **Community License v2.0**：PolyForm Perimeter License 1.0.1 + 附加条款。
- **Artifact（制品）**：npm 包、Release 整包、`dist/`、文档站点 —— 任何用途含商业用途，**免费、无需申请**。
- **Source Code（源码目录与清单文件）**：用于 fork、改造、再分发、白标托管等商业目的，**须付费书面授权**。
- **两种情形都必须署名**：保留 LICENSE，保留作者与上游仓库链接，可粘贴署名块要原样提供。
- 子包 `LICENSE` 必须是根 `LICENSE` 的逐字拷贝，发版前用 `sha256sum LICENSE plugins/*/LICENSE` 校验三份一致。
- 旧版本副本仍按其取得时的旧条款执行（v1.0 副本按 v1.0）；但**新项目和新发布一律不得再引用 v1.0 / PolyForm Noncommercial 作为现行基准**。

## 6. 公开知识库

- 统一链接：<https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb>
- 内容范围：Agent OS 知识、工程治理、蓝图、实战、记忆与上下文策略、评测方法、开源精选与模型榜单。
- 各项目的渠道协议笔记、踩坑记录和方案复盘归到知识库，README 与官网只放入口和一句价值说明，不堆长文。

## 7. 更多产品

在「社区」块里固定列出同源项目，链接统一指向 GitHub 主页：

- Memloom — 分层认知与程序化记忆 OS
- DSH Plugin Pack — DeepSeek Harness 原生插件套件
- 枫击 MapleStrike — 零外部素材的浏览器策略游戏
- 作者官网 — 其余产品与服务

## 8. 赞赏、社群与边界

- **赞赏是自愿的**，不解锁任何权利，也不替代商业授权。
- 知识星球（枫琳agent社群，¥99/年）是**付费学习社群，不是商业授权通道**；缴费不产生任何源码商用权利，这句话必须在官网和 README 里显式写出。
- QQ 群仅技术交流，不处理授权、不承诺响应时效。
- 官网底部和 README 文末保留 Star History，仓库地址统一 `hongmaple0820/<repo>`。

---

## 9. 更新路线图与版本更新说明（官网 + 仓库双同步，缺一不可）

- **仓库根必须存在 `ROADMAP.md` 与 `CHANGELOG.md`**：
  - `CHANGELOG.md` 遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与语义化版本，按版本倒序排列（含 `Unreleased`）；每条版本写清日期与「新增 / 修复 / 变更」，**中英双语**（`### 中文` / `### English` 或同条双语）；最新正式版本号必须与 `package.json` 对齐。
  - `ROADMAP.md` 按 `Now / Next / Later` 分阶段，开头写清当前版本与最后更新日期；路线图表达方向而非承诺，**已完成项一律回写 `CHANGELOG.md`**。
- **静态官网必须有 `#roadmap` 与 `#changelog` 两个章节，并进入顶部导航与页脚编号**：
  - 章节编号、导航编号与 `SHEET xx` 按现有顺序顺延，锚点稳定可分享，不因改版丢失。
  - 版式沿用站点自身设计语言（工程手册 / 规格书），不要另起一套卡片风格。
- **数据单一来源**：版本列表、路线图条目集中在独立数据文件（`docs/releases.js` 或 `releases.json`），**禁止在 `index.html` 里手写版本号**；当前版本用 `[data-version]` 占位符绑定 `package.json`，避免版本漂移。
- **每条更新日志必须有中英两套文案**；i18n 键集合两侧完全相等；路线图状态（已发布 / 进行中 / 计划中）要有可区分但**不依赖颜色**的标记（如 `NOW` / `NEXT` / `LATER` 或符号 + 文字）。
- **README 家族必须链接到 `CHANGELOG.md`、`ROADMAP.md` 与官网 `#changelog` / `#roadmap` 锚点**；文末「更新日志 / 路线图」入口不可省略。
- **自动化门禁**：仓库应提供零依赖校验脚本（如 `scripts/site-check.mjs`），至少校验：数据文件版本 == `package.json` == 最新日志版本、中英 i18n 键集合相等、DOM id 不重复且 JS 依赖 id 齐全、`index.html` 不含硬编码版本号。

## 10. 交互式安装 / 更新 / 卸载体验（npx 与全局 CLI 同等对待）

任何面向用户的安装入口（`npx` / 全局 CLI / `install.ps1` / `install.sh` / `uninstall.*`）都必须像正式产品一样对待，禁止「草台班子」式无署名输出：

- **品牌横幅**：首次进入任何交互式流程（无参数入口、setup 向导、install 脚本）必须显示：产品名 + 当前版本、一句话价值、作者「鸿枫 / hongmaple」、作者官网、项目官网、开源协议。
- **安装（install / setup）**：
  - 步骤编号且显示总步数（`[1/3]`、`[2/3]`…）；
  - 每步都有默认值且默认项有标记（`*` 或 `[默认]`）；支持编号切换与直接回车确认；
  - 执行前给出**计划摘要**（已选插件 / 宿主、目标路径、是否同步 Hooks 等）；
  - 执行后输出**结果总结**（成功项、跳过项、警告、下一步命令）。
- **更新（update）**：TTY 下先显示「当前版本 → 最新版本」与将同步的内容，再询问确认；确认后执行并总结；`--check-only` / `--auto` / 非 TTY 保持纯 JSON。
- **卸载（uninstall）**：先展示将要移除的清单与**将被保留的个人数据路径**；默认保留用户数据；清除数据必须**二次确认**（非 TTY 必须显式 `--yes`）；`--dry-run` 只预览不删除。
- **脚本（`install.ps1` / `install.sh` / `uninstall.ps1` / `uninstall.sh`）**：统一转发至仓库内零依赖的 `scripts/magpie-pack.mjs`（同一套品牌横幅、步骤、摘要与退出码，避免各脚本各写一套）；交互菜单带品牌横幅与作者信息；静默模式（`-Yes` / `--yes`）不提问；总结块包含下一步命令与作者链接。
- **非交互契约**：stdin/stdout 非 TTY、或传入 `--yes` / `--json` 时**不得输出横幅、进度动画或提问**，stdout 必须是可直接 `JSON.parse` 的纯 JSON；交互提示与进度只能走 stderr 或 TTY 分支。
- **可访问性与降级**：`NO_COLOR` 生效；无颜色时用 `[x]` / `>` / `✓` / `!` / `-` 等文本符号表达状态；Ctrl+C 或输入流结束时输出明确提示（如「已取消」），退出码可判断（取消 130 / 参数或拒绝执行 2）。
- **自动化门禁**：至少覆盖「TTY 有品牌横幅（含作者与官网）与步骤进度」「非 TTY / `--yes` stdout 可 `JSON.parse`」「卸载默认保留数据且清除数据需二次确认」，落地为 `scripts/magpie-pack.test.mjs` 并纳入 `npm test`；官网侧门禁为 `scripts/site-check.mjs`（见 §9）。

---

## 11. 教程文档与常见问题（FAQ）

- **仓库根必须有 `TUTORIAL.md` 与 `FAQ.md`**，并且都提供中英双语（如 `## 中文` / `## English`）；只写英文或只写中文都不合格。
- **教程按使用者路径组织**：前置条件 → 获取项目 → 安装 → 登录与验证 → 核心功能 → 状态 / 体检 / 更新 → 安全卸载 → 开发者验证 → 下一步。每一步给出可复制命令，路径、插件 id 与命令必须与当前 README / CLI 实际行为一致；不得夹带真实 Cookie、Token 或本地绝对路径。
- **FAQ 覆盖高频问题**：授权边界、Node / CLI 环境、安装与登录失败、渠道隔离与风控、HUD 数据来源、更新是否覆盖改动、卸载是否清除数据、非 TTY 输出契约与反馈渠道。回答须与教程、README、LICENSE 一致，不留「自行搜索」式空答案。
- **静态官网必须有 `#tutorial` 与 `#faq` 章节并进入顶部导航与页脚编号**；内容由独立数据文件 `docs/guides.js` 单一维护（`window.MAGPIE_GUIDES`），`docs/site.js` 读取渲染；禁止把教程 / FAQ 正文硬编码进 `index.html`。FAQ 用原生 `<details>/<summary>`，状态标识不得只靠颜色。
- **README 家族必须链接 `TUTORIAL.md`、`FAQ.md` 与官网 `#tutorial` / `#faq` 锚点**；交互式 CLI 的 `--help` 与结果页脚也必须给出这两个入口。
- **自动化门禁**：`scripts/site-check.mjs` 校验 `docs/guides.js` 双语条目数与字段完整、章节 id / 导航链接 / DOM 引用齐全、脚本加载顺序、`guides.js` 先于 `site.js`、README 链接齐全。

---

## 12. 文档站体验：在线预览、在线留言、网站统计与随发版自动同步

静态官网是项目的门面，**能留在站内读完的，不要把人踢去 GitHub**；同时保持零后端、零第三方追踪脚本。

- **站内 Markdown 在线预览（文档中心）**：
  - 官网必须有 `#docs` 文档中心章节并进入导航与页脚编号，覆盖 `TUTORIAL.md`、`FAQ.md`、`README.md`、`README.en.md`、`ROADMAP.md`、`CHANGELOG.md`、`CONTRIBUTING*.md`、`docs/OPEN_SOURCE_GUIDELINES.md`、`LICENSE` 以及各插件的 `README.md`（如 `plugins/<id>/README.md`）；插件卡片上的 README 入口必须打开站内阅读器，不得跳 GitHub。
  - 文档正文由零依赖脚本（如 `scripts/sync-docs.mjs`）从仓库根 Markdown 生成 `docs/docs-data.js`，**禁止在 `index.html` 手写文档正文**；阅读弹层用自研零依赖渲染器（如 `docs/markdown.js`）渲染，必须先转义原始 HTML 再排版，支持标题 / 段落 / 列表 / 引用 / 代码块 / 表格 / 链接 / 图片，并把相对 `.md` 链接映射到站内 `#docs?doc=<key>`、相对图片路径重写到 `docs/` 资源目录。
  - 原来指向 `github.com/<owner>/<repo>/blob/main/...` 的文档主入口一律改为站内预览，GitHub 原文件仅作阅读器里的「源文件 ↗」次级链接；支持 `#docs?doc=<key>` 深链直达。文档卡片与按钮文案不得带 `↗` 等外链暗示，避免用户误以为必须跳 GitHub 才能阅读。
  - 教程步骤配图用仓库已有截图，`alt` 双语、点击放大，二维码 / 关键图不得使用 `loading="lazy"`。
- **在线留言（零后端）**：
  - 留言板必须进入官网章节（如 `#feedback` 的 12.1）：读取带统一标签（如 `guestbook`）的 GitHub Issues 展示最新留言（作者、日期、标题、摘要），提交走预填标签的 GitHub Issue 新建链接；保留「查看全部」入口。
  - 读取结果在 `localStorage` 缓存（约 10 分钟）并在离线 / 限流 / 未配置时**优雅降级**为提示文案 + GitHub 链接，不得让页面报错或空白。
- **网站统计（无追踪）**：
  - 展示仓库公开数据（Stars / Forks / Watchers / Open issues / Latest release），来源仅限 GitHub 公开 REST API；访问次数只做**本机** `localStorage` 计数，**禁止**接入第三方统计 SDK、Cookie 追踪或外域 `<script>`。
  - 网络不可用时回退到仓库内的统计快照（`docs/stats-snapshot.js`，带快照日期，由 `npm run stats:sync` 更新）并保留 GitHub 静态入口；无快照可用时数字才显示 `—`，不能阻塞首屏。
  - 官网必须声明 `favicon.svg`（与站点品牌标识一致），保证浏览器标签栏 / 地址栏可见站点 Logo。
- **全站检索（纯前端）**：
  - 官网必须提供站内检索入口，覆盖渠道目录、FAQ、更新日志（含版本号）、路线图、教程与站内文档；索引全部来自站内 JS 数据文件，**禁止**引入第三方搜索服务或外域脚本。
  - 结果须标明类型与摘要，点击 / 回车直达并定位：文档打开站内阅读器、FAQ 展开对应条目、更新日志高亮对应版本、渠道自动过滤目录；支持键盘操作（`/` 或 `Ctrl / ⌘ K` 聚焦、方向键选择、`Esc` 关闭），并纳入 `scripts/site-check.mjs` 门禁。
- **快速上到顶 / 快速下到底**：
  - 官网必须在页面固定位置（如右下角悬浮）提供「回到顶部」与「直达底部」两个快捷按钮，全站任意位置一键到达页面首尾；点击平滑滚动，`prefers-reduced-motion: reduce` 时改为瞬时跳转，到达边界时按钮弱化显示。
  - 按钮须可键盘聚焦并带中英双语 `aria-label` / `title`（如「快速回到页面顶部」/「Quick jump back to top」），层级低于模态 / 阅读器弹层、不得遮挡移动端正文，移动端可仅显示图标，打印时隐藏，并纳入 `scripts/site-check.mjs` 门禁。
- **随发版自动同步**：
  - `docs/releases.js` 的版本、更新日期与 `changelog` 由零依赖脚本（如 `scripts/sync-releases.mjs`）从 `package.json` + `CHANGELOG.md` 生成；支持 `--check` 只校验不写入。
  - GitHub Pages 工作流必须在部署前运行 `npm run docs:sync` 与 `npm run site:check`，并在 `paths` 中包含 `package.json`、`CHANGELOG.md`、`ROADMAP.md`、`README*.md`、`TUTORIAL.md`、`FAQ.md`、`LICENSE`、同步脚本与门禁脚本，确保只改版本号或更新日志也能触发部署。
  - 仓库根 `package.json` 提供 `docs:sync` / `docs:check` 脚本；更新日志条目允许行内 `` `code` `` 与 `**bold**`，官网渲染须转义后安全呈现。
- **官网互动演示（如 3D 热敏算力小票）必须复用主项目实现，禁止官网另写一套近似版**：把主项目前端模块（如 `plugins/magpie-hud/webapp/shared/receipt-webgl.mjs` 及其依赖闭包）通过零依赖同步脚本（如 `scripts/sync-receipt.mjs`）**逐字复制**到 `docs/` 下再以 ES module 加载，保留原有渲染、物理、双主题、缩放、复制 / 保存 / 打印逻辑；演示数据可单独构造但须在页面注明是演示数据。官网样式须把主项目组件所需的 CSS 变量与类名收敛在独立作用域（如 `.receipt-embed`）并映射官网深浅主题，不污染官网自身样式；主项目模块变更时 Pages 工作流应自动同步并部署。
- **自动化门禁**：`scripts/site-check.mjs` 至少校验文档数据与源 Markdown 逐字一致、`releases.js` 与 `CHANGELOG.md` 一致、互动演示模块与主项目逐字一致、文档中心 / 留言 / 统计 / 演示章节的 DOM id 与导航链接齐全、无外域脚本、Pages 工作流含同步与门禁步骤。

---

## 13. 发版部署：CI-First 防线与 GitHub Pages + Cloudflare 双托管

- **CI-First 发版顺序**：`scripts/release.mjs` 必须先在本地做轻量打包与包体 / 白名单预检（早失败），再推分支与 Tag 触发 GitHub Actions 云端构建；`split` / `github` 模式默认开启 `waitCi`，缺少 `gh` CLI 时拒绝盲发 npm（仅 `--no-wait-ci` 显式跳过）；云端绿灯后必须通过 `verifyGithubReleaseAssets` 拉取 Release 的 `SHA256SUMS.txt`，确认 `REQUIRED_RELEASE_ASSETS` 全部在列且可下载，缺项或 404 立即阻断 `npm publish`（仅 `--skip-release-verify` 作为应急开关）；发版结束清理临时 `dist/`（含演练）。
- **双托管一键部署脚本**：仓库根提供 `scripts/deploy-site.mjs`、`deploy-site.ps1`、`deploy-site.sh`（可选 `deploy-site.cmd`），支持 `--target github-pages|cloudflare|both`、`--dry-run`（零外部命令 / 零网络）、`--domain`（Cloudflare 主站自定义域名）、`--pages-domain`（GitHub Pages 镜像 `docs/CNAME`）、`--json`；无 `wrangler.toml` / `wrangler.jsonc` 时用 `cf` CLI，存在 Wrangler 配置时才用 `wrangler`；实发后对目标 URL 做 HTTPS 200 核验。双端部署时 `--domain` 与 `--pages-domain` 不得为同一域名。
- **双端联动入口**：`scripts/release-both.cmd` 调用 `deploy-site.mjs --target both`；`release-and-deploy.ps1` / `.cmd` 先按 CI-First 发版、失败即中止，再双端部署并核验。
- **Cloudflare Pages Actions 非跳过铁律**：`.github/workflows/deploy-cloudflare-pages.yml` 部署前运行 `docs:sync` 与 `site:check`；缺少 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 必须输出 `::error::` 并 `exit 1`，不得静默跳过或 `continue-on-error`；通过 `cloudflare/wrangler-action@v3` 执行 `pages deploy docs --project-name=<项目名>`，用仓库变量 `CLOUDFLARE_PAGES_DOMAIN` 经 Cloudflare Pages REST API 幂等绑定自定义域名（Wrangler 3.90 起不支持 `pages domain add`），并幂等创建指向 `<项目名>.pages.dev` 的 DNS CNAME（Proxy On / SSL `Full (strict)`），最后用 `curl` 确认目标 HTTPS 200。
- **双入口统一与防失联**：GitHub Pages 镜像与 Cloudflare Pages 自定义域名主站两个入口必须同时出现在四份 README、发版手册与官网页脚；域名与入口地址由单一数据源（如 `docs/site-links.js`）维护，官网页脚静态 HTML 保留可读 URL 兜底并由脚本按数据源覆盖，`site-check` 校验数据源、页脚标记与文档引用一致，任一托管方故障时另一入口仍可达。
- **Cloudflare Secrets 一键初始化**：`scripts/setup-secrets.mjs` / `setup-secrets.cmd` 必须支持从本机 Git Credential Manager（回退 `gh auth token`）校验 repo `admin` 权限、终端隐藏输入 Custom API Token、校验 Token 并获取 Account ID、用 PyNaCl `SealedBox` 加密两项 Secrets（`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`）写入仓库、触发部署工作流；`--dry-run` 完成 GitHub API、公钥获取与双项加密演练且零远端写入。
- **门禁与负向测试**：`scripts/site-check.mjs` 必须包含 `dual-deploy` 检查（校验部署脚本三通道 / 参数 / `cf`+`wrangler` / HTTPS 200、Secrets 脚本、Cloudflare 工作流、发版脚本 CI-First 顺序、`release.ps1` 开关、`package.json` 的 `deploy:github` / `deploy:cloudflare` / `deploy:both` / `deploy:dry` / `secrets:dry` 脚本）；`scripts/dual-deploy-gate.test.mjs` 等负向测试在删改任一契约时必须失败。
- **命令交付约定**：仓库文档与源码保持 `<project-root>` 占位符；向用户交付的一键发版 / 部署 / Secrets 初始化 / 巡检脚本命令，必须给出脚本真实、完整、可复制的绝对路径。

---

## 14. 赞助与商业推荐披露（Sponsorship & Disclosure）

开源项目要活下来，接受赞助是正常的；但不标注的商业推荐会消耗读者信任。以下规则让「接受赞助」和「说真话」并存。

- **必须披露**：任何带返佣 / 返点 / 分成 / 免费额度的链接，一律视为**商业推荐**，必须①在链接可见文案里写「赞助链接 / sponsored link」，②官网链接加 `rel="sponsored noopener noreferrer"` 与 `target="_blank"`，③紧随其后给出披露段落（是否影响用户付费价格、作者能拿到什么、作者看不到什么）。
- **不得伪装成正文结论**：赞助位不得出现在「性能对比 / 选型建议 / 评测结论」中当作客观推荐；不得写「我们测过，它最快」这类无法验证的结论；不得用赞助商替换或隐藏真实的负面评价。
- **独立章节 + 可关闭入口**：官网赞助内容放在独立章节（如 `#sponsor`，编号连续、进入导航与页脚），顶部赞助横幅必须①标明 `PARTNER` / `伙伴` 之类的身份标签，②可关闭且关闭状态写入 `localStorage`，③尊重 `prefers-reduced-motion`（不自动轮播），④不遮挡导航与首屏正文，⑤移动端可换行不溢出。
- **入选标准要公开**：官网赞助章节必须写明「我们怎么选伙伴」的判定条件（例如：自己长期使用、确实服务多 Agent / 多渠道人群、标注与可关闭），禁止只放 logo 与按钮。
- **文档侧推荐要克制**：四份 README（`README.md` / `README.en.md` / `.github/README.md` / `.github/README.zh-CN.md`）在「社区 / Community」区放**一条**赞助商推荐，包含：产品一句话定位、与本项目真实相关的使用场景、赞助链接标注、不增加用户费用的说明；禁止多图 banner、禁止「限时优惠」式话术、禁止把赞助商排在作者与许可证信息之前。
- **赞助商变更与撤下**：结束合作后必须在同一发版内撤下官网横幅、章节卡片与 README 推荐，不得留下失效返佣链接；`site-check` 校验上述锚点、`rel`、披露文案与关闭逻辑存在。
- **门禁与负向测试**：`scripts/site-check.mjs` 至少校验：`#sponsor` 章节与导航 / 页脚编号存在、赞助链接含 `rel="sponsored"`、披露文案与「如何选伙伴」三条存在、横幅含可关闭按钮与 `localStorage` 记忆、四份 README 均含赞助推荐与「赞助链接」字样；删改任一契约时负向测试必须失败。

---

## 版本历史

- **v2.10（2026-12-22）**：新增 §14「赞助与商业推荐披露」：商业推荐必须标注赞助链接与 `rel="sponsored"`、官网独立 `#sponsor` 章节 + 可关闭且记住关闭状态的顶部横幅 + 公开入选标准，四份 README 只放一条克制推荐并写明不增加用户费用，合作结束后须同版本撤下，全部纳入 `site-check` 门禁与负向测试。
- **v2.9（2026-12-21）**：§13 新增「双入口统一与防失联」：GitHub Pages 镜像与 Cloudflare Pages 自定义域名主站须同时展示在四份 README、发版手册与官网页脚，域名由 `docs/site-links.js` 单一数据源维护并纳入 `site-check`；同时修正 Cloudflare 自定义域名改用 REST API 绑定并自动创建 DNS CNAME。
- **v2.8（2026-12-19）**：`§1` 新增 `§1.1 多位开发者与贡献者展示（Contributors）`：当项目存在 ≥ 2 位开发者/贡献者时，三份 README 与静态官网「社区 / Community」章节均须展示贡献者列表，包含头像、名称与作者个人仓库/主页地址（官网只读拉取配本地静态兜底与头像降级，严禁伪造）。
- **v2.7（2026-12-18）**：新增 §13「发版部署：CI-First 防线与 GitHub Pages + Cloudflare 双托管」：`release.mjs` 先云端构建并核验 Release 资产再发 npm，`deploy-site.mjs` / `deploy-site.ps1` / `deploy-site.sh` / `scripts/release-both.cmd` 支持双端部署与自定义域名，`setup-secrets.mjs` 加密写入两项 Secrets，Cloudflare Actions 缺 Secrets 硬失败，并纳入 `scripts/site-check.mjs` 的 `dual-deploy` 门禁与负向自测。
- **v2.6（2026-12-18）**：§12 新增「快速上到顶 / 快速下到底」：官网在固定位置提供「回到顶部」与「直达底部」悬浮按钮，平滑滚动且兼容 `prefers-reduced-motion` 减动效、键盘可达、中英双语标签，到达边界弱化、移动端仅显图标、打印隐藏，并纳入 `scripts/site-check.mjs` 门禁。
- **v2.5（2026-12-16）**：§12 新增「全站检索（纯前端）」：官网提供站内检索入口，覆盖渠道目录、FAQ、更新日志（含版本号）、路线图、教程与站内文档，结果标明类型与摘要并支持键盘操作，禁止引入第三方搜索服务或外域脚本。
- **v2.5 增补（2026-12-16）**：§12 文档中心补充：各插件 `plugins/<id>/README.md` 纳入文档中心，插件卡片的 README 入口必须打开站内阅读器；文档卡片与按钮文案不得带 `↗` 等外链暗示，GitHub 原文件仅作阅读器内的「源文件 ↗」次级链接。
- **v2.5 增补（2026-12-16）**：§12 网站统计补充：GitHub API 不可用时回退 `docs/stats-snapshot.js`（带快照日期，由 `npm run stats:sync` 更新），无快照可用时数字才显示 `—`；官网必须声明 `favicon.svg`，保证标签栏 / 地址栏可见站点 Logo。
- **v2.4（2026-12-16）**：§12 新增「官网互动演示必须复用主项目实现」：`scripts/sync-receipt.mjs` 将 `plugins/magpie-hud/webapp/shared` 的 3D 热敏小票模块逐字同步到 `docs/receipt/`，官网 `#receipt` 章节直接以 ES module 挂载同一套 WebGL 小票，主项目模块变更自动触发 Pages 同步与部署。
- **v2.3（2026-12-15）**：新增 §12「文档站体验：在线预览、在线留言、网站统计与随发版自动同步」，约定 `docs/docs-data.js` + `docs/markdown.js` 站内文档中心、基于 GitHub Issues 的零后端留言板、无追踪站点统计、`scripts/sync-releases.mjs` 与 Pages 部署前同步门禁。
- **v2.2（2026-12-15）**：新增 §11「教程文档与常见问题（FAQ）」，要求仓库根双语 `TUTORIAL.md` / `FAQ.md`、官网 `#tutorial` / `#faq` 由 `docs/guides.js` 单一数据源驱动、README 与 CLI 入口同步，并纳入 `scripts/site-check.mjs` 门禁。
- **v2.1（2026-12-15）**：补齐正文缺失的 §9「更新路线图与版本更新说明」与 §10「交互式安装 / 更新 / 卸载体验」，把官网与仓库双同步、数据单一来源、品牌横幅、非 TTY 纯 JSON 契约与卸载二次确认写成可执行门禁。
- **v2.0（2026-12-15）**：协议基准升级到 Community License v2.0 / PolyForm Perimeter；把规范从记忆和各项目 README 收拢成独立文档。
- **v1.x（历史）**：基准为 Community License v1.0 / PolyForm Noncommercial 1.0.0 + Part II。该基准**已过时**；`docs/magpie-deck-v2-master-plan.md` 中一处引用仍写着 v1.0，仅作历史方案留档，不代表现行规范。
