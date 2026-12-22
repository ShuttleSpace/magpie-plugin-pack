# 鹊巢 / 鹊楼 部署、双轨发版与纯 GitHub 离线分发手册（`magpie-plugin-pack`）

> 适用版本：`v0.3.2` 及以上 · 双插件协同仓库：`magpie-nest`（27 渠道） + `magpie-hud`（桌面 HUD / WebApp / 7 个 MCP 工具）

本手册面向**终端部署用户**与**仓库维护者**，系统说明三种部署形态（在线 npm、纯 GitHub 离线整包、离线 `.tgz`）、**npm 浏览器一键授权直发 + GitHub Actions 云端四平台 Rust & 纯离线整包分发**架构、标准发版步骤、上线验收及实战故障排查。

---

## 1. 架构总览：双轨解耦 + 纯 GitHub 离线分发

为同时满足「**npmjs 在线秒级轻量更新**」与「**GitHub Releases 彻底断网开箱即用**」，自 `v0.3.1` 起仓库采用双轨 + 离线整包统一分发架构（`v0.3.2` 起增加发布门禁，见第 6 节）：

```text
                  ┌────────────────────────────────────────────────────────┐
                  │   维护者本机双击 .\release.cmd 或运行 .\release.ps1    │
                  └──────────────┬─────────────────────────┬───────────────┘
                                 │                         │
    轨道 A：npm 轻量轨（~10 秒）  │                         │  轨道 B：GitHub 云端 Rust + 离线整包轨
    （-Mode split / npm-only）   │                         │  （-Mode split / -Mode github）
                                 ▼                         ▼
             ┌──────────────────────────┐    ┌─────────────────────────────────────────┐
             │ 1. 全量单测 & 烟雾 & 检查 │    │ 1. git push origin main                 │
             │ 2. npm pack (< 1 MB)     │    │ 2. git tag hud-v<ver> & push tag        │
             │ 3. 跳转浏览器一键确认 2FA │    └────────────────────┬────────────────────┘
             │ 4. 发布至 npmjs.org       │                         │ 触发 hud-native.yml
             └───────────┬──────────────┘                         ▼
                         │                    ┌─────────────────────────────────────────┐
                         │                    │ GitHub Actions 4 平台并行编译 Rust      │
                         │                    │ + node scripts/pack-offline.mjs         │
                         │                    │   ├─ 4 平台开箱离线整包 (.zip / .tar.gz)│
                         │                    │   │  (内置 plugins + fzstd + 原生二进制)│
                         │                    │   ├─ 2 份离线 npm tarball (.tgz)        │
                         │                    │   ├─ 5 个单平台原生文件 (供在线按需下载) │
                         │                    │   └─ 统一 SHA256SUMS.txt                │
                         │                    └────────────────────┬────────────────────┘
                         ▼                                         ▼
           ┌───────────────────────────┐            ┌───────────────────────────────┐
           │    在线 npm 用户体验      │            │       纯 GitHub 离线用户体验   │
           │ 安装轻量 JS 后按需从       │            │ Release 下载对应平台整包压缩包 │
           │ Release 拉取单一二进制     │            │ 解压后运行 install.ps1 / .sh   │
           │ 存入 ~/.magpie-agents/bin │            │ 全程 0 联网、无需 npm/Rust 编译 │
           └───────────────────────────┘            └───────────────────────────────┘
```

### 各组件与分发边界

1. **轨道 A — npm 轻量轨（本机直发）**：
   - 仅打包纯 JS、WebApp 与 MCP 工具源码：`magpie-nest` 约 **279 KB**，`magpie-hud` 约 **402 KB**。
   - [`plugins/magpie-hud/tools/check/packaging.mjs`](../plugins/magpie-hud/tools/check/packaging.mjs) 与 [`scripts/release.mjs`](../scripts/release.mjs) 硬性校验 HUD tarball **小于 1 MB**，且禁止携带 `.exe` / `.dll` / `magpie-hud-native*`；同时会在临时目录独立解压执行 `import()` 自检。
2. **轨道 B — GitHub 云端 Rust + 纯离线整包轨（[`.github/workflows/hud-native.yml`](../.github/workflows/hud-native.yml) + [`scripts/pack-offline.mjs`](../scripts/pack-offline.mjs)）**：
   - 监听 `hud-v*` 标签推送（或手动 `workflow_dispatch`），云端并行编译 4 平台 Rust 原生桌面 HUD：
     - `windows-latest` (`x86_64-pc-windows-msvc`)：`cargo test` + `cargo build --release` → `magpie-hud-native.exe` + `WebView2Loader.dll`
     - `macos-15` (`aarch64-apple-darwin`)：`cargo test` + `cargo build --release` → `magpie-hud-native-darwin-arm64`
     - `macos-15` (`x86_64-apple-darwin`)：`cargo build --release` → `magpie-hud-native-darwin-x64`
     - `ubuntu-24.04` (`x86_64-unknown-linux-gnu`)：安装 GTK3 / WebKit2GTK 依赖后 `cargo test` + `cargo build --release` → `magpie-hud-native-linux-x64`
   - 汇总调用 [`scripts/pack-offline.mjs`](../scripts/pack-offline.mjs) 生成 4 平台离线整包、2 份离线 `.tgz` 与统一 `SHA256SUMS.txt`（共 **12 个 Release 资产**），并在独立临时环境跑通 `import()` 与 `resolveDesktopBinary()` 自检。
3. **运行时二进制解析优先级（[`plugins/magpie-hud/lib/desktop.mjs`](../plugins/magpie-hud/lib/desktop.mjs)）**：
   - **1)** 插件目录 `desktop-rust/`（**离线整包与本地开发命中此层，全程 0 联网**） → **2)** 用户缓存 `~/.magpie-agents/bin/v<ver>/`（在线 npm 安装自动拉取单一平台二进制并验证 SHA-256 原子落盘，彻底避免 `node_modules` 文件锁，可通过 `MAGPIE_AGENTS_HOME` 重定向） → **3)** 历史兜底 `desktop-native/`。
   - 若对应 `hud-v<ver>` 返回 404，自动回退查询最新 `hud-v*` Release；国内网络可配置 `MAGPIE_HUD_GITHUB_MIRROR` 加速下载。
4. **静态官网自动部署（[`.github/workflows/pages.yml`](../.github/workflows/pages.yml) 与 [`.github/workflows/deploy-cloudflare-pages.yml`](../.github/workflows/deploy-cloudflare-pages.yml)）**：
   - 推送 `main` 且改动 `docs/**` 时，自动部署 GitHub Pages 文档站点（含本手册与官网前端页面）；同一批改动也会触发 Cloudflare Pages 直接部署（含自定义域名绑定）。
   - 双托管脚本、CI-First 发版防线与自定义域名配置见第 8 节。

---

## 2. 界面预览与功能验收（v0.3.3 实机截图）

发版验收不能只看命令退出码。请对照下表逐个点开面板七个视图与三种 HUD 形态，确认**渲染、数据、交互**三者都正常。

### 2.1 桌面 HUD 四种形态

| 形态 | 截图 | 验收要点 |
| --- | --- | --- |
| 顶部横条 `bar` / `notch` | ![顶部 HUD 胶囊](assets/hud-bar.png) | 品牌球 + Agent 胶囊 + 24h 用量 + 最紧额度环卡 + 折叠箭头齐全；切横/竖时宽度自适应不抖动 |
| 侧边竖条 `dock`（贴左/右边缘自动切换） | ![侧边竖条 dock](assets/hud-dock-vertical.png) | 竖排 Agent 圆环带在线小圆点、用量与额度卡上下堆叠、底部收起与折叠按钮可点；拖离边缘自动恢复横条 |

> `dock` 是「拖贴屏幕左/右缘或上角」自动进入的形态（`edgeAutoOrient`）。验收时请真的拖一次：靠近边缘应磁吸并原子缩放，拖回中央恢复横条，中途不应闪白或跳位。

### 2.2 完整指挥台七个视图

| 视图 | 截图 | 验收要点 |
| --- | --- | --- |
| **总览 / 会话** `#focus=agents` | ![指挥台会话视图](assets/hud-panel-sessions.png) | 左侧 7 项导航全部渲染、状态显示「N 个会话」、活跃/待处理/刚完成分色、TOKEN 计量四格有值 |
| **额度** `#focus=usage` | ![额度视图](assets/view-quotas.jpg) | 高危预警条列出「剩 0%」窗口并给出可切换备用渠道；Magpie 实时 429 限流/爆额记录；Agent 原生订阅额度（Claude Code 无套餐、Codex free 剩余 0% 20 天后重置）；29 个账号「仅看在用 / 展开全部」可切 |
| **用量与性能** | ![用量与性能视图](assets/view-usage.png) | 双口径横幅（全本机总计 / Magpie 网关口径）显式声明当前口径；总 Token、折算费用、缓存命中率、网关性能脉搏（P95 延迟、错误率）四张卡；Token 时序分布柱图 + hover 明细；按 Engine / Provider 汇总 |
| **情报雷达** | ![情报雷达视图](assets/view-intel-radar.png) | 「重置对比 / 热点与日报 / Token 羊毛 / 数据源健康」四个页签；每个厂商卡区分「待生效预告」与「最近确认重置（确认帖时间，不是重置时刻）」；多源交叉核验徽章（一致 / 单源孤证 / 官网 minor）；页脚标注巡检时间 |
| **设置**（8 组） | ![设置 · 桌宠皮肤](assets/settings-pet-skins.jpg) | 顶部 TOC 八组可跳转；桌宠区可切三套皮肤（赛博灵鹊 / 水墨团鹊 / 极简星灵）、可切「空闲 / 工作中 / 待审批 / 摸头开心 / 打盹」情绪预览；「归位右下角」与「浏览器预览小鹊」可用 |

### 2.3 3D 热敏算力小票

![3D 热敏算力小票](assets/receipt-thermal.jpg)

验收要点（这是最容易「数字对不上」的界面，请逐行核对）：

- **双口径核对**：`当前：Magpie 网关` 与 `对照：Magpie 网关账簿` 两行的 Token / 次数 / 延迟应一致；不一致时应显式提示，而不是静默取其一。
- **口径声明**：头部写明 `24H · Magpie 网关严格口径`，与「用量与性能」页当前选择一致。
- **Engine 消耗明细**：每个 Engine 一行，Token 与估算费用并列。
- **TOP 模型明细**：取当前口径下消耗最大的模型，列出 Token 数。
- **Magpie 额度与 429 健康**：账号总数、状态分布（正常 / tight / 429）、最紧渠道与备用渠道、Agent 原生订阅在线数。
- **输入 / 输出 / 缓存命中读**：三者之和应等于总 Token；缓存命中率单独给百分比。
- **CACHE SAVED 缓存省钱**：给出折算金额（负数表示省下的钱），与「用量与性能」页的「缓存读已省」一致。
- **TOTAL (24h)**：Token 与费用；有 429 时底部打 `[ 1 RATE LIMITED ]` 标记。

### 2.4 与宿主 Magpie 共存

| 场景 | 截图 | 验收要点 |
| --- | --- | --- |
| HUD 悬浮在宿主窗口之上 | ![HUD 与 Magpie 同屏](assets/hud-in-chat.jpg) | HUD 不被遮住、可拖动、双击展开抽屉；桌宠「小鹊」独立于 HUD 可单拖 |
| Magpie「插件 → 供应商」渠道列表 | ![Magpie 渠道页](assets/magpie-channels.jpg) | `nest-*` 27 个渠道独立列出、不与社区插件冲突、来源显示为本地目录 `plugins/magpie-nest` |

> 若你的界面与上表不符（导航 0 项、状态一直「连接中…」、空白页、HUD 与桌宠都不出现），请直接跳第 7 节「故障排查」的第 0 条，那里按装法（npm 市场 vs 本地目录）分别给了判据与命令。

---

## 3. 终端部署与离线安装（面向使用方 / 内网环境）

### 3.1 三平台桌面 HUD 能力一览

| 平台 | 桌面 HUD | 页面 / 7 个 MCP 工具 | 说明 |
| --- | --- | --- | --- |
| Windows 10/11 x64 | ✅ 全功能 | ✅ | 含托盘、点击穿透、松手瞬时磁吸、单实例前置窗口 |
| macOS 12+（Apple Silicon / Intel） | ✅ 可用 | ✅ | 无边框透明、四形态、桌宠、托盘、点击穿透；无「第二实例前置窗口」，磁吸退回 220ms 轮询 |
| Linux x64 | ✅ 可用 | ✅ | 需系统已装 `libwebkit2gtk-4.1` 与 GTK3；无托盘、无点击穿透 |

完整能力对照（含每项 ❌/⏳ 的具体原因）见
[plugins/magpie-hud/README.md 的平台支持矩阵](../plugins/magpie-hud/README.md#平台支持矩阵)。

### 3.2 三种安装形态

| 部署方式 | 适用场景 | 网络要求 | 安装入口 |
| --- | --- | --- | --- |
| **GitHub 离线整包**（推荐内网/零配置） | 隔离网络、无 npm 环境、开箱即用 | **彻底 0 联网** | 下载对应系统 `.zip` / `.tar.gz`，解压运行 `install.ps1` / `install.sh` |
| **npmjs 在线轻量安装** | 常联网环境、支持 Magpie 自动更新 | 需访问 npmjs + GitHub（可设镜像） | `magpie plugin add magpie-nest` / `magpie plugin add magpie-hud` |
| **离线 `.tgz` 导入** | 内网已有 Node/npm 私服或缓存 | 解压导入零外网 | `npm install ./magpie-nest-<ver>.tgz ./magpie-hud-<ver>.tgz` |

### 方式一：纯 GitHub 离线整包安装（零联网、内置 `fzstd` 与原生 HUD）

1. 前往 [GitHub Releases](https://github.com/hongmaple0820/magpie-plugin-pack/releases) 下载当前系统压缩包及 `SHA256SUMS.txt`：
   - Windows x64：`magpie-plugin-pack-v<ver>-win32-x64.zip`
   - macOS Apple Silicon：`magpie-plugin-pack-v<ver>-darwin-arm64.tar.gz`
   - macOS Intel x64：`magpie-plugin-pack-v<ver>-darwin-x64.tar.gz`
   - Linux x64：`magpie-plugin-pack-v<ver>-linux-x64.tar.gz`
2. （可选但推荐）校验完整性：
   ```powershell
   # Windows PowerShell
   Get-FileHash .\magpie-plugin-pack-v<ver>-win32-x64.zip -Algorithm SHA256
   ```
   ```sh
   # macOS / Linux
   sha256sum -c --ignore-missing SHA256SUMS.txt
   ```
3. 解压后运行一键安装脚本（或在 Magpie 桌面端「插件 → 添加插件」依次添加解压目录下的 `plugins/magpie-nest` 与 `plugins/magpie-hud`）：
   ```powershell
   # Windows
   powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
   ```
   ```sh
   # macOS / Linux
   chmod +x ./install.sh ./uninstall.sh && ./install.sh
   ```
4. 日常体检、无锁更新与安全卸载：
   ```powershell
   .\install.ps1 -Action status
   .\install.ps1 -Action update
   .\uninstall.ps1                    # 默认保留个人设置；加 -PurgeData 一并清除
   ```

### 方式二：npmjs 在线安装与国内加速

```powershell
magpie plugin add magpie-nest
magpie plugin add magpie-hud
```

若首次启动 `magpie-hud` 拉取 GitHub 原生二进制较慢，可配置下载镜像前缀（以 `/` 结尾）：

```powershell
$env:MAGPIE_HUD_GITHUB_MIRROR = "https://ghfast.top/"
```

### 方式二之补充：macOS 与 Linux 的桌面 HUD

桌面 HUD **三平台都发布**，由 GitHub Actions 云端编译（`.github/workflows/hud-native.yml` 的 4 个矩阵任务）：

| 平台 | Release 里的原生文件 | 说明 |
| --- | --- | --- |
| Windows 10/11 x64 | `magpie-hud-native.exe` + `WebView2Loader.dll` | WebView2 运行时 |
| macOS Apple Silicon（M1–M4） | `magpie-hud-native-darwin-arm64` | 系统 WKWebView，无额外运行时 |
| macOS Intel x64 | `magpie-hud-native-darwin-x64` | 同上 |
| Linux x64 | `magpie-hud-native-linux-x64` | 需系统已装 `libwebkit2gtk-4.1` 与 GTK3 |

macOS 上安装（两种方式都可用）：

```sh
# A. 离线整包（推荐，包内已带对应架构的二进制）
tar -xzf magpie-plugin-pack-v<ver>-darwin-arm64.tar.gz   # Intel 用 -darwin-x64
cd magpie-plugin-pack-v<ver>-darwin-arm64
chmod +x ./install.sh ./uninstall.sh && ./install.sh
```

```powershell
# B. npm 在线（首次启动会按 process.arch 自动拉对应架构的二进制，校验 SHA-256 后 chmod 755）
magpie plugin add magpie-hud
```

macOS 首次运行可能被 Gatekeeper 拦：

```sh
xattr -dr com.apple.quarantine ~/.magpie-agents/bin/v<ver>/magpie-hud-native-darwin-arm64
```

各平台能力差异（Linux 无托盘/点击穿透、macOS 无「第二实例前置窗口」等）见
[plugins/magpie-hud/README.md 的平台支持矩阵](../plugins/magpie-hud/README.md#平台支持矩阵)。

### 方式三：本地目录直接加载（开发者 / 本仓库调试）

把 `plugins/magpie-nest` 与 `plugins/magpie-hud` 直接挂进 Magpie（`plugins.json` 里 spec 形如 `e:\...\plugins\magpie-hud`）时请注意：

- **静态资源是按请求实时读盘的**（服务端对 `webapp/**` 一律 `readFileSync` + `Cache-Control: no-store`），所以改完前端文件**只需在面板里刷新一次**（或重开插件页），不必重启 Magpie。
- **改完 `lib/**` 或 `index.mjs` 必须重载插件**（Magpie「插件 → 已安装」里重载，或重启 Magpie），因为 Node 侧模块已在宿主进程内加载。
- 想确认当前到底是哪份代码在跑，直接问服务：

  ```powershell
  Invoke-WebRequest http://127.0.0.1:3477/api/lifecycle -UseBasicParsing | Select-Object -ExpandProperty Content
  ```

  返回里的 `install.mode` 会是 `local-git` / `local-dir`，`install.dir` 就是实际的插件路径。

---

## 4. 维护者发版前置条件与账号授权

| 检查项 | 要求与校验命令 |
| --- | --- |
| Node.js | `>= 22.0.0`（`node -v`） |
| Git 远端推送权限 | 具备 `hongmaple0820/magpie-plugin-pack` 仓库 `main` 分支与 Tag 推送权限（`git ls-remote origin refs/heads/main`） |
| npmjs 官方源授权 | **必须显式指定 `--registry=https://registry.npmjs.org/`** 绕开国内只读镜像（如 `npmmirror.com`） |
| GitHub CLI（可选） | 已安装 `gh` 并拥有 `repo`、`workflow` 权限（`gh auth status`），用于 `--wait-ci` 或验收 Release 产物 |

### 强制校验 / 登录 npmjs 官方源

由于国内开发者本机全局 `registry` 常设为淘宝镜像（`https://registry.npmmirror.com`），而镜像站**只读不可写**，请始终显式指定官方源（[`scripts/release.mjs`](../scripts/release.mjs) 已默认强制注入 `--registry=https://registry.npmjs.org/`）：

```powershell
# 查看当前 npmjs 登录账号
npm whoami --registry=https://registry.npmjs.org/

# 如未登录或 token 过期，使用浏览器 Web 授权登录
npm login --auth-type=web --registry=https://registry.npmjs.org/
```

### 校验 GitHub CLI 登录态

```powershell
gh auth status
```

确认输出包含 `Logged in to github.com` 且 scopes 含 `repo` 与 `workflow`。

---

## 5. 维护者发版操作指南

根目录已封装跨平台统一入口，底层全部调用 [`scripts/release.mjs`](../scripts/release.mjs)：
- Windows 鼠标双击一键发版：**[`release.cmd`](../release.cmd)**
- Windows PowerShell：`.\release.ps1`
- macOS / Linux / Git Bash：`./release.sh`（或 `npm run release` / `node scripts/release.mjs`）

### 发版模式与常用参数速查

| 参数 / 模式 | 说明 |
| --- | --- |
| 默认（`-Mode split` / `--mode split`） | **推荐**：全量单测 & 契约检查 → 轻量打包并在浏览器一键确认发布 npm → 推 `main` 与 `hud-v<ver>` 标签交 GitHub 云端编发 Rust 与 4 平台离线整包（别名 `ci`） |
| `-Mode github` / `--mode github` | **纯 GitHub 离线分发（不发 npm）**：跑全测后推送 `main` & `hud-v<ver>` 标签，由 GitHub 云端产出 4 平台离线整包 + `.tgz` + 二进制（别名 `github-only`、`rust-only`） |
| `-Mode npm-only` / `--mode npm-only` | 仅在本地检验、打包并跳转浏览器授权发 npm，不推 Git / 不打标签（别名 `local`） |
| `-Mode pack` / `--mode pack` | **纯演练打包**：跑全测与契约检查并输出 `dist/*.tgz`（不删除 `dist/`），不推 Git、不发 npm |
| `-Target all \| hud \| nest` | 控制发布目标（默认 `all` 同时发布两插件） |
| `-Version <x.y.z>` | 自动同步 4 处版本号（根 `package.json`、两插件 `package.json`、`Cargo.toml`）并刷新 `package-lock.json` |
| `-WaitCi` / `--wait-ci` | 推送标签后阻塞等待 GitHub Actions `hud-native.yml` 编译与离线打包完成并校验退出码 |
| `-BuildRust` / `--build-rust` | 在本地额外运行 Windows `cargo test`、`cargo build --release` 与 `--selftest-chrome`（默认跳过） |
| `-DryRun` / `--dry-run` | 完整走完测试与打包流程，但不执行 `npm publish` 与 `git push` / `git tag` |
| `-KeepDist` / `--keep-dist` | 保留临时 `dist/` 目录（默认在 `split` / `npm-only` 发布完成后自动清理） |
| `-Otp <6位数字>` / `--otp <code6>` | 非交互环境传入 2FA 动态码；在本机真实终端运行 `.\release.cmd` / `.\release.ps1` 留空即可自动跳转浏览器确认 |
| `-SkipTests` / `-SkipGit` / `-AllowDirty` | 跳过测试 / 跳过 Git 推送 / 允许工作区存在未提交改动（仅紧急补发使用） |

### 四类典型发版场景命令

> 在仓库根目录运行以下任一命令（Windows 也可传 `<仓库路径>\release.ps1` 跨目录直接执行）。

#### 场景 A：一键完整双轨发版（你只需在弹出浏览器点确认）

```powershell
# Windows：双击 release.cmd，或执行：
powershell -NoProfile -ExecutionPolicy Bypass -File .\release.ps1
```
```sh
# macOS / Linux
./release.sh --mode split
```

#### 场景 B：纯 GitHub 离线分发（彻底不碰 npmjs）

```powershell
.\release.ps1 -Mode github
# 等价 npm 脚本: npm run release:github
```
```sh
./release.sh --mode github
```

#### 场景 C：升级新版本号后发版（例如升级至 `0.3.2`）

```powershell
# 1. 先更新 plugins/magpie-hud/CHANGELOG.md，再同步 4 处版本号 + lockfile 并本地验包
.\release.ps1 -Mode pack -Version 0.3.2
git add -A
git commit -m "chore(release): bump version to 0.3.2"

# 2. 执行完整双轨发版（推送前务必保证工作区干净）
.\release.ps1 -Mode split
```

#### 场景 D：仅 JS/WebApp 热修补发 npm（不重复编发 Rust 与离线整包）

> 当仅修改 JS/WebApp 且版本未变或允许 `lib/desktop.mjs` 回退到最新可用 `hud-v*` Release 二进制时使用：

```powershell
.\release.ps1 -Mode npm-only -SkipTests
```

---

## 6. 发版前检查清单 & 发版后验收

### 发版前检查清单

- [ ] **版本号四处统一**：根 `package.json`、`plugins/magpie-hud/package.json`、`plugins/magpie-nest/package.json`、`plugins/magpie-hud/desktop-rust/Cargo.toml` 版本一致（`validateVersionSync` 自动校验）。
- [ ] **锁文件同步**：`package-lock.json` 与子包一致，无缺包冲突（`npm ci` 可干净通过）。
- [ ] **更新日志与文档到位**：`plugins/magpie-hud/CHANGELOG.md`（及渠道 README）已记录本版本变更。
- [ ] **全量测试与契约校验通过**：
  - `node --test scripts/release.test.mjs`（发版工具与离线整包构建、SHA-256、独立加载自检）
  - `npm test`（`magpie-hud` + `magpie-nest` 全套单测）
  - `npm run smoke:nest`（27 渠道离线巡检）
  - `npm --workspace=plugins/magpie-hud run check`（`honesty.mjs` 诚实性检查 + `packaging.mjs` 轻量包检验 **与两项发布门禁**：包内每个前端脚本 `node --check`、页面不得含根绝对资源路径）
- [ ] **`0.3.1` 的教训已内建**：任何前端模块语法错误或根绝对路径都会让面板整片空白，`packaging.mjs` 现在会让发版直接失败（`✓ 包内前端脚本全部通过语法解析`、`✓ 页面资源路径均为相对路径`）。
- [ ] **协议文件为 v2.0 且三份哈希一致**（《Magpie Plugin Pack 社区许可协议 v2.0》＝ PolyForm Perimeter License 1.0.1 + 附加条款，制品免费 / 源码商用付费）：
  ```bash
  head -1 LICENSE        # 应为 # Magpie Plugin Pack Community License v2.0
  grep -c "Community License v2.0" LICENSE
  sha256sum LICENSE plugins/magpie-nest/LICENSE plugins/magpie-hud/LICENSE   # 三行哈希必须完全相同
  ```
  子包 `LICENSE` 是根 `LICENSE` 的逐字拷贝（发版脚本会把子包 `LICENSE` 打进 npm 包与离线整包），改协议必须三份一起替换，只改一份会导致 npm 包内的授权条款与仓库不一致。
- [ ] **Git 工作区干净**：`git status --short` 无未提交改动或测试残留标记（测试可能留下 `plugins/magpie-hud/.magpie-hud-native.exe.failed`，删掉即可）。

### 发版后上线验收

1. **验证 npmjs 仓库已生效**：
   - `https://registry.npmjs.org/magpie-nest/<ver>` 返回 HTTP `200`
   - `https://registry.npmjs.org/magpie-hud/<ver>` 返回 HTTP `200`
   - 命令行核验：`npm view magpie-hud version --registry=https://registry.npmjs.org/`
2. **验证 GitHub Actions 工作流全绿**：
   ```powershell
   gh run list --limit 6
   ```
   重点核查：
   - `hud-native.yml`（Tag `hud-v<ver>`）：4 个 `build` 任务（`windows-latest`、`macos-15 arm64`、`macos-15 x64`、`ubuntu-24.04`）与 `release` 任务全部 `success`。
   - `test.yml`（Branch `main` & Tag）：Ubuntu + Windows 全量单测全部 `success`。
   - `pages.yml`（若改动了 `docs/`）：官网静态站点部署 `success`。
3. **验证 GitHub Release 产物完整**：
   ```powershell
   gh release view hud-v<ver>
   ```
   确认包含以下 **12 个资产** 且 `SHA256SUMS.txt` 与实际文件完全匹配：
   - **4 平台开箱离线整包**：`magpie-plugin-pack-v<ver>-win32-x64.zip`、`magpie-plugin-pack-v<ver>-darwin-arm64.tar.gz`、`magpie-plugin-pack-v<ver>-darwin-x64.tar.gz`、`magpie-plugin-pack-v<ver>-linux-x64.tar.gz`
   - **2 份离线 `.tgz`**：`magpie-nest-<ver>.tgz`、`magpie-hud-<ver>.tgz`
   - **5 个在线按需拉取原生文件**：`magpie-hud-native.exe`、`WebView2Loader.dll`、`magpie-hud-native-darwin-arm64`、`magpie-hud-native-darwin-x64`、`magpie-hud-native-linux-x64`
   - **校验清单**：`SHA256SUMS.txt`
4. **对照第 2 节界面表逐个点开验收**（这一条比看退出码更重要）：
   - 七视图导航齐全、面板状态显示「N 个会话」而非「连接中…」；
   - 三种 HUD 形态（bar / notch / dock）都能切换并拖拽磁吸；
   - 热敏小票的双口径两行数字一致、`TOTAL` 与「用量与性能」页对得上；
   - 桌宠能看到且能切换皮肤与情绪预览。
5. **临时 `dist/` 目录确认**：
   `split` / `npm-only` 成功后脚本默认自动清理 `dist/`；仅 `pack` 模式或传入 `-KeepDist` 时保留。

---

## 7. 实战故障排查、补发与回滚

### 0) 从市场装完：页面空白 + 没有 HUD + 也没有报错

这是**最常见的一条用户报障**，`0.3.2` 之前的版本必然出现。判据很简单：`magpie plugin ls` 里看到 `magpie-hud@0.3.1`（或更早）就是它。

**为什么会这样（三段因果，缺一不可解释）**

1. `0.3.1` 的 npm 包里 `webapp/app/view-settings.mjs` 在同一函数作用域里用 `const` 声明了两次 `modeSeg`
   （实测 `node --check` 直接报 `SyntaxError: Identifier 'modeSeg' has already been declared`）。
   因为 `webapp/app/main.mjs` 静态 `import` 它，**一个模块语法错误会让整条模块图加载失败** ——
   于是 `/app.js` 从未执行：导航 0 项、正文空白。
2. 同一版的三张 HTML 用的是根绝对路径（`/app.css`、`/shared/tokens.css`、`/app.js`）。
   直连 `127.0.0.1:3477` 能过，但 Magpie 网页端会把页面反代到
   `/_magpie/plugin/<token>/_magpie/service/`，此时 `/app.css` 打到 Magpie 自己的 GUI 上 **404**，样式与脚本全丢。
3. **为什么「没有任何报错」**：HTML 本身 200、服务在跑、插件也「装上了」，失败全部发生在浏览器内的
   JS 模块解析阶段。宿主那边看不到异常，用户也没打开 F12 —— 于是只剩一片空白。
   同时 `index.mjs` 里「起服务成功才拉起桌面 HUD」的分支也因为前端不可用而无从验证，观感就像「HUD 没装成功」。

**处理（按你的装法二选一）**

```powershell
# 先确认装法与版本
& 'E:\Program Files\magpie\magpie.com' plugin ls | Select-String 'magpie-hud' -Context 0,2
```

- **市场/ npm 装法（版本 < 0.3.2）**：升级即可。`0.3.2` 已修好上面三件事：

  ```powershell
  & 'E:\Program Files\magpie\magpie.com' plugin update magpie-hud
  # 或者用 GitHub 离线整包（零联网）：
  #   https://github.com/hongmaple0820/magpie-plugin-pack/releases/tag/hud-v0.3.2
  #   解压后在该目录执行 .\install.ps1
  ```

- **本地目录装法**：`webapp/**` 刷新页面即生效，`lib/**` 需在「插件 → 已安装」重载。
  用下面这条确认当前跑的到底是哪份代码：

  ```powershell
  (Invoke-WebRequest http://127.0.0.1:3477/api/lifecycle -UseBasicParsing).Content | ConvertFrom-Json |
    Select-Object version, @{n='mode';e={$_.install.mode}}, @{n='dir';e={$_.install.dir}}
  ```

**`0.3.2` 起的新护栏（重要）**

- `webapp/boot-guard.js`：一个**普通脚本**（不是 module，因此不会被别的模块语法错误带死），
  它监听 `error` / `unhandledrejection`，并在 6 秒内页面仍未渲染时，直接在页面顶部画出
  「鹊楼页面没能加载起来 + 原因 + 升级指引」。这类故障从此**不再静默**。
- `packaging.mjs` 三项门禁：包内每个前端脚本逐个 `node --check`、页面不得含根绝对资源路径、
  `app.html` 必须带启动守卫 —— 任何一项不过，发版直接失败。
- `test/webapp-assets.test.mjs`：守卫必须排 `app.js` 之前、必须是普通脚本、必须挂在静态白名单里。

**确认是「前端没起来」还是「HUD 没起来」**

```powershell
# 页面服务本身是否活着（能返回 200 就说明 Node 侧没问题）
Invoke-WebRequest http://127.0.0.1:3477/app.html -UseBasicParsing | Select-Object StatusCode
# 桌面 HUD 的真实状态
(Invoke-WebRequest http://127.0.0.1:3477/api/desktop -UseBasicParsing).Content | ConvertFrom-Json |
  Select-Object binary, source, started, alive, reason, failMark
```

- `/app.html` 返回 200 但页面空白 → 纯前端问题，就是本节开头那三段；
- `/app.html` 连不上 → 看 Magpie 日志：`Select-String -Path "$env:LOCALAPPDATA\magpie\logs\app.log" -Pattern "didn't load|page service"`；
- 页面正常但 HUD 不出现 → `binary: null` 看 `reason`（离线模式 / 未下载），`failMark` 非空则点设置页「重试」。

### 0.1) 页面正常，但 HUD / 桌宠完全不出现

```powershell
# 插件侧怎么看这个二进制：来源、是否在跑、失败标记
(Invoke-WebRequest http://127.0.0.1:3477/api/desktop -UseBasicParsing).Content | ConvertFrom-Json |
  Select-Object binary, source, started, pid, alive, reason, failMark
```

- `binary: null` + `reason: 离线模式未下载桌面引擎` → 设置了 `MAGPIE_HUD_OFFLINE=1` / `MAGPIE_HUD_INTEL_OFFLINE=1`，去掉即可；
- `binary: null` 且 `download.state: idle` → 本机既无 `desktop-rust/` 二进制也不在缓存里，打开设置页第 1 节「下载并启用桌面 HUD」；
- `failMark` 非空 → 上一次启动崩了，删掉插件目录旁 `.<binName>.failed` 后点「重试」；
- `started: true, alive: true` 但看不到窗口 → 窗口可能在副屏/屏幕外，用设置页「屏幕停靠位置」归位，或 `taskkill` 该 pid 后重新拉起；
- 若二进制以 `exit 1` 退出且 stderr 写 `WebView2 初始化失败` → 本机 WebView2 运行时异常（`Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'` 可查版本）；重装 WebView2 Runtime 后重试。

### 0.3) 点「下载并启用桌面 HUD」报 `Failed to fetch`

判据：设置页第 1 节状态显示「引擎下载失败」/ 前端只弹一句 `Failed to fetch`，控制台 Network 里那条 `POST /api/desktop` 是 **failed / canceled**。

**原因**：`0.3.3` 之前的实现把整个下载**压在同一个 HTTP 请求里**——`/api/desktop` 的 `download` 动作要 `await` 完 GitHub Releases 才回包。单个文件 fetch 超时 45 秒，Windows 还要多下 `WebView2Loader.dll`，而 Magpie 的反代与浏览器自身会先断开连接，页面于是只拿到一句没有任何上下文的 `Failed to fetch`（既没有进度，也没有真实错误）。

**`0.3.4` 起已改成异步**：服务端立刻返回 `202 {accepted:true, download:{state:"downloading"}}`，下载在后台跑；页面用 `pollDesktopDownload()` 每 1.5 秒读一次 `GET /api/desktop` 的 `download.state`（`downloading → ready / error / offline`），并通过 SSE 的 `desktop` 事件收尾。实测响应时间从「几十秒」降到 **84 ms**。

自查命令（服务活着时）：

```powershell
# 1) 点按钮后应当立刻返回 202，而不是挂几十秒
Measure-Command { Invoke-WebRequest http://127.0.0.1:3477/api/desktop -Method POST `
  -Headers @{origin='null'} -ContentType 'application/json' `
  -Body '{"action":"download"}' -UseBasicParsing } | Select-Object TotalMilliseconds

# 2) 随后轮询进度
(Invoke-WebRequest http://127.0.0.1:3477/api/desktop -UseBasicParsing).Content |
  ConvertFrom-Json | Select-Object binary, @{n='dl';e={$_.download.state}}, @{n='err';e={$_.download.error}}
```

- `dl` 卡在 `error` 且 `err` 含 `HTTP 403/404` → Release 里没有该平台资产，或 `hud-v<ver>` 尚未发布；
- `err` 含 `fetch failed` / 超时 → 网络到 GitHub 不通，设 `MAGPIE_HUD_GITHUB_MIRROR`（如 `https://ghfast.top/`）后重试；
- `err` 含 `SHA-256 校验失败` → 下载被代理篡改或中间页污染，换镜像重试；
- `dl` 已是 `ready` 但 `binary` 为空 → 看 `~/.magpie-agents/bin/v<ver>/` 是否有文件，以及 `MAGPIE_AGENTS_HOME` 是否被改过。

### 0.2) Magpie 日志里写 `the plugin's load didn't finish in 20s`

宿主重启后旧 host 进程仍占着 `127.0.0.1:3477`，而旧版 `startPageService` 会硬等 12 次退避（≈8.6 秒），叠在 `bridgeEngine` 上就把 20 秒装载预算顶爆 —— 插件被判加载失败，HUD 也随之不拉起。`0.3.2` 已改成「先用 `/api/lifecycle` 的独有形状做身份探测，是自家服务就直接复用（实测 0.3 秒）」；被外人占用时只做 ≤1 秒的短退避并如实报错。

```powershell
Select-String -Path "$env:LOCALAPPDATA\magpie\logs\app.log" -Pattern "didn't load|page service|EADDRINUSE" | Select-Object -Last 10
```

### 1) 非交互终端执行 `npm publish` 报 `EOTP` 且 URL 被打码 `https://www.npmjs.com/auth/cli/***`

- **原因**：npm CLI 在 `!process.stdin.isTTY || !process.stdout.isTTY` 时不会等待浏览器 WebAuth 确认，而是直接抛出 `EOTP` 并将 URL 中的 authId 脱敏显示为 `***`。
- **处理**：在本机真实交互终端双击 [`release.cmd`](../release.cmd) 或运行 `.\release.ps1`（终端提示时按一次回车即会打开真实授权网页）；如必须在自动化/非交互环境执行，请传 `-Otp <6位TOTP码>`，或在 [npmjs Token 页面](https://www.npmjs.com/settings/hongmaple0820/tokens) 使用勾选 **Bypass two-factor authentication** 的 Granular Access Token。
- **幂等续发**：`scripts/release.mjs` 会先查询目标版本是否已在 npmjs 返回 `200`，若 `magpie-nest` 已发完而 `magpie-hud` 中断，重跑时会自动跳过已发布包只补发剩余包。

### 2) `npm publish` 报 `401 Unauthorized` / `403` / 推到了国内镜像

- **原因**：全局 `npm config get registry` 指向只读镜像（如 `https://registry.npmmirror.com`）。
- **处理**：使用 `.\release.ps1` 会强制注入 `--registry=https://registry.npmjs.org/`；如账号凭证过期，重新执行：
  ```powershell
  npm login --auth-type=web --registry=https://registry.npmjs.org/
  ```

### 3) GitHub Actions Job 无日志直接 `cancelled`（如 `The configuration 'macos-14-...' is not supported`）

- **原因**：GitHub 周期性下线旧版托管 Runner 镜像（如 `macos-14` 已于 2026-11 退役），会导致对应矩阵任务刚入队即被平台取消且无 step 日志。
- **排查与处理**：
  ```powershell
  # 查看 check-run 级系统报错注释
  gh api /repos/hongmaple0820/magpie-plugin-pack/check-runs/<job-database-id>/annotations
  ```
  核实后将 [`.github/workflows/hud-native.yml`](../.github/workflows/hud-native.yml) 中对应 `os:` 升级为受支持镜像（例如 `macos-15`），提交后更新 Tag 重跑。

### 4) 工作区出现未跟踪残留 `.magpie-hud-native.exe.failed` 导致发版脚本拒绝执行

- **原因**：本地或桌面测试触发失败标记文件写入且未提交进 Git。
- **处理**：确认无异常后直接删除该标记文件即可恢复干净工作区：
  ```powershell
  Remove-Item -Force plugins/magpie-hud/.magpie-hud-native.exe.failed -ErrorAction SilentlyContinue
  ```

### 5) npmjs 已发布版本不可覆盖 / 回滚策略

- **规则**：npmjs 禁止同版本号覆盖重推。
- **标准做法**：递增补丁版本号（如 `0.3.1` → `0.3.2`）重新发版；必要时使用 `npm deprecate magpie-hud@0.3.1 "请升级至 0.3.2" --registry=https://registry.npmjs.org/` 标明弃用。

### 6) GitHub Actions `hud-native.yml` 补跑或同 Tag 重发

- 偶发网络波动：
  ```powershell
  gh run list --workflow=hud-native.yml --limit 3
  gh run rerun <run-id> --failed
  ```
- 修改源码后在同一尚未对外扩散的 Tag 重新生成全部 12 个资产：
  ```powershell
  git push origin main
  git tag -f hud-v<ver>
  git push --force origin hud-v<ver>
  ```

### 7) Windows 本机 `--build-rust` 报 `.exe` 被占用

- `release.mjs` 的 `stopRepoHudProcess` 会精确停止从仓库 `desktop-rust/` 拉起的旧进程以释放文件锁，**绝不触碰宿主 `magpie.exe` / `magpie-bun.exe`**。
- 终端用户通过 npm 安装运行时固定落盘在独立版本目录 `~/.magpie-agents/bin/v<ver>/`，更新或卸载时零文件锁冲突。

---

## 8. 双托管部署（GitHub Pages + Cloudflare Pages / 自定义域名）与 CI-First 防线

遵循开源规范 §13（v2.7）：静态官网同时支持 **GitHub Pages 托管** 与 **Cloudflare Pages 直接部署 + 自定义域名**，并由同一套脚本联动；npm 发布必须晚于云端 Release 资产核验。

**两个公开入口（同时保留，任一托管方故障时可互相兜底，避免失联）**：

| 入口 | 地址 | 说明 |
| --- | --- | --- |
| GitHub Pages 镜像 | <https://hongmaple0820.github.io/magpie-plugin-pack/> | 由 `.github/workflows/pages.yml` 自动部署 |
| Cloudflare Pages 自定义域名主站 | <https://magpie-plugin-pack.hongmaple.top/> | 由 `.github/workflows/deploy-cloudflare-pages.yml` 部署，源站 <https://magpie-plugin-pack.pages.dev/> |

入口地址的唯一数据源是 [`docs/site-links.js`](./site-links.js)：官网页脚、四份 README、本手册与 `site-check` 门禁均从中读取。更换域名时先改该文件，再同步文档并运行 `docs:sync`；不得只改其中一处。

### 8.1 前置条件

- Node.js >= 22、`git`、`gh` CLI（已 `gh auth login`，且对仓库拥有 admin 权限，用于写入 Actions Secrets 与触发工作流）。
- Cloudflare 侧需先在控制台创建一次 Custom API Token：
  - 必需：`Account → Cloudflare Pages → Edit`、`Account → Account Settings → Read`；
  - 可选（脚本管理子域名 DNS / 绑定）：`Zone → DNS → Edit`、`Zone → Zone → Read`。
- 初始化 Secrets 需要本机 Python 带 PyNaCl（`py -3.12 -m pip install pynacl` 或 `python -m pip install pynacl`）。

### 8.2 一次性初始化 Cloudflare Secrets

```powershell
# 演练：只读校验 GitHub 权限 / 公钥 / PyNaCl 双项加密，不上传任何 Secret、不触发工作流
node <project-root>/scripts/setup-secrets.mjs --dry-run --json

# 正式初始化：终端隐藏输入 Cloudflare API Token，自动写入两项 Secrets 并触发部署工作流
node <project-root>/scripts/setup-secrets.mjs

# 若当前终端已设置 CLOUDFLARE_API_TOKEN，脚本会自动读取（不回显），无需再粘贴
# Windows PowerShell: $env:CLOUDFLARE_API_TOKEN = "<token>"
# Git Bash / macOS / Linux: export CLOUDFLARE_API_TOKEN="<token>"
node <project-root>/scripts/setup-secrets.mjs --json
```

- 脚本会从本机 Git Credential Manager（`git credential fill`，回退 `gh auth token`）取授权并校验 repo `admin` 权限，校验 Token 后自动获取 Account ID；多账号时用 `--account-id <id>` 指定。
- Token 来源优先级：当前终端环境变量 `CLOUDFLARE_API_TOKEN` > 隐藏输入；账号 ID 也可用环境变量 `CLOUDFLARE_ACCOUNT_ID` 或 `--account-id` 指定。环境变量值不会出现在命令行参数、日志或输出 JSON 中。
- 写入的 Secrets：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`；写入后自动 `workflow_dispatch` 触发 `.github/workflows/deploy-cloudflare-pages.yml`。

### 8.3 部署命令（GitHub Pages / Cloudflare / 双端）

```powershell
# 预演双端部署计划（不执行任何外部命令、不发网络请求）
node <project-root>/scripts/deploy-site.mjs --target both --domain <自定义主域名> --pages-domain <GitHub Pages 镜像域名> --dry-run --json

# 只部署 GitHub Pages（pages.yml 自动同步 docs:sync + site:check 后发布）
node <project-root>/scripts/deploy-site.mjs --target github-pages

# 只部署 Cloudflare Pages（绑定自定义域名）
node <project-root>/scripts/deploy-site.mjs --target cloudflare --domain <自定义主域名>

# 双端一起部署：Cloudflare 绑定 --domain，GitHub Pages 镜像写 docs/CNAME 为 --pages-domain
node <project-root>/scripts/deploy-site.mjs --target both --domain <自定义主域名> --pages-domain <GitHub Pages 镜像域名>
```

- `--target github-pages|cloudflare|both`：通道选择；双端部署时 `--domain` 专指 Cloudflare 主站，GitHub Pages 镜像用 `--pages-domain` 单独指定，**不要把同一个域名同时绑到两端**。
- **Cloudflare 工具红线**：项目根无 `wrangler.toml` / `wrangler.jsonc` 时脚本使用 `cf` CLI；只有存在 Wrangler 配置时才使用 `wrangler`。
- 实发后脚本会对目标 URL 做 HTTPS 200 核验（最多重试 10 次）；`--skip-verify` 仅用于应急。
- 包装入口（支持任意目录绝对路径调用）：
  - Windows PowerShell：`powershell -NoProfile -ExecutionPolicy Bypass -File "<project-root>\deploy-site.ps1" -Target both -Domain <自定义主域名> -PagesDomain <镜像域名>`
  - cmd：`<project-root>\deploy-site.cmd -Target both -Domain <自定义主域名>`
  - macOS / Linux / Git Bash：`sh <project-root>/deploy-site.sh --target both --domain <自定义主域名>`
  - 仅双端部署：`<project-root>\scripts\release-both.cmd --domain <自定义主域名>`

### 8.4 一键「发版 + 双托管部署」

```powershell
# 先按 CI-First 发版（默认 split），成功后自动双端部署并做 HTTPS 200 核验；任一步失败即中止
powershell -NoProfile -ExecutionPolicy Bypass -File "<project-root>\release-and-deploy.ps1" -Mode split -Domain <自定义主域名>
```

### 8.5 Cloudflare Actions 与 CI-First 规则

- `.github/workflows/deploy-cloudflare-pages.yml` 部署前运行 `npm run docs:sync` 与 `npm run site:check`；缺少 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 时会输出 `::error::` 并 `exit 1`，**不会静默跳过**。首次部署会幂等创建 `magpie-plugin-pack` Pages 项目（`production_branch=main`），已存在则复用，避免 `Project not found (8000007)`。
- 自定义域名通过仓库变量 `CLOUDFLARE_PAGES_DOMAIN` 绑定（Actions 中调用 Cloudflare Pages REST API `POST /accounts/{account_id}/pages/projects/magpie-plugin-pack/domains`，不依赖 Wrangler 版本）；DNS 要求 CNAME 指向 Cloudflare Pages 项目 `magpie-plugin-pack.pages.dev`、Proxy On、SSL `Full (strict)`；Token 具备 `Zone:Read` + `DNS:Edit` 时工作流会自动创建该 CNAME，否则会给出手动添加指引并失败退出。
- `scripts/release.mjs` 默认 `waitCi`：`split` / `github` 模式缺少 `gh` CLI 时拒绝盲发 npm；云端绿灯后必须通过 `verifyGithubReleaseAssets` 拉取 Release 的 `SHA256SUMS.txt`，核验 `REQUIRED_RELEASE_ASSETS` 全部在列且可下载，缺项或 404 立即阻断 `npm publish`。应急开关仅限 `--no-wait-ci` / `--skip-release-verify`（`release.ps1` 对应 `-NoWaitCi` / `-SkipReleaseVerify`）。
- 仓库根 `package.json` 提供 `deploy:site` / `deploy:github` / `deploy:cloudflare` / `deploy:both` / `deploy:dry` / `secrets` / `secrets:dry` / `test:deploy` 快捷脚本；`scripts/site-check.mjs` 的 `dual-deploy` 门禁与 `scripts/dual-deploy-gate.test.mjs` 负向测试守护上述契约。
