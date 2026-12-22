<p align="center"><img src="logo.svg" width="128" alt="鹊巢 logo"/></p>

<h1 align="center">鹊巢 · <code>magpie-plugin-pack</code></h1>

> **作者：** 鸿枫 / [hongmaple](https://scale-os.hongmaple.top/) · **上游仓库：** [github.com/hongmaple0820/magpie-plugin-pack](https://github.com/hongmaple0820/magpie-plugin-pack)
> **许可证：** [Magpie Plugin Pack 社区许可协议 v2.0](LICENSE)（使用发布的制品免费，含商业使用；源码商用需付费授权）
> **作者官网：** <https://scale-os.hongmaple.top/> · **GitHub Pages 官网：** <https://hongmaple0820.github.io/magpie-plugin-pack/> · **Cloudflare 主站：** <https://magpie-plugin-pack.hongmaple.top/> · **商业授权：** [2496155694@qq.com](mailto:2496155694@qq.com)

<p align="center">两个独立插件：<strong>27 家网页版 / IDE AI 渠道（<code>magpie-nest</code>）</strong> + <strong>本机 AI coding agent 桌面 HUD 与 7 个 MCP 工具（<code>magpie-hud</code>）</strong></p>

<p align="center">
  <strong><a href=".github/README.md">English</a> · <a href="README.md">简体中文</a></strong> · <strong><a href="https://hongmaple0820.github.io/magpie-plugin-pack/">GitHub Pages 官网</a></strong> · <strong><a href="https://magpie-plugin-pack.hongmaple.top/">Cloudflare 主站</a></strong> · <strong><a href="CHANGELOG.md">更新日志</a></strong> · <strong><a href="ROADMAP.md">路线图</a></strong> · <strong><a href="TUTORIAL.md">使用教程</a></strong> · <strong><a href="FAQ.md">常见问题</a></strong> · <strong><a href="CONTRIBUTING.zh-CN.md">参与开源贡献</a></strong>
</p>

> \[ ✅ **制品免费（含商业使用，无需申请）** \] · 💼 \[ **源码商用需付费书面授权** \] · 📌 \[ **两种情形都必须署名与上游链接** \] · [完整协议](LICENSE)

<p align="center">
  <a href="https://github.com/hongmaple0820/magpie-plugin-pack/actions/workflows/test.yml"><img src="https://github.com/hongmaple0820/magpie-plugin-pack/actions/workflows/test.yml/badge.svg" alt="tests"/></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Community%20v2.0%20(%E5%88%B6%E5%93%81%E5%85%8D%E8%B4%B9)-10b981.svg" alt="License"/></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%3E%3D22-339933.svg" alt="Node.js"/></a>
  <a href="https://hongmaple0820.github.io/magpie-plugin-pack/"><img src="https://img.shields.io/badge/Website-GitHub%20Pages-6366f1.svg" alt="Docs Website (GitHub Pages)"/></a>
  <a href="https://magpie-plugin-pack.hongmaple.top/"><img src="https://img.shields.io/badge/Website-Cloudflare%20Pages-f6821f.svg" alt="Docs Website (Cloudflare Pages)"/></a>
  <a href="CONTRIBUTING.zh-CN.md"><img src="https://img.shields.io/badge/PRs-welcome-f59e0b.svg" alt="PRs Welcome"/></a>
</p>

本仓库（`magpie-plugin-pack`）发布**两个互相独立的插件**，都在 `plugins/` 下、都是标准的 OpenCode v1 插件包，可以只装一个：

| 插件 | 是什么 | 安装 |
| --- | --- | --- |
| **`magpie-nest`** | 一个零依赖合订包，覆盖 **27 家网页版 / IDE AI 渠道**（`config` / `auth` / `provider`）；入口导出 27 个渠道插件函数 + 1 个管理页插件函数（共 28 个），内置 **Coding-Agent 工具调用桥**、**RiskGuard v2 防封护栏**与 **一键 OAuth / 浏览器登录**——**一次安装，27 个渠道各自登录、互不影响** | `magpie plugin add <仓库路径>/plugins/magpie-nest` |
| **`magpie-hud`** | 本机 AI coding agent 的桌面 HUD：一个插件两半——**面板**（105+ Agent 对齐、27 类本地会话扫描、全量厂商额度、用量花费、风控冷却状态、消息投递链）+ **7 个 MCP 工具**（`list_sessions` / `send_message` / `start_session` / `get_message` / `list_quotas` / `get_usage_summary` / `update_hud_settings`）；Windows 装好即拉起常驻桌面窗口 | `magpie plugin add <仓库路径>/plugins/magpie-hud` |

多账号、故障切换、额度展示、自动更新都由 `magpie` 负责。

> English documentation: [.github/README.md](./.github/README.md)（[README.en.md](./README.en.md)）。

---

## 包含的插件

### `magpie-nest`：27 家网页版 / IDE AI 渠道

全部位于 [plugins/magpie-nest](./plugins/magpie-nest)。渠道代码在 `lib/<id>/`，协议细节与登录字段见各 `lib/<id>/README.md`。

| 供应商 id | 渠道 | 登录方式 |
| --- | --- | --- |
| `nest-inkstone` | 书生·端砚（Discovery）云端模型：Orbit Agent + TokenPlan API 双通道、墨点用量 | Windows 本机端砚客户端一键导入（无需浏览器、无需任何输入），或网页 SSO |
| `nest-lobsterai` | 有道 LobsterAI：18 个模型（DeepSeek V4 / Kimi K2.x / Qwen3.x / MiniMax M3 / Doubao Seed 2.x / GLM-5.x）、SSE-only 端点聚合、每日签到带积分 | 一键本地回调 OAuth（推荐），或手动粘贴回跳地址 / Token |
| `nest-zai-web` | Z.ai 网页版：GLM-5.3 / 5.2 / 5.1 / 5，OpenAI 兼容端点直通 | 浏览器一键登录（推荐），或粘贴网页令牌 |
| `nest-opencode-free` | OpenCode 免密免费通道：9 个匿名池模型，无需账号与密钥 | 一键启用（无输入） |
| `nest-glm` | 智谱清言网页版：GLM-5.3 / 5.2 / 5，签名请求 + 累积式分片流 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴 `chatglm_refresh_token` |
| `nest-qwen-ai` | Qwen AI 网页版（`chat.qwen.ai`）：10 个模型，先建会话再发消息 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴网页令牌 |
| `nest-perplexity` | Perplexity 网页版：11 个模型（auto / sonar / pplx_pro / GPT-5.4 / Claude / Gemini / Grok），SSE 差分补丁流 | 浏览器一键登录（推荐），或粘贴会话 Cookie |
| `nest-kimi-web` | Kimi 网页版：K3 / K2.7-Code / K2.6 / K2.5，gRPC-Web 帧封装 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴访问令牌 |
| `nest-qwen-web` | 通义千问网页版：9 个 Qwen3 模型，完整多轮记忆 + 思考分片 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴 Cookie / `tongyi_sso_ticket` |
| `nest-doubao` | 豆包网页版：真浏览器 `pageStream` / `pageRequest` 通道 + 完整多轮记忆 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴 Cookie |
| `nest-loomy` | 讯飞 Loomy：8 个模型 + 动态模型目录 + 每日/永久积分额度 + 每日自动签到 | 手机短信验证码登录（推荐），或粘贴会话令牌 |
| `nest-gemini-code-assist` | Gemini Code Assist：v1internal 原生 Function Calling（含 `thoughtSignature` 续传）+ 5h/7d 额度 | Google OAuth 一键本地回调（推荐），或粘贴凭据 JSON |
| `nest-raccoon` | 商汤 Raccoon Work：动态模型目录 + 积分余额额度 + 自动续期 | 微信扫码纯 API 轮询（推荐）、浏览器一键登录或粘贴令牌 |
| `nest-agnes` | Agnes AI 文本模型（图像/视频未实现） | 粘贴 API Key |
| `nest-deepseek-web` | DeepSeek 网页版：sha3 PoW（wasm 随包）+ 延迟会话清理 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴 token / 凭据 JSON |
| `nest-chatgpt-web` | ChatGPT 网页版（**实验性**）：sentinel 握手 + 本地 PoW/turnstile + `/f/conversation` 协议 + 可选真浏览器通道 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴 access token / 凭据 JSON |
| `nest-qoder` | 阿里 Qoder **国际版**（`qoder.com`）：17 个模型，COSY 加密信封 | 设备码 OAuth，或粘贴 PAT |
| `nest-qoder-cn` | 阿里 Qoder **中国版**（`qoder.cn`）：11 个模型，模型 key 与国际版不同（`qmodel_*` 族） | 设备码 OAuth，或粘贴 PAT |
| `nest-trae-global` | 字节 TRAE **国际版**（`trae.ai`）：账号目录实测 67 个模型，SOLO 协议 + 自动续期 | 一键本地回调 OAuth（推荐），或粘贴 IDE 令牌 |
| `nest-trae-cn` | 字节 TRAE **中国版**（`trae.cn`）：账号目录实测 88 个模型，SOLO 协议 + 自动续期 | 一键本地回调 OAuth（推荐），或粘贴 IDE 令牌 |
| `nest-workbuddy-ai` | 腾讯 WorkBuddy **国际版**（`workbuddy.ai`）：21 个模型，OpenAI 兼容 + UA 分档 | OAuth 一键登录，或粘贴访问令牌 |
| `nest-workbuddy` | 腾讯 WorkBuddy **中国版**（`workbuddy.cn`，走 `copilot.tencent.com`）：17 个模型 | OAuth 一键登录，或粘贴访问令牌 |
| `nest-codebuddy` | 腾讯 CodeBuddy **中国版**（`copilot.tencent.com`）：与中国版 WorkBuddy 同协议不同产品 | OAuth 一键登录，或粘贴访问令牌 |
| `nest-autoclaw` | 智谱 AutoClaw **国际版**（`autoglm.ai`）：4 个模型，官方客户端指纹头 | OAuth 一键登录（含滑块引导），或粘贴令牌 |
| `nest-autoclaw-cn` | 智谱 AutoClaw **国内版**（`zhipuai.cn`）：4 个模型 | 手机验证码登录，或粘贴令牌 |
| `nest-cline` | Cline：OpenAI 兼容端点，模型目录动态取远端（免费 / 推荐 / Cline Pass 三段，实测免费 3 条） | 浏览器设备码 OAuth（推荐），或粘贴 `workos:` 令牌 |
| `nest-minimax` | MiniMax Code（中国版）：Anthropic Messages 端点，实测 4 个模型（M3.1-Flash / M3 / M2.7-highspeed / M2.7） | 设备码 OAuth（唯一方式） |

> **国内外双版本都收**：Qwen（`nest-qwen-ai` / `nest-qwen-web`）、智谱（`nest-zai-web` / `nest-glm`）、Qoder、TRAE、腾讯 WorkBuddy、智谱 AutoClaw 各有中国版与国际版，两版是厂商侧**互不通用的账号体系**，所以各占一个 provider id，各自登录、各自计费。
>
> **零冲突独立命名空间**：27 个渠道统一使用 `nest-*` 前缀（显示名均带「鹊巢 · 」），与你已装的社区单插件完全隔离、互不覆盖，也不会共用凭据槽位。
>
> ⚠️ 这些渠道全部是**逆向网页协议**，非官方 API：上游改版随时可能失效；账号有限流/封禁风险，勿用主力号。

#### 浏览器一键登录 & 防风控护栏（v0.3.0）

- **10 家网页会话渠道支持弹出浏览器自动抓取令牌**：覆盖 `zai-web`、`glm`、`qwen-web`、`qwen-ai`、`kimi-web`、`doubao`、`perplexity`、`raccoon`、`deepseek-web`、`chatgpt-web`。跨平台自动发现 Chrome/Edge（Windows / macOS / Linux），透传代理环境变量（`MAGPIE_NEST_PROXY` / `HTTPS_PROXY`），自动拒收旧过期 JWT、手动关窗立即结束，并从邮箱 / JWT / 指纹派生独立 `accountId` 以支持**同渠道多账号池**。
- **5 家纯 API 自动化 OAuth / 扫码 / 短信登录**：`gemini-code-assist`、`trae-cn` / `trae-global`、`lobsterai`（本地自动回调），`raccoon`（微信扫码轮询 + 自动续期），`loomy`（HMAC-SHA1 短信验证码 + 额度 + 每日签到）。
- **Coding-Agent 工具调用桥（`lib/bridge/toolBridge.mjs`）**：让所有网页逆向渠道真正具备 OpenCode / DSH / Claude Code 所需的 `tools` / `tool_calls` 与完整多轮上下文能力；`gemini-code-assist` 原生支持 `functionDeclarations` + `thoughtSignature` 续传。
- **RiskGuard v2 防封护栏 & 鹊楼联动**：单账号严格串行（`maxConcurrency: 1`）+ 拟人化随机抖动 + HTTP 200/4xx 业务风控与 402 额度耗尽识别 + 指数退避本地熔断（返回 `429 + Retry-After` 触发宿主自动切号），并将脱敏冷却状态同步展示到 `magpie-hud` 桌面悬浮栏。

已验证（2026-11-10，真实账号逐条跑通）：

| 渠道 | 抓到的令牌 | 用时 |
| --- | --- | --- |
| `zai-web` | localStorage token | 3 秒 |
| `kimi-web` | localStorage `access_token` | 3 秒（令牌直接对话成功） |
| `glm` | cookie `chatglm_refresh_token` | 5 秒 |
| `qwen-web` | cookie（实测得出，旧的 `tongyi_sso_ticket` 已失效） | 5 秒 |
| `qwen-ai` | localStorage `qwen_access_token_state` + 整套 cookie | 5 秒 |
| `raccoon` | cookie `xhx_token` + 整套 cookie | 4 秒（对话 200） |
| `doubao` | cookie 集 + 指纹 query | 见下方说明 |
| `perplexity` | cookie `next-auth.session-token` | 待验证 |

- 零依赖：WebSocket 客户端、CDP 会话、浏览器启动都是手写的（`lib/weblogin/`）；4 分钟超时，失败回退粘贴令牌；配置目录在 `%LOCALAPPDATA%\magpie-nest-weblogin\<渠道>\`；找不到浏览器时可用 `MAGPIE_NEST_BROWSER` 指定可执行文件路径。
- **豆包的风控**：豆包的对话请求除了 cookie 与指纹，还会按「是不是真浏览器发的」做判定（返回 `710022004 rate limited`，subtype `slide` 或 `semantic_reasoning`）。插件因此把对话请求放进真实页面里发（`lib/weblogin/pagefetch.mjs`），需要保持浏览器可用。连续自动化调用可能让账号进入风控冷却；若提示 rate limited，先停用一段时间。

其它渠道见 `plugins/magpie-nest/lib/<id>/README.md`。

---

### `magpie-hud`：本机 AI coding agent 的桌面 HUD

<p align="center">
  <img src="docs/magpie-hud-showcase.jpg" alt="鹊楼 (magpie-hud) 桌面悬浮 HUD、桌宠「小鹊」与总览面板（含 24h 用量趋势与 3D 热敏算力小票）" width="100%"/>
  <br/>
  <sub>鹊楼（magpie-hud）效果预览：顶部无边框悬浮 HUD 胶囊、桌面小宠「小鹊」、总览面板与 3D 柔性热敏算力小票</sub>
</p>

| 顶部常驻 HUD（bar / notch 横条） | 侧边竖条 dock（贴边缘自动切换） |
| --- | --- |
| ![顶部 HUD 胶囊](docs/assets/hud-bar.png) | ![侧边竖条 dock](docs/assets/hud-dock-vertical.png) |

| 完整指挥台 · 会话视图 | 额度视图（高危预警 + 429 记录） |
| --- | --- |
| ![指挥台会话视图](docs/assets/hud-panel-sessions.png) | ![额度视图](docs/assets/view-quotas.jpg) |

| 用量与性能（双口径透明对照） | 情报雷达（多源交叉核验） |
| --- | --- |
| ![用量与性能视图](docs/assets/view-usage.png) | ![情报雷达视图](docs/assets/view-intel-radar.png) |

| 设置 · 桌宠皮肤与情绪预览 | 3D 热敏算力小票 |
| --- | --- |
| ![设置 · 桌宠皮肤](docs/assets/settings-pet-skins.jpg) | ![3D 热敏算力小票](docs/assets/receipt-thermal.jpg) |

| Magpie「插件 → 供应商」渠道列表 | HUD 与宿主 Magpie 同屏 |
| --- | --- |
| ![Magpie 渠道页](docs/assets/magpie-channels.jpg) | ![HUD 与 Magpie 同屏](docs/assets/hud-in-chat.jpg) |

一个插件两半，数据引擎（会话扫描 / journal / 额度读取）共用：

- **面板半**（给人看）：与宿主 `magpie` 全量对齐（静态 105+ agent + 动态同步 `applied.json`/`wsl.json` 含 WSL 变体，**27 类主流 agent 本地会话扫描**，严格遵守 `mtime` 诚实口径）；每客户端/全渠道额度环卡（最满窗口百分比 + 重置倒计时 + 24h 走势 + 烧录率 + 智能切号推荐）、24h/7d/30d/90d 用量花费（**对不上价的请求单列 `unpriced`**）；消息投递与 15 秒提醒卡。插件的「页面」与 magpie 的「面板」两个呈现位都能用。
- **工具半**（给 agent）：**7 个 MCP 工具**对所有能接 MCP 的 agent 可用——`list_sessions` / `send_message` / `start_session` / `get_message` / `list_quotas` / `get_usage_summary` / `update_hud_settings`。
- **桌面 HUD**（Windows）：装插件即自动拉起一个常驻桌面的原生窗口。默认 **Rust + WebView2 壳 + 真页面**（`desktop-rust/`，界面和面板共用同一套 token，一条 52px 状态栏，双击展开：在跑会话、待批审批的批准/拒绝、汇总）；**Go + Win32 GDI 手绘版**（`desktop-native/`）作兜底，不依赖 WebView2；两种都缺则静默跳过，页面功能不受影响。
- 能**替你答**：审批与提问是 agent 客户端进程内存里的事，插件带一小段装进 DSH 的通道插件（设置页「回话通道」一行点「装到 DSH」，重启 DSH 生效），把 approval / user-question 抢过来，等你从面板侧作答。
- 自述**平台边界**：桌面 HUD 三平台都有（Windows x64 / macOS Apple Silicon + Intel / Linux x64，均由 GitHub Actions 云端编译），各平台差异见 [plugins/magpie-hud/README.md](./plugins/magpie-hud/README.md#平台支持矩阵)：Linux 无托盘与点击穿透、macOS 无"第二实例前置窗口"。页面与 7 个 MCP 工具全平台可用。

---

## 安装与登录

> **环境要求**：Node.js `>= 22`、Magpie（或兼容 OpenCode v1 的宿主）。

```powershell
git clone https://github.com/hongmaple0820/magpie-plugin-pack.git
cd magpie-plugin-pack

# 交互式入口：显示品牌横幅与作者信息，编号菜单选择 安装 / 更新 / 状态 / 体检 / 自愈 / 卸载
.\install.ps1                  # Windows
# ./install.sh                 # macOS / Linux

# 静默一键安装两个插件（非交互，stdout 输出可直接 JSON.parse 的纯 JSON）
.\install.ps1 -Action install -Yes
# ./install.sh install --yes

# 或分别添加单个插件
magpie plugin add "<你的路径>/magpie-plugin-pack/plugins/magpie-nest"   # 27 渠道合订
magpie plugin add "<你的路径>/magpie-plugin-pack/plugins/magpie-hud"    # 桌面 HUD + 7 个 MCP 工具
```

- 或在 magpie 应用里：插件 → 添加插件 → 填上面的文件夹路径。两个各装各的，装一个不影响另一个。
- 装好后在「插件 → 已安装」里打开需要的渠道、登录即可；不登录的渠道完全不影响其他渠道。

以 `nest-inkstone` 为例：

```powershell
magpie plugin login nest-inkstone     # 选「从本机端砚客户端导入登录态」（Windows，无需浏览器、无需输入）
magpie provider test nest-inkstone    # 每种 API 发一个很小的请求
magpie quota                          # 看墨点余额与 5h/7d 窗口
magpie plugin                         # 看插件 / 账号 / 模型列表
```

### 标准安装、更新、卸载与体检

仓库根目录脚本与零依赖 `magpie-pack` CLI（`scripts/magpie-pack.mjs`，也配置为 `bin`，可 `node scripts/magpie-pack.mjs` 或 `npx .` 调用）共用同一套体验：首次进入任何交互式流程都会显示**品牌横幅**（产品名 + 当前版本、一句话价值、作者「鸿枫 / hongmaple」、作者官网、项目官网、开源协议）；安装向导带编号步骤、默认项、计划摘要与结果总结；`update` 先展示「当前版本 → 最新版本」再确认；`uninstall` 先列出移除清单与保留的数据路径，默认保留 `~/.magpie-agents`，清除数据必须二次确认；`NO_COLOR` 生效，Ctrl+C 会明确提示已取消。非 TTY 或传入 `-Yes` / `--yes` / `--json` 时**不输出横幅与提问**，stdout 为纯 JSON。也可直接在**鹊楼设置页 → 第 8 节「版本、自动更新与安全卸载」**图形化操作：

```powershell
# 交互式菜单（直接回车 = 1 安装；可切换 更新 / 状态 / 体检 / 自愈 / 卸载）
.\install.ps1                             # Windows
# ./install.sh                            # macOS / Linux

# 查看当前安装形态、版本、桌面 HUD 与钩子健康度
.\install.ps1 -Action status              # Windows（非 TTY 输出 JSON）
# ./install.sh status                     # macOS / Linux

# 安全更新（TTY 下先显示 当前版本 → 最新版本 并确认；自动停 HUD、保护未提交 Git 改动、同步过期钩子）
.\install.ps1 -Action update              # Windows
# ./install.sh update                     # macOS / Linux
.\install.ps1 -Action update -CheckOnly   # 仅检查版本，纯 JSON
.\install.ps1 -Action update -Auto        # 非交互执行更新，纯 JSON

# 安全卸载（分步停止 HUD、卸载托管钩子、从 Magpie 注销；默认保留 ~/.magpie-agents 个人设置与历史统计）
.\uninstall.ps1                           # Windows
.\uninstall.ps1 -DryRun                   # 只预览不删除
# ./uninstall.sh --dry-run
# ./uninstall.sh --purge-data             # 交互下需输入 PURGE 二次确认；非 TTY 必须显式 --yes
```

- 零依赖 CLI 也可直接运行：`node scripts/magpie-pack.mjs <install|update|uninstall|status|doctor|heal> [--plugin all|hud|nest] [--magpie <path>] [--yes|--json|--check-only|--auto|--dry-run|--purge-data]`。
- 通过 `npm` 或 `github:` 托管安装的插件，还可在鹊楼设置页开启**自动检查 / 自动静默更新**并同步设置 `magpie plugin autoupdate`。
- 本地文件夹加载的插件在 GUI「插件 → 已安装」重载或重启 Magpie 后生效。

### 维护者打包与双轨 / 纯 GitHub 离线发布

```powershell
# 0. 最省事：Windows 直接双击根目录 release.cmd（或执行以下完整命令），跳转浏览器确认 npm 授权后自动完成双轨发版：
.\release.ps1

# 1. 纯 GitHub 离线分发（不发 npm）：推标签交 GitHub 云端产出 4 平台离线整包（.zip/.tar.gz）+ .tgz + Rust 原生二进制
.\release.ps1 -Mode github

# 2. 只发 npm（浏览器授权直发轻量 JS 包，不推 Git 标签）
.\release.ps1 -Mode npm-only

# 3. 仅检验并打包到 dist\（不推 Git、不发 npm）
.\release.ps1 -Mode pack
```

- **纯 GitHub 开箱离线整包**：每次推送 `hud-v<ver>` 标签，GitHub Actions 会并行编译 4 平台 Rust，并在 Release 自动附带内置 `node_modules/fzstd` 与原生桌面二进制的 4 平台离线压缩包（`magpie-plugin-pack-v<ver>-win32-x64.zip` / `darwin-arm64.tar.gz` / `darwin-x64.tar.gz` / `linux-x64.tar.gz`）和离线 `.tgz`，断网解压运行 `.\install.ps1` 或 `./install.sh` 即可直接使用。
- **npm 包体积轻量化**：`magpie-hud` 的 npm 包只含纯 JS/WebApp/MCP，用户在线安装后首次运行会自动从 GitHub Releases 按需拉取自己平台的单一 Rust 二进制并校验 SHA-256 存入 `~/.magpie-agents/bin/v<ver>/`（彻底消除 Windows 文件锁）。
- 发版脚本强制使用 `--registry=https://registry.npmjs.org/`，未登录或开启 2FA 时会自动引导跳转浏览器 Web 授权。
- **双托管部署（GitHub Pages + Cloudflare Pages / 自定义域名）**：`node <project-root>/scripts/deploy-site.mjs --target both --domain <自定义主域名> --pages-domain <GitHub Pages 镜像域名> --dry-run --json` 可预演双端计划；Secrets 初始化用 `node <project-root>/scripts/setup-secrets.mjs --dry-run --json`（正式运行去掉 `--dry-run`；若当前终端已设置环境变量 `CLOUDFLARE_API_TOKEN` 则直接读取、不回显，否则隐藏输入 Token）；一键「发版 + 双端部署」用 `powershell -NoProfile -ExecutionPolicy Bypass -File "<project-root>\release-and-deploy.ps1" -Mode split -Domain <自定义主域名>`。Cloudflare Actions 缺 Secrets 会硬失败，自定义域名通过仓库变量 `CLOUDFLARE_PAGES_DOMAIN` 绑定；详见 [docs/RELEASE.md 第 8 节](./docs/RELEASE.md#8-双托管部署github-pages--cloudflare-pages--自定义域名与-ci-first-防线)。
- 完整发版流程、CI-First 防线、双托管部署、离线包验收、浏览器一键授权与故障排查请见 **[部署与双轨发版手册（docs/RELEASE.md）](./docs/RELEASE.md)**。

---

## 在线静态官网

- **两个入口（同时保留，避免失联）**：
  - **GitHub Pages 镜像**：[https://hongmaple0820.github.io/magpie-plugin-pack/](https://hongmaple0820.github.io/magpie-plugin-pack/)
  - **Cloudflare Pages 自定义域名主站**：[https://magpie-plugin-pack.hongmaple.top/](https://magpie-plugin-pack.hongmaple.top/)（源站 [https://magpie-plugin-pack.pages.dev/](https://magpie-plugin-pack.pages.dev/)）
- **入口统一数据源**：[`docs/site-links.js`](./docs/site-links.js)。官网页脚、README 中英双语、发版手册与 `site-check` 门禁均以此为准；更换域名时先改这里，再同步文档并运行 `docs:sync`。
- **源码位置**：[`docs/index.html`](./docs/index.html) / [`docs/site.css`](./docs/site.css) / [`docs/site.js`](./docs/site.js)（零构建「工程手册」视觉：纸质方格底、衬线 § 标题、文档印章、mono 元信息条与 VERIFIED 终端块；默认英文、支持 `中文 / EN` 与暗/亮色切换、27 渠道目录检索与筛选、交互式安装命令生成器、更新路线图、版本更新说明、社区区）。
- **路线图与更新日志**：[官网 `#roadmap`](https://hongmaple0820.github.io/magpie-plugin-pack/#roadmap) / [官网 `#changelog`](https://hongmaple0820.github.io/magpie-plugin-pack/#changelog)，数据由 [`docs/releases.js`](./docs/releases.js) 单一维护，与根目录 [`ROADMAP.md`](./ROADMAP.md) / [`CHANGELOG.md`](./CHANGELOG.md) 同步。
- **自动部署**：通过 [`.github/workflows/pages.yml`](./.github/workflows/pages.yml) 自动托管至 GitHub Pages，并可通过 [`.github/workflows/deploy-cloudflare-pages.yml`](./.github/workflows/deploy-cloudflare-pages.yml) 直接部署到 Cloudflare Pages（支持自定义域名，见 [docs/RELEASE.md 第 8 节](./docs/RELEASE.md#8-双托管部署github-pages--cloudflare-pages--自定义域名与-ci-first-防线)）。
- **本地直开预览**：直接用浏览器打开 `docs/index.html`，或运行 `npx serve docs`。

---

## 测试

仓库根一条命令跑完两个插件的全部测试（跨平台，Windows 也能跑）：

```bash
npm test
# 等价于 node scripts/test-all.mjs —— 遍历 plugins/*/package.json 跑包内 npm test

npm --workspace=plugins/magpie-hud run check   # 诚实不变量与打包自检
npm run smoke:nest                             # 离线渠道冒烟检查
```

各包的装载回归都在 `test/pack-install.test.mjs`：`magpie-nest` 入口恰好导出 27 个渠道插件函数 + 1 个管理页插件函数（共 28 个）、`magpie-hud` 入口只导出一个插件函数，`files` 白名单复制后整包可装载（含 deepseek 的 wasm 资产、hud 的前端与发布 exe）。

GitHub Actions（[.github/workflows/test.yml](./.github/workflows/test.yml)）在每次 push / PR 自动在 **ubuntu + windows** 双平台跑全部测试。`magpie-hud` 声明了运行时依赖（`fzstd`，解 DSH 的 `.jsonl.zstd` 转录），CI 先 `npm ci` 再跑测试；`magpie-nest` 仍零依赖。

## 目录结构

```text
magpie-plugin-pack/
├── .github/
│   ├── README.md / README.zh-CN.md     # GitHub 默认英文与中文 README
│   ├── PULL_REQUEST_TEMPLATE.md        # PR 模板
│   ├── ISSUE_TEMPLATE/                 # Bug / 功能建议模板
│   └── workflows/                      # test.yml、hud-native.yml、pages.yml
├── docs/                               # 静态官网（GitHub Pages）与设计文档
│   ├── index.html / site.css / site.js / .nojekyll
│   ├── magpie-hud-showcase.jpg
│   └── assets/                         # 赞赏与公众号二维码、HUD 截图
├── README.md                           # 根目录简体中文说明（本文件）
├── CONTRIBUTING.md / .zh-CN.md         # 中英双语贡献指南
├── LICENSE                             # Magpie Plugin Pack Community License v2.0（制品免费 / 源码商用付费）
├── install.ps1 / install.sh            # 一键安装（遍历 plugins/*，两个都装）
├── scripts/test-all.mjs                # 跑全部测试
└── plugins/
    ├── magpie-nest/                    # 27 渠道合订（零运行时依赖）
    │   ├── index.mjs                   # 导出 27 个渠道插件函数 + 1 个管理页插件函数
    │   ├── lib/<id>/                   # 各渠道协议实现 + README
    │   ├── assets/                     # deepseek-web 的 sha3 wasm
    │   ├── test/                       # 单测
    │   └── package.json                # 零依赖
    └── magpie-hud/                     # 桌面 HUD：面板 + 7 个 MCP 工具
        ├── index.mjs                   # 只导出一个插件函数（见 test/entry.test.mjs 守卫）
        ├── lib/                        # 数据引擎（会话/journal/额度）+ pageservice + 7 工具
        ├── page/ webapp/               # 面板页与静态资源（零依赖、零构建）
        ├── desktop-rust/               # Windows 原生窗口壳（Rust + WebView2，默认）
        ├── desktop-native/             # Windows 兜底壳（Go + Win32 GDI，不依赖 WebView2）
        ├── test/                       # 单测
        └── package.json                # 运行时依赖 fzstd（解 DSH 转录的 zstd）
```

约定：

- **入口模块只导出插件函数**：宿主会把入口里每个导出函数都当插件执行，多导出一个辅助函数就会在加载时崩溃。辅助代码一律放 `lib/`。
- `magpie-nest` 渠道之间零共享状态，新增渠道 = `lib/` 下新目录 + 入口加一行 export + 一份测试。
- 两个插件**互不依赖**：各自有 `package.json`，可单独安装、单独发布、单独停用；`magpie-hud` 的依赖只有 `fzstd`，且动态导入降级，缺包时面板明示「引擎不可用」而工具半照常工作。

---

## 参与开源共建

欢迎社区开发者修复缺陷、跟进渠道协议变更、补充双语翻译、优化体验或贡献新渠道！请阅读 [简体中文贡献指南](./CONTRIBUTING.zh-CN.md)（[English Contributing Guide](./CONTRIBUTING.md)）并发起 [Pull Request](https://github.com/hongmaple0820/magpie-plugin-pack/pulls)。

---

## 许可证

本项目依据 **[《Magpie Plugin Pack 社区许可协议 v2.0》](./LICENSE)** 授权。核心是一句话：**用我们发布的制品是免费的，改我们的源码去赚钱才需要付费授权。**（基础文本为 PolyForm Perimeter License 1.0.1，叠加制品/源码双轨与署名附加条款；按 v1.0 取得的旧副本仍依 v1.0。）

### ✅ 免费 —— 使用制品，无需任何授权

npm 包（`magpie-nest` / `magpie-hud`）、GitHub Release 四平台离线整包与离线 `.tgz`、`dist/` 输出、静态官网，**拿去做任何事都免费**，包括：

- **公司内部使用** —— 开发与生产环境、任意规模、任意席位与机器，无需申请；
- **部署进你自有的商业产品或服务** —— 销售、订阅、按量计费、广告变现都可以；制品只是依赖，你的产品完全属于你；
- **交付收费客户项目** —— 为付费客户安装与配置插件并收取服务费；
- **付费培训、课程与技术支持**（不得冒充作者或官方渠道）；
- **个人、教学、科研与非营利组织的任何使用**。

没有传染性、不要求开源、不收版税。你的产品、你的代码、你的数据完全属于你。

### 💼 付费 —— 使用源码进行商业活动

以下情形需事先取得作者书面签署的商业源码授权：

- 为商业目的 **fork 或改造源码**（含私有内部定制版）；
- **再分发改造后的源码**，或把闭源改造版当作自有产品发布（换皮、改名、重打包）；
- 基于源码提供 **收费托管、代管、打包或白标服务**（含以渠道实现搭建的商用中转号池）；
- 把源码的实质性部分 **并进另一款产品**（而非作为依赖使用）。

### 📌 两种情形都适用

- **强制署名** —— 保留 `LICENSE` 与随附的第三方声明，并在至少两处显著位置注明原作者与上游仓库；把未修改的制品当作依赖使用时，一处署名即可。
- **不得售卖以「替代 Magpie Plugin Pack」为主要目的的竞品。**

### 可粘贴署名块（强制）

任何二次分发与衍生作品，请在说明文档首部与程序界面/发行说明中显著注明：

```text
本项目基于 Magpie Plugin Pack (magpie-nest / magpie-hud) 二次开发
原作者：鸿枫 / hongmaple
上游仓库：https://github.com/hongmaple0820/magpie-plugin-pack
本项目遵循《Magpie Plugin Pack 社区许可协议 v2.0》：见 LICENSE 文件
```

### 商业授权联系

商业源码授权请联系 **[2496155694@qq.com](mailto:2496155694@qq.com)**（主题请注明「Magpie Plugin Pack 商业授权」），说明主体、用途、部署形态、预期营收与期限。微信 `mapleCx330` / QQ `2496155694` 同样可用；QQ 群 `628043364` 仅供技术交流，商业授权请走邮箱或官网。

### 免责声明

本项目按 **「现状」（AS IS）** 提供，不附带任何明示或默示担保。使用、修改、部署、分发本项目的**全部风险（含上游网页协议变更、限流或第三方账号封禁风险）由使用者自行承担**；因使用本项目导致的任何直接或间接损失，作者不承担任何责任，且无义务提供更新、维护或技术支持。在适用法律允许的最大范围内，作者的赔偿责任上限为零。

---

## 社区

> 本项目把「协议、作者、知识库、更多产品、赞赏、社群」这一块统一称为 **社区 / Community** —— 官网导航、章节标题、README 章节名与对外沟通一律用这个名称（协议条款本身见上一节）。

**作者：** 鸿枫 / hongmaple · 微信：`mapleCx330` · QQ：`2496155694` · 作者官网：[https://scale-os.hongmaple.top/](https://scale-os.hongmaple.top/) · 项目官网：[GitHub Pages](https://hongmaple0820.github.io/magpie-plugin-pack/) / [Cloudflare 主站](https://magpie-plugin-pack.hongmaple.top/) · 邮箱：[2496155694@qq.com](mailto:2496155694@qq.com)

### 🪐 知识星球 · 枫琳agent社群（¥99/年）

加入 **枫琳agent社群**（星主：夏韵鸿枫 / 鸿枫），和认真的 AI 编码开发者一起成长：

- 专属技能包和配置模板
- 深度实战案例拆解
- 社区专家 1v1 答疑
- 新功能优先体验权

> 📌 直达链接：[https://t.zsxq.com/6T5Eq](https://t.zsxq.com/6T5Eq)
>
> ⚠️ 边界说明：知识星球是**付费学习社群，不是商业授权通道**。任何商业用途须通过邮箱或作者官网单独签署商业源码授权协议；缴费加入社群不产生任何源码商用权利。

<p align="center">
  <img src="docs/assets/zsxq.jpg" alt="枫琳agent社群 · 知识星球" width="220" />
</p>

### 📚 知识库（公开）

**Agent OS 知识与工程化治理** —— 一份持续更新的公开知识库：Agent OS 蓝图、落地实践、记忆与上下文策略、评测方法、开源项目推荐与模型排行。鹊巢 / 鹊楼的渠道协议笔记、护栏设计与诚实口径实践也会在这里持续沉淀。

> 📌 打开知识库：[https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb](https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb)

### 🧩 更多产品

更多开源产品、组件与工具，请前往作者官网查看：**[https://scale-os.hongmaple.top/](https://scale-os.hongmaple.top/)**

- [Memloom](https://github.com/hongmaple0820/memloom) · 分层认知与程序性记忆 OS
- [DSH Plugin Pack](https://github.com/hongmaple0820/dsh-plugin-pack) · DeepSeek Harness 原生插件套件
- [枫击 MapleStrike](https://github.com/hongmaple0820/maple-strike) · 零外部素材的浏览器战术游戏
- [Magpie Plugin Pack](https://github.com/hongmaple0820/magpie-plugin-pack) · 本项目：多宿主通用插件套件（鹊巢 27 渠道 + 鹊楼桌面 HUD）

### 🤝 合作伙伴与赞助 / Sponsorship

- **[OpenDesign Router](https://go.open-design.ai/?utm_source=affiliate&utm_medium=creator&utm_campaign=affiliate_evergreen&utm_content=aff_097&ref=899f3749b63f4190961a5d37396e860a)**（赞助链接）：面向多 Agent 团队的统一 AI 模型网关——一把 API Key 接入 100+ 语言、图像、视频与音频模型，团队席位不限、按用量控预算；适合同时运行多个 `magpie-nest` 渠道并希望统一核算成本的场景。通过该链接注册可能为本项目带来维护支持，不增加你的使用费用，我们也无法看到你的提示词或用量。

### ☕ 自愿赞赏

鹊巢插件包聚合了 **27 家网页版 / IDE AI 渠道（`magpie-nest`）** 与 **本机 AI Coding Agent 原生桌面 HUD + 7 个 MCP 工具（`magpie-hud`）**。如果这套插件为你节省了时间或提升了开发体验，欢迎自愿赞赏支持持续协议维护与社区迭代。

> 赞赏完全自愿，不影响你依许可证享有的任何权利（制品使用本就免费）。

<p align="center">
  <img src="docs/assets/wxPay.jpg" alt="微信赞赏" width="220" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/assets/zfb.jpg" alt="支付宝赞赏" width="220" />
</p>

**交流反馈与关注作者：**

| 渠道 | 地址 |
| --- | --- |
| 知识星球 | **枫琳agent社群**（¥99/年）：https://t.zsxq.com/6T5Eq （付费学习社群，不是商业授权通道） |
| 知识库（公开） | https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb |
| 微信公众号 | **鸿枫技术栈**（下方扫码关注，获取更新动态与技术实战分享） |
| X (Twitter) | https://x.com/hongmaple0820 |
| B 站（Bilibili） | https://space.bilibili.com/435181713 |
| 微信 | `mapleCx330`（作者微信，技术合作与商业授权咨询） |
| QQ | `2496155694`（作者 QQ，技术合作与商业授权咨询） |
| QQ 群 | `628043364`（技术交流、问题反馈；**商业授权请走邮箱、官网或联系作者微信/QQ**） |
| 邮箱 | [2496155694@qq.com](mailto:2496155694@qq.com) |
| 作者官网（更多产品） | https://scale-os.hongmaple.top/ |
| 项目官网（GitHub Pages） | https://hongmaple0820.github.io/magpie-plugin-pack/ |
| 项目官网（Cloudflare 主站） | https://magpie-plugin-pack.hongmaple.top/ |
| GitHub 上游 | https://github.com/hongmaple0820/magpie-plugin-pack |

<p align="center">
  <img src="docs/assets/wechat-mp.png" alt="微信公众号：鸿枫技术栈" width="200" />
  <br/>
  <sub>微信公众号：<strong>鸿枫技术栈</strong></sub>
</p>

---

## 更新日志与路线图

- **版本更新说明**：[`CHANGELOG.md`](./CHANGELOG.md)（Keep a Changelog，中英双语，最新版本与 `package.json` 对齐）· 官网 [`#changelog`](https://hongmaple0820.github.io/magpie-plugin-pack/#changelog)
- **更新路线图**：[`ROADMAP.md`](./ROADMAP.md)（Now / Next / Later，路线图是方向不是承诺，已完成项回写更新日志）· 官网 [`#roadmap`](https://hongmaple0820.github.io/magpie-plugin-pack/#roadmap)

## 使用教程与常见问题

- **使用教程**：[`TUTORIAL.md`](./TUTORIAL.md)（前置条件 → 安装 → 登录验证 → HUD → 更新 / 卸载 → 开发者验证，中英双语）· 官网 [`#tutorial`](https://hongmaple0820.github.io/magpie-plugin-pack/#tutorial)
- **常见问题 FAQ**：[`FAQ.md`](./FAQ.md)（授权、环境、渠道、HUD、更新、卸载、非 TTY 与反馈渠道，中英双语）· 官网 [`#faq`](https://hongmaple0820.github.io/magpie-plugin-pack/#faq)

---

## ⭐ Star History

[![Star History Chart](https://api.star-history.com/svg?repos=hongmaple0820/magpie-plugin-pack&type=Date)](https://star-history.com/#hongmaple0820/magpie-plugin-pack&Date)

---

<p align="center">
  <sub>Magpie Plugin Pack · 由 鸿枫 (hongmaple) 构建 · <a href="https://github.com/hongmaple0820/magpie-plugin-pack">GitHub</a> · <a href="https://hongmaple0820.github.io/magpie-plugin-pack/">官网</a> · <a href="CHANGELOG.md">更新日志</a> · <a href="ROADMAP.md">路线图</a> · <a href="TUTORIAL.md">使用教程</a> · <a href="FAQ.md">常见问题</a> · <a href="https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb">知识库</a> · <a href="https://t.zsxq.com/6T5Eq">知识星球</a></sub>
</p>
