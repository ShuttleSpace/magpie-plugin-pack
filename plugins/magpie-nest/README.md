# 鹊巢 · magpie-nest

<p align="center"><img src="icon.svg" width="128" alt="鹊巢 logo"/></p>

**27 家网页版 AI 渠道**合订为一个 magpie / OpenCode 插件包：一次安装，27 个 provider 各自独立——宿主把入口导出的每个插件函数当独立插件运行（qoder 同款模式），每个渠道有自己的登录、自己的并发限制、自己的故障隔离。喜鹊爱收集亮闪闪的东西回巢，这个包就是 magpie 的巢。

```powershell
# npm 方式安装（推荐）
magpie plugin add magpie-nest

# 或从本地仓库安装
magpie plugin add "F:\path\to\magpie-plugin-pack\plugins\magpie-nest"
```

然后按渠道登录：`magpie plugin login <id>`。

## v0.3.0 核心亮点

- **Coding-Agent 工具调用桥（`lib/bridge/toolBridge.mjs`）**：所有网页逆向渠道（`deepseek-web` / `glm` / `kimi-web` / `qwen-web` / `qwen-ai` / `doubao` / `chatgpt-web`）支持完整多轮记忆与 OpenAI `tools`/`tool_calls` 流式/非流式桥接；`gemini-code-assist` 支持原生 `functionDeclarations` + `thoughtSignature` 续传。
- **RiskGuard v2 防封护栏 & 鹊楼联动**：单账号串行队列 + 拟人化随机抖动 + HTTP 200/4xx 业务风控与 402 额度耗尽识别 + 指数退避本地熔断（返回 `429 + Retry-After` 让宿主自动切号），并将脱敏冷却状态实时透传给 `magpie-hud`。
- **一键登录全覆盖**：10 家网页渠道支持跨平台浏览器 CDP 自动抓凭据（含过期 JWT 拒收、关窗秒退、多账号独立 `accountId`）；`gemini` / `trae` / `lobsterai` / `raccoon` / `loomy` 等均支持零抓包纯 API OAuth / 扫码 / 短信登录。

## 渠道一览（全部 27 家）

| provider id | 服务 | 登录方式 | 亮点 / 备注 |
| --- | --- | --- | --- |
| `inkstone` | 书生·端砚 | Windows 本机客户端一键导入，或网页 SSO | Orbit + TokenPlan 双通道、墨点额度 |
| `lobsterai` | LobsterAI | 本地自动回调 OAuth（推荐），或粘贴回跳 / Token | 18 模型动态目录、每日签到 |
| `zai-web` | Z.ai | 浏览器一键登录（推荐），或粘贴令牌 | OpenAI 兼容直通 |
| `opencode-free` | OpenCode Free | 一键启用（无输入） | 9 个匿名免费模型 |
| `glm` | 智谱清言 | 浏览器一键登录（推荐），或粘贴 `chatglm_refresh_token` | 自动续期、固定设备指纹、工具调用桥 |
| `qwen-ai` | Qwen AI | 浏览器一键登录（推荐），或粘贴令牌 | 整套 WAF Cookie + 工具调用桥 |
| `qwen-web` | 通义千问 | 浏览器一键登录（推荐），或粘贴 Cookie / ticket | 完整多轮记忆 + 思考分片 + 工具调用桥 |
| `kimi-web` | Kimi | 浏览器一键登录（推荐），或粘贴令牌 | gRPC-Web 帧封装 + 工具调用桥 |
| `doubao` | 豆包 | 浏览器一键登录（推荐），或粘贴 Cookie | 真浏览器 `pageStream` 通道 + 工具调用桥 |
| `loomy` | 讯飞 Loomy | 短信验证码登录（推荐），或粘贴会话令牌 | 动态目录 + 积分额度 + 每日签到 |
| `gemini-code-assist` | Gemini Code Assist | Google 本地回调 OAuth（推荐），或粘贴 JSON | 原生工具调用（`thoughtSignature`）+ 5h/7d 额度 |
| `perplexity` | Perplexity | 浏览器一键登录（推荐），或粘贴 Cookie | 整套 Cloudflare Cookie 保留 |
| `raccoon` | 商汤 Raccoon Work | 微信扫码轮询（推荐）、浏览器一键登录或粘贴令牌 | 动态目录 + 积分额度 + 自动续期 |
| `agnes` | Agnes AI | 粘贴 API Key | 文本模型 |
| `deepseek-web` | DeepSeek | 浏览器一键登录（推荐），或粘贴 token / JSON | 随包 sha3 wasm PoW + 延迟删会话 + 工具调用桥 |
| `chatgpt-web` | ChatGPT | 浏览器一键登录（推荐），或粘贴 token / JSON | ⚠️ 实验性；支持 `/f/conversation` 与真浏览器通道 |
| `qoder` | 阿里 Qoder 国际版 | 设备码 OAuth，或 PAT | 17 模型、COSY 加密信封 |
| `qoder-cn` | 阿里 Qoder 中国版 | 设备码 OAuth，或 PAT | 11 模型 |
| `trae-global` | 字节 TRAE 国际版 | 本地回调 OAuth（推荐），或粘贴 IDE 令牌 | 动态目录 + SOLO 协议 + 自动续期 |
| `trae-cn` | 字节 TRAE 中国版 | 本地回调 OAuth（推荐），或粘贴 IDE 令牌 | 动态目录 + SOLO 协议 + 自动续期 |
| `workbuddy-ai` | 腾讯 WorkBuddy 国际版 | 一键 OAuth，或粘贴令牌 | 21 模型 |
| `workbuddy` | 腾讯 WorkBuddy 中国版 | 一键 OAuth，或粘贴令牌 | 17 模型 |
| `codebuddy` | 腾讯 CodeBuddy 中国版 | 一键 OAuth，或粘贴令牌 | 腾讯开发助手通道 |
| `autoclaw` | 智谱 AutoClaw 国际版 | 一键 OAuth，或粘贴令牌 | 官方客户端指纹头 |
| `autoclaw-cn` | 智谱 AutoClaw 国内版 | 手机验证码登录，或粘贴令牌 | 托管加速通道 |
| `cline` | Cline | 设备码 OAuth（推荐），或粘贴 `workos:` 令牌 | 远端推荐模型目录 + 自动续期 |
| `minimax` | MiniMax Code（中国版） | 设备码 OAuth | Anthropic Messages 桥接 |

各渠道的协议细节与登录字段说明见 `lib/<渠道>/README.md`。

## 共同事实

- **全部是逆向网页协议**，非官方 API：上游改版随时可能失效；账号有限流/封禁风险，勿用主力号。
- **一次安装 = 27 个渠道插件**。不想要的渠道不登录即可，不影响其他渠道。
- **浏览器窗口**：ChatGPT、DeepSeek、豆包三个渠道在 magpie 的供应商编辑器里带「显示浏览器窗口」开关，打开后这次对话在本机浏览器窗口里跑，默认无头。浏览器可执行文件用环境变量 `MAGPIE_NEST_BROWSER` 指定，或用插件选项 `defaultEngine` 选（auto / chrome / edge / chromium / brave）。
- 与既有社区插件同 id 时（`inkstone`/`deepseek-web`/`chatgpt-web`），用 `magpie plugin use` 指定归属，本包不抢已登录的账号。

## 模型行的思考档位（variants）——改之前先看这里

插件 `config()` 里每个模型行的 `variants` **只取键**：`variants: Object.keys(m.variants ?? {})`
（magpie `internal/plugin/host.js:2357`），值整块丢弃，键直接当模型的档位名发给 DSH：

- 键必须落在梯队词里：`none` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max`
  （另有别名 `light`→`low`、`extra_high`→`xhigh`）。别的键永远匹配不上
  （`internal/agent/agents.go:969` `modelEffort`），DSH 里就看不到这一档。
- 命中 0 档，或**只命中 `none` 一档**时，`dshModelLevels` 直接返回 nil
  （`internal/agent/dsh.go:1935`）：模型在 DSH 里一个档位都没有。
- 所以 `variants` 必须是 `{ [档位词]: { reasoningEffort: 档位词 } }` 这种**对象**，
  不能是字符串数组（`Object.keys(["low","high"])` 得到 `["0","1"]`）；显示名当键也不行
  （`Extra`/`None` 都会被丢）。
- 我们模型行里的 `efforts` / `defaultEffort` / `alwaysThinks` 是**本包自己的**元数据
  （思考翻译、测试用），magpie 从不读；上游私有档位词（`on`、`default`）必须在这里
  翻译成梯队词，否则 UI 上无法选择。
- 回归防线：`test/channel-variants.test.mjs` 会遍历全部 27 个渠道，断言每条 `variants`
  都是梯队词对象。

## 已知限制

- `chatgpt-web`：协议层完整（sentinel 握手 + 本地 PoW/turnstile + 补丁流），但宿主无浏览器 TLS 指纹，上游拦截则无法工作。
- `agnes`：仅文本，图像/视频未实现。
- `loomy`：签到未移植。
- 各渠道图片输入均未实现。

## 测试

```bash
npm test          # 304 个单测，含合订包装载回归 pack-install.test.mjs
```

## 许可

MIT。协议事实参考 ChatLink（GPL-3.0）与社区插件的适配行为，代码为独立重写；`deepseek-web` 的 PoW 求解用 DeepSeek 网页客户端自带的 sha3 wasm（`assets/sha3_wasm_bg.wasm`）。
