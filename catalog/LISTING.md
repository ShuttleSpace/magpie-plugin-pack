# 鹊巢鹊楼插件包

> 一个装好 27 家 AI 渠道，一个把本机 Agent 的状态全画在桌面上。

**作者：** 鸿枫 / hongmaple · [作者官网](https://scale-os.hongmaple.top/) · 邮箱 2496155694@qq.com · 微信 mapleCx330 · 微信公众号「鸿枫技术栈」

[English](LISTING.en.md) · [在线文档](https://hongmaple0820.github.io/magpie-plugin-pack/#docs) · [使用教程](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/TUTORIAL.md) · [常见问题](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/FAQ.md) · [更新日志](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/CHANGELOG.md) · [GitHub](https://github.com/hongmaple0820/magpie-plugin-pack) · [问题反馈](https://github.com/hongmaple0820/magpie-plugin-pack/issues)

[![许可](https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF-Community_v2.0-10b981.svg)](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D_22-339933.svg)](https://nodejs.org/)
[![i18n](https://img.shields.io/badge/i18n-zh_%7C_en-0ea5e9.svg)](https://hongmaple0820.github.io/magpie-plugin-pack/#docs)
[![插件](https://img.shields.io/badge/%E6%8F%92%E4%BB%B6-2-6366f1.svg)](https://hongmaple0820.github.io/magpie-plugin-pack/#docs)
[![AI 渠道](https://img.shields.io/badge/AI_%E6%B8%A0%E9%81%93-27-0ea5e9.svg)](https://hongmaple0820.github.io/magpie-plugin-pack/#docs)
[![MCP Tools](https://img.shields.io/badge/MCP_Tools-10-8b5cf6.svg)](https://hongmaple0820.github.io/magpie-plugin-pack/#docs)
[![GitHub Star](https://img.shields.io/badge/GitHub_Star-magpie--plugin--pack-f59e0b.svg)](https://github.com/hongmaple0820/magpie-plugin-pack)

## 这是什么

Magpie Plugin Pack 包含两款互相独立、可单独安装的插件：**鹊巢（magpie-nest）** 把 27 家网页与 IDE AI 渠道合订为一个 OpenCode v1 插件包，一次安装、每个渠道独立登录与隔离，内置 Coding-Agent 工具桥接与 RiskGuard v2 防封护栏；**鹊楼（magpie-hud）** 是本机 AI 编码 Agent 的桌面 HUD，一边是给人看的面板（额度、用量、会话、消息、情报雷达、桌宠与 3D 热敏小票），一边是给 Agent 用的 10 个 MCP 工具。两款都提供完整中英双语，把散落的模型额度、会话、消息与花费收拢到眼前。

**适合谁：** 同时用多家 AI 编码渠道、又想看清本机 Agent 运行状态与花费的开发者；也适合想让多个 Agent 互相发消息、协作的团队。

## 为什么选它

- 一次安装两个互补插件：鹊巢收拢 27 家网页与 IDE AI 渠道，鹊楼把本机 Agent 的额度、用量、会话与消息画在桌面上
- 鹊巢渠道各自登录、独立并发、故障隔离，统一 `nest-*` 命名空间，不与已有插件冲突
- 鹊巢内置 Coding-Agent 工具桥接（多轮记忆 + `tools`/`tool_calls`）与 RiskGuard v2 防封护栏（串行队列 / 拟人抖动 / 风控识别 / 指数退避熔断），并与鹊楼实时共享冷却状态
- 鹊楼 105+ Agent 检测、27 类会话扫描、10 个 MCP 工具；面板 + 桌宠 + 3D 热敏算力小票
- 数据对不上就如实标注：`unpriced` 单列、不编造，`null` 就是 `null`
- 完整中英双语文档与平台清单，单一数据源自动同步，`npm test` 守护文档不漂移

## 界面预览

<table>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/magpie-hud-showcase.jpg" alt="鹊楼：悬浮 HUD、桌宠「小鹊」与总览面板" width="100%"/><br/><sub>鹊楼：悬浮 HUD、桌宠「小鹊」与总览面板</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/hud-panel-sessions.png" alt="鹊楼指挥台 · 会话视图" width="100%"/><br/><sub>鹊楼指挥台 · 会话视图</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/magpie-channels.jpg" alt="鹊巢：27 家 AI 渠道列表" width="100%"/><br/><sub>鹊巢：27 家 AI 渠道列表</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/receipt-thermal.jpg" alt="3D 热敏算力小票" width="100%"/><br/><sub>3D 热敏算力小票</sub></td>
  </tr>
</table>

## 关键信息

| 项目 | 内容 |
| --- | --- |
| 包名 / 版本 | `magpie-plugin-pack` · v0.5.0 |
| 插件 | `magpie-nest` (v0.5.0) · `magpie-hud` (v0.5.0) |
| 开源协议 | [Magpie Plugin Pack 社区许可协议 v2.0](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/LICENSE) — 发布的制品（npm 包、Release、文档）免费使用，含商业用途，无需申请；使用源码进行商业活动（fork、改造、再分发、白标托管）需付费书面授权；两种情形都必须保留署名与上游链接。 |
| 环境要求 | Node.js >= 22（仅交互式 CLI 与开发校验需要；插件本身不依赖 Node 运行时）<br/>Magpie 桌面应用及其 `magpie` 命令行工具<br/>OpenCode v1 插件包形态；Windows / macOS / Linux 均可运行（桌面 HUD 平台差异见鹊楼平台支持表） |
| 文档语言 | 简体中文 · English |
| 源码仓库 | [github.com/hongmaple0820/magpie-plugin-pack](https://github.com/hongmaple0820/magpie-plugin-pack) |
| 在线文档 | [hongmaple0820.github.io/magpie-plugin-pack/](https://hongmaple0820.github.io/magpie-plugin-pack/) |
| 使用教程 | [TUTORIAL.md](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/TUTORIAL.md) |
| 更新日志 | [CHANGELOG.md](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/CHANGELOG.md) · [ROADMAP.md](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/ROADMAP.md) |
| 问题反馈 | [github.com/hongmaple0820/magpie-plugin-pack/issues](https://github.com/hongmaple0820/magpie-plugin-pack/issues) |

## 插件一览

### 鹊巢 · 27 家 AI 渠道 · `magpie-nest` v0.5.0

> 一次安装，27 家网页与 IDE AI 渠道各自登录、各自隔离。

鹊巢把 27 家网页与 IDE AI 渠道合订为一个 OpenCode v1 插件包：一次安装，每个渠道作为独立插件运行，有自己的登录、并发限制与故障隔离。内置 Coding-Agent 工具桥接（7 家网页渠道支持多轮记忆与 OpenAI `tools`/`tool_calls`，Gemini Code Assist 原生 `functionDeclarations` + `thoughtSignature`）、RiskGuard v2 防封护栏（单账号串行队列、拟人抖动、风控与 402 识别、指数退避熔断，返回 `429 + Retry-After` 让宿主切号），并把脱敏冷却状态实时共享给鹊楼。

**核心能力**

- 27 家网页与 IDE AI 渠道一次安装，统一 `nest-*` 命名空间，各自登录、互不影响
- Coding-Agent 工具桥接：多轮记忆 + `tools`/`tool_calls` 流式与非流式
- RiskGuard v2：串行队列、拟人抖动、风控识别、指数退避熔断，与鹊楼实时联动
- 浏览器一键登录覆盖 10 家网页渠道，另有 OAuth / 设备码 / 扫码 / 短信登录
- 零第三方运行时依赖，随包 sha3 wasm 完成 DeepSeek PoW
- 中英双语说明与 27 家渠道逐一登录指引

**规模与事实：** 27 个渠道插件 · 0 第三方运行时依赖 · 1 次安装

**安装与上手命令：**

```bash
# 通过 magpie CLI 安装
magpie plugin add magpie-nest
# 克隆仓库后按需安装（可只装一个）
node scripts/magpie-pack.mjs install --plugin nest --yes
```

**文档：** [README](../plugins/magpie-nest/README.md) · [npm](https://www.npmjs.com/package/magpie-nest)

#### 27 家渠道一览

| 渠道 ID | 渠道 | 登录方式 | 备注 |
| --- | --- | --- | --- |
| `nest-inkstone` | 书生·端砚 | Windows 本机端砚客户端一键导入，或网页 SSO | Orbit Agent + TokenPlan 双通道、墨点用量 |
| `nest-lobsterai` | 有道 LobsterAI | 本地回调 OAuth（推荐），或粘贴回跳地址 / Token | 18 个模型动态目录、每日签到 |
| `nest-zai-web` | Z.ai 网页版 | 浏览器一键登录（推荐），或粘贴网页令牌 | OpenAI 兼容端点直通 |
| `nest-opencode-free` | OpenCode 免密免费通道 | 一键启用（无输入） | 9 个匿名免费模型 |
| `nest-glm` | 智谱清言网页版 | 浏览器一键登录（推荐），或粘贴 `chatglm_refresh_token` | 自动续期、工具调用桥 |
| `nest-qwen-ai` | Qwen AI 网页版 | 浏览器一键登录（推荐），或粘贴网页令牌 | 先建会话再发消息 + 工具调用桥 |
| `nest-perplexity` | Perplexity 网页版 | 浏览器一键登录（推荐），或粘贴会话 Cookie | SSE 差分补丁流 |
| `nest-kimi-web` | Kimi 网页版 | 浏览器一键登录（推荐），或粘贴访问令牌 | gRPC-Web 帧封装 + 工具调用桥 |
| `nest-qwen-web` | 通义千问网页版 | 浏览器一键登录（推荐），或粘贴 Cookie / `tongyi_sso_ticket` | 完整多轮记忆 + 思考分片 + 工具调用桥 |
| `nest-doubao` | 豆包网页版 | 浏览器一键登录（推荐），或粘贴 Cookie | 真浏览器 `pageStream` 通道 + 工具调用桥 |
| `nest-loomy` | 讯飞 Loomy | 手机短信验证码登录（推荐），或粘贴会话令牌 | 动态目录 + 积分额度 + 每日签到 |
| `nest-gemini-code-assist` | Gemini Code Assist | Google OAuth 本地回调（推荐），或粘贴凭据 JSON | 原生 Function Calling（含 `thoughtSignature`）+ 5h/7d 额度 |
| `nest-raccoon` | 商汤 Raccoon Work | 微信扫码纯 API 轮询（推荐）、浏览器一键登录或粘贴令牌 | 动态目录 + 积分余额 + 自动续期 |
| `nest-agnes` | Agnes AI | 粘贴 API Key | 文本模型 |
| `nest-deepseek-web` | DeepSeek 网页版 | 浏览器一键登录（推荐），或粘贴 token / 凭据 JSON | 随包 sha3 wasm PoW + 延迟删会话 + 工具调用桥 |
| `nest-chatgpt-web` | ChatGPT 网页版（实验性） | 浏览器一键登录（推荐），或粘贴 access token / 凭据 JSON | sentinel 握手 + 本地 PoW / turnstile + `/f/conversation` |
| `nest-qoder` | 阿里 Qoder 国际版 | 设备码 OAuth，或粘贴 PAT | 17 个模型，COSY 加密信封 |
| `nest-qoder-cn` | 阿里 Qoder 中国版 | 设备码 OAuth，或粘贴 PAT | 11 个模型，模型 key 与国际版不同 |
| `nest-trae-global` | 字节 TRAE 国际版 | 本地回调 OAuth（推荐），或粘贴 IDE 令牌 | SOLO 协议 + 自动续期 |
| `nest-trae-cn` | 字节 TRAE 中国版 | 本地回调 OAuth（推荐），或粘贴 IDE 令牌 | SOLO 协议 + 自动续期 |
| `nest-workbuddy-ai` | 腾讯 WorkBuddy 国际版 | OAuth 一键登录，或粘贴访问令牌 | 21 个模型 |
| `nest-workbuddy` | 腾讯 WorkBuddy 中国版 | OAuth 一键登录，或粘贴访问令牌 | 17 个模型 |
| `nest-codebuddy` | 腾讯 CodeBuddy 中国版 | OAuth 一键登录，或粘贴访问令牌 | 腾讯开发助手通道 |
| `nest-autoclaw` | 智谱 AutoClaw 国际版 | OAuth 一键登录（含滑块引导），或粘贴令牌 | 官方客户端指纹头 |
| `nest-autoclaw-cn` | 智谱 AutoClaw 国内版 | 手机验证码登录，或粘贴令牌 | 托管加速通道 |
| `nest-cline` | Cline | 浏览器设备码 OAuth（推荐），或粘贴 `workos:` 令牌 | 远端推荐模型目录 + 自动续期 |
| `nest-minimax` | MiniMax Code（中国版） | 设备码 OAuth | Anthropic Messages 桥接 |

**已知限制：**

- 全部 27 家渠道均为逆向网页协议，非官方 API；上游改版随时可能失效，账号存在限流 / 封禁风险，请勿使用主力账号。
- `nest-chatgpt-web` 为实验性渠道：宿主无浏览器 TLS 指纹时，上游拦截可能使其无法工作。
- `nest-agnes` 仅文本模型，图像 / 视频未实现；各渠道图片输入均未实现。
- `nest-loomy` 的签到尚未移植。

<table>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/magpie-channels.jpg" alt="鹊巢：Magpie 插件页里的 27 家渠道列表" width="100%"/><br/><sub>鹊巢：Magpie 插件页里的 27 家渠道列表</sub></td>
    <td></td>
  </tr>
</table>

### 鹊楼 · 桌面 HUD · `magpie-hud` v0.5.0

> 给本机 Agent 装一块仪表盘：额度、用量、会话、消息全在上面，还能反过来指挥 Agent。

鹊楼是本机 AI 编码 Agent 的桌面 HUD，一个插件两半：给人看的面板 + 给 Agent 用的 10 个 MCP 工具。面板展示额度（同心环 + 每窗口进度 + 24h 走势）、用量（24h/7d/30d 柱状图与花费）、会话与消息提醒、多源重置雷达与 AI 日报；数据优先读 magpie 请求账簿，缺失才回落转录扫描，对不上价的请求单列 `unpriced`、不编造。桌面侧由 Rust + 系统 WebView 绘制常驻悬浮窗，支持顶部横条 / 刘海双翼 / 圆形星环 / 侧边竖条四种形态、四边磁吸、桌宠「小鹊」与 3D 热敏算力小票。

**核心能力**

- 105+ Agent 检测（与 magpie 宿主全量对齐并动态同步 WSL），27 类本地会话扫描
- 10 个 MCP 工具：会话互通、额度、用量、HUD 设置、重置雷达、AI 日报与免费算力信息
- 额度面板：同心环、每窗口进度与重置倒计时、24h 走势、烧录率
- 用量与花费：24h / 7d / 30d / 90d，双口径透明对照，`unpriced` 单列
- 桌面悬浮 HUD：bar / notch / orb / dock 四形态、四边磁吸、多显示器与全屏退让、桌宠与 3D 热敏小票
- 消息投递链：队列发消息、跨客户端审批 / 回答提问，终态弹卡片提醒

**规模与事实：** 10 个 MCP 工具 · 105+ Agent 检测 · 27 类会话扫描

**安装与上手命令：**

```bash
# 通过 magpie CLI 安装
magpie plugin add magpie-hud
# 克隆仓库后按需安装（可只装一个）
node scripts/magpie-pack.mjs install --plugin hud --yes
```

**文档：** [README](../plugins/magpie-hud/README.md) · [npm](https://www.npmjs.com/package/magpie-hud)

#### 10 个 MCP 工具

| 工具 | 作用 |
| --- | --- |
| `list_sessions` | 列出本机可通信的 Agent 会话（id、客户端、目录、状态、可达性） |
| `send_message` | 向另一个 Agent 会话发消息（Claude Code / Codex 队列与其他 CLI 无头投递） |
| `start_session` | 为 Claude Code / Codex / OpenCode / MiMo Code / Gemini CLI / Qwen Code 启动新会话 |
| `get_message` | 查询已发消息的状态与接收方最终回答 |
| `list_quotas` | 读取本机 Agent 与全部已配置 magpie 渠道的额度、百分比与重置时间 |
| `get_usage_summary` | 汇总 24h / 7d / 30d / 90d 用量、花费、缓存命中与模型明细 |
| `update_hud_settings` | 读取或修改 HUD 形态、位置、主题、透明度、货币、隐私模式等设置 |
| `get_reset_radar` | 查看多源重置公告交叉核验的重置雷达 |
| `get_ai_briefing` | 获取 AI 日报与热点摘要，可按产品过滤 |
| `get_free_token_deals` | 扫描免费算力与免费额度信息 |

#### 平台支持

| 平台 | 桌面 HUD | 说明 |
| --- | --- | --- |
| Windows 10/11 x64 | 全功能 | 含托盘、点击穿透、松手瞬时磁吸、单实例置前 |
| macOS 12+ (Apple Silicon / Intel) | 可用 | 无边框透明、四形态、桌宠、托盘、点击穿透；松手磁吸退回 220ms 轮询 |
| Linux x64 | 可用 | 需系统已装 `libwebkit2gtk-4.1` 与 GTK3；无点击穿透、未启用托盘 |

**已知限制：**

- 桌面 HUD 平台能力有差异：Linux 不支持点击穿透且未启用托盘；macOS 松手磁吸退回 220ms 轮询结算。
- 运行时依赖一个轻量包 `fzstd`（zstd 转录解压）；引擎加载失败时仅降级面板，10 个 MCP 工具仍可用。
- 所有数据只在本机读取；转录来源缺少单价的请求 cost 为 `null`，对不上价的请求单列 `unpriced` 并排除出金额。
- 从本机仓库安装且工作区不干净时，`update` 不会执行 `git pull --ff-only`，以免覆盖你的改动。

<table>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/hud-panel-sessions.png" alt="鹊楼指挥台 · 会话视图" width="100%"/><br/><sub>鹊楼指挥台 · 会话视图</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/view-quotas.jpg" alt="额度视图（同心环与每窗口进度）" width="100%"/><br/><sub>额度视图（同心环与每窗口进度）</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/view-usage.png" alt="用量与性能视图（双口径透明对照）" width="100%"/><br/><sub>用量与性能视图（双口径透明对照）</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/view-intel-radar.png" alt="情报雷达（多源交叉核验）" width="100%"/><br/><sub>情报雷达（多源交叉核验）</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/receipt-thermal.jpg" alt="3D 热敏算力小票" width="100%"/><br/><sub>3D 热敏算力小票</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/docs/assets/settings-pet-skins.jpg" alt="设置 · 桌宠皮肤与情绪预览" width="100%"/><br/><sub>设置 · 桌宠皮肤与情绪预览</sub></td>
  </tr>
</table>

## 5 分钟上手

### 准备环境

需要 **Node.js >= 22**（交互式 CLI 与开发校验用）、**Magpie 桌面应用**及其 `magpie` 命令行工具。确认两项都在：

```bash
node --version    # 应为 v22.x 或更高
magpie plugin     # 能列出插件说明即表示 CLI 可用
```

### 安装插件（可只装一个）

两款插件互相独立。用 `magpie` 直接安装，或克隆仓库后用统一 CLI 安装：

```bash
# 方式一：通过 magpie CLI 安装（推荐）
magpie plugin add magpie-nest
magpie plugin add magpie-hud

# 方式二：克隆仓库后按需安装
git clone https://github.com/hongmaple0820/magpie-plugin-pack.git
cd magpie-plugin-pack
node scripts/magpie-pack.mjs install --plugin nest --yes
node scripts/magpie-pack.mjs install --plugin hud --yes
```

### 登录第一个渠道并验证（鹊巢）

每个渠道独立登录、互不影响；不登录的渠道不会干扰已登录渠道。以书生·端砚为例：

```bash
magpie plugin login nest-inkstone   # 按提示完成登录
magpie provider test nest-inkstone  # 用小请求验证连通性
magpie quota                        # 查看额度 / 余额
magpie plugin                       # 查看插件、账号与模型
```

### 打开鹊楼桌面 HUD 并连接 Agent

装上 `magpie-hud` 后桌面会出现常驻悬浮 HUD，点击可展开面板；在 Magpie → 插件 → 已安装 → 鹊楼 → 设置里切换形态、桌宠皮肤、货币与隐私显示。同一套数据经 magpie 插件工具服务器（`/mcp/magpie/tools`）暴露为 10 个 MCP 工具（共享服务器上工具名带 `magpie-hud_` 前缀）。如果 HUD 没出现，先确认插件已启用并做体检：

```bash
magpie plugin
node scripts/magpie-pack.mjs status
node scripts/magpie-pack.mjs doctor
```

### 更新与体检

`update` 会先预览「当前 → 最新」再确认执行；本地仓库只有在工作区干净时才执行 `git pull --ff-only`。

```bash
node scripts/magpie-pack.mjs update --check-only   # 仅检查是否有新版本
node scripts/magpie-pack.mjs update
node scripts/magpie-pack.mjs doctor   # 13 维环境体检
node scripts/magpie-pack.mjs heal     # 一键自愈
```

### 卸载（默认保留个人数据）

卸载默认保留 `~/.magpie-agents` 下的个人设置与历史统计，重装后自动恢复；只有显式 `--purge-data` 才会清除，且需要二次确认。

```bash
node scripts/magpie-pack.mjs uninstall --dry-run   # 只预览，不删除
node scripts/magpie-pack.mjs uninstall
node scripts/magpie-pack.mjs uninstall --yes --purge-data   # 彻底清除数据（谨慎）
```

更完整的步骤、排障与开发者验证见 [完整使用教程](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/TUTORIAL.md)

## 常见问题（FAQ）

### 免费吗？能商用吗？

发布的制品（npm 包、Release、文档）免费使用，含企业内部与商业项目，无需申请；若要拿源码做商业用途（fork、改造、再分发、白标托管），需付费书面授权。两种情形都需保留署名与上游链接，全文见 LICENSE。

### 需要什么环境？

Node.js >= 22（交互式 CLI 与校验用）、Magpie 桌面应用与 `magpie` CLI；插件采用 OpenCode v1 插件包形态。桌面 HUD 支持 Windows 10/11 x64（全功能）、macOS 12+、Linux x64（需 `libwebkit2gtk-4.1` 与 GTK3，无托盘）。

### 鹊巢用的是官方 API 吗？有封号风险吗？

不是。27 家渠道均为逆向网页协议，非官方 API：上游改版可能随时失效，账号存在限流或封禁风险，请勿使用主力账号。RiskGuard v2 已内置串行队列、拟人抖动、风控识别与指数退避熔断，但不能消除风险。

### 会和我已经装过的插件冲突吗？

不会。鹊巢 27 个渠道统一使用 `nest-*` 独立命名空间，与已有社区插件完全隔离，互不覆盖凭据与配置；若同 id 的社区插件已安装，用 `magpie plugin use` 指定归属。

### 鹊楼的数据从哪来？会编造没有的数据吗？

用量优先读 magpie 请求账簿，缺失才回落到本地转录扫描；额度来自厂商接口与 magpie 状态。对不上单价的请求单列 `unpriced` 并从金额中排除，转录来源没有单价的 cost 为 `null`，不编造。数据只在本机读取与展示。

### 鹊楼面板 / HUD 不显示怎么办？

先运行 `magpie plugin` 确认插件已启用，再运行 `node scripts/magpie-pack.mjs status` 与 `doctor`。引擎加载失败（通常是 `fzstd` 依赖损坏）时只会降级面板，10 个 MCP 工具仍可用。

### 卸载会删除我的数据吗？

默认保留 `~/.magpie-agents` 下的个人设置与历史统计，重装后自动恢复；只有显式传入 `--purge-data` 才会清除，且需要输入 PURGE 二次确认（非交互模式还要 `--yes`）。

### 怎么更新？文档如何保持同步？

运行 `node scripts/magpie-pack.mjs update --check-only` 查看是否有新版本，再执行 `update`。本页与各平台清单由单一数据源 `catalog/source.json` 自动生成，`npm run docs:sync` 重新生成，`npm run marketplace:check`（也在 `npm test` 中）在漂移时报错。

### 问题反馈与商业授权走哪里？

Bug 与功能需求请发 GitHub Issues；商业授权、合作与私事请发邮件 2496155694@qq.com 或加微信 mapleCx330。QQ 群 628043364 仅限技术交流。

还有疑问？看 [FAQ](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/FAQ.md) 或直接提 [Issue](https://github.com/hongmaple0820/magpie-plugin-pack/issues)。

## 社区 / Community

- **开源协议：** [Magpie Plugin Pack 社区许可协议 v2.0](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/LICENSE) — 发布的制品（npm 包、Release、文档）免费使用，含商业用途，无需申请；使用源码进行商业活动（fork、改造、再分发、白标托管）需付费书面授权；两种情形都必须保留署名与上游链接。
- **文档与官网：** [hongmaple0820.github.io/magpie-plugin-pack/](https://hongmaple0820.github.io/magpie-plugin-pack/) · [使用教程](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/TUTORIAL.md)
- **问题反馈：** [github.com/hongmaple0820/magpie-plugin-pack/issues](https://github.com/hongmaple0820/magpie-plugin-pack/issues)
- **作者：** 鸿枫 / hongmaple · [作者官网](https://scale-os.hongmaple.top/) · 商业授权 / 联系邮箱: 2496155694@qq.com
- **微信公众号：** 鸿枫技术栈 · **微信：** mapleCx330 · **QQ：** 2496155694 · **QQ 群（仅限技术交流）：** 628043364
- **B 站：** https://space.bilibili.com/435181713 · **X (Twitter)：** https://x.com/hongmaple0820
- **更新日志：** [CHANGELOG.md](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/CHANGELOG.md) · **路线图：** [ROADMAP.md](https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/ROADMAP.md)

> ⭐ **如果鹊巢鹊楼帮你省了事，欢迎去仓库点一个 Star ⭐ —— 这是作者继续维护的最大动力。**

[⭐ Star magpie-plugin-pack on GitHub](https://github.com/hongmaple0820/magpie-plugin-pack)
