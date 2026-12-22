(() => {
  // GitHub Pages 镜像 + Cloudflare Pages 自定义域名主站两个入口统一来自 docs/site-links.js。
  // index.html 里保留静态 URL 兜底（脚本失效也能点），加载成功后按单一数据源覆盖。
  const SITE_LINKS = (typeof window !== 'undefined' && window.MAGPIE_SITE_LINKS) || {
    githubPages: 'https://hongmaple0820.github.io/magpie-plugin-pack/',
    cloudflare: 'https://magpie-plugin-pack.hongmaple.top/',
    repository: 'https://github.com/hongmaple0820/magpie-plugin-pack',
  }
  if (typeof document !== 'undefined') {
    const FOOTER_LINKS = { 'github-pages': SITE_LINKS.githubPages, cloudflare: SITE_LINKS.cloudflare }
    for (const [key, href] of Object.entries(FOOTER_LINKS)) {
      document.querySelectorAll(`[data-site-link="${key}"]`).forEach((link) => { link.href = href })
    }
  }
  const REPO_URL = SITE_LINKS.repository
  const KB_URL = 'https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb'
  // 版本与路线图/更新日志都来自 docs/releases.js（单一数据源），与 package.json 对齐
  const RELEASES = (typeof window !== 'undefined' && window.MAGPIE_RELEASES) || { version: '0.4.0', updated: '', roadmap: [], changelog: [] }
  const GUIDES = (typeof window !== 'undefined' && window.MAGPIE_GUIDES) || {
    tutorial: { zh: { intro: '', steps: [], outro: '' }, en: { intro: '', steps: [], outro: '' } },
    faq: { zh: [], en: [] },
  }
  const DOCS = (typeof window !== 'undefined' && window.MAGPIE_DOCS) || {
    version: '0.4.0', meta: [], files: {},
  }
  const VERSION = String(RELEASES.version || '0.4.0')
  // 存储键保持历史值，避免老访客的主题/语言偏好丢失
  const STORAGE_LANG = 'magpie.pack.site.lang'
  const STORAGE_THEME = 'magpie.pack.site.theme'

  const ICONS = {
    'magpie-nest': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#1b1a15"/><path d="M68 76 C56 62 46 48 38 36 C33 29 30 24 26 19 C33 23 38 29 44 37 C52 49 60 60 72 70 Z" fill="#7ec8bd"/><ellipse cx="74" cy="66" rx="17" ry="14" fill="#f4f0e5"/><path d="M56 59 Q68 51 83 57 Q76 67 63 68 Q55 65 56 59 Z" fill="#1b1a15"/><circle cx="88" cy="50" r="12" fill="#1b1a15"/><circle cx="92" cy="48" r="2.2" fill="#d9a066"/><path d="M99 48 L110 51.5 L99 55 Z" fill="#d9a066"/><path d="M20 90 Q64 82 108 90 Q104 112 64 116 Q24 112 20 90 Z" fill="#9a4a12"/><ellipse cx="42" cy="88" rx="7.5" ry="6.5" fill="#e0c48a"/><ellipse cx="64" cy="92" rx="9" ry="7" fill="#7ec8bd"/><ellipse cx="84" cy="88" rx="7" ry="6" fill="#c8c1ab"/></svg>`,
    'magpie-hud': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#1b1a15"/><circle cx="64" cy="53" r="27" fill="none" stroke="#f4f0e5" stroke-opacity=".18" stroke-width="5"/><circle cx="64" cy="53" r="27" fill="none" stroke="#7ec8bd" stroke-width="5" stroke-linecap="butt" stroke-dasharray="122 170" transform="rotate(-90 64 53)"/><path d="M24 93 Q64 78 104 93 L94 97 Q64 86 34 97 Z" fill="#7ec8bd"/><path d="M36 95 L92 95 L88 107 L40 107 Z" fill="#23231c" stroke="#7ec8bd" stroke-opacity=".5" stroke-width="1.5"/><rect x="49" y="98" width="8" height="6" fill="#e0c48a"/><rect x="60" y="98" width="8" height="6" fill="#e0c48a" opacity=".8"/><rect x="71" y="98" width="8" height="6" fill="#7ec8bd"/><path d="M47 58 Q58 45 77 44 Q70 54 59 60 L51 65 Z" fill="#f4f0e5"/><circle cx="71" cy="47" r="1.8" fill="#d9a066"/></svg>`,
  }

  const PLUGINS = [
    {
      id: 'magpie-nest',
      version: VERSION,
      depsLabel: { en: '0 runtime deps', zh: '零运行依赖' },
      testCmd: 'npm --workspace=plugins/magpie-nest test && npm run smoke:nest',
      installCmd: 'magpie plugin add "<path-to-repo>/plugins/magpie-nest"',
      en: {
        title: 'Magpie Nest (鹊巢)',
        subtitle: 'plugins/magpie-nest · 27 web-session & IDE channels',
        summary: 'One zero-dependency omnibus package exporting 27 isolated nest-* AI providers — each signed in independently, with the Coding-Agent Tool Bridge, RiskGuard v2 anti-ban guardrails and one-click browser / OAuth login.',
        tags: ['27 Channels', 'nest-* Isolated', 'Tool Bridge', 'RiskGuard v2'],
        highlights: [
          '10 web-session channels with zero-dependency CDP one-click browser login (Chrome/Edge auto-discovery, proxy passthrough, multi-account pools)',
          '5 pure-API automated OAuth / WeChat QR / SMS flows (Gemini Code Assist, TRAE CN/Global, LobsterAI, Raccoon, Loomy)',
          'Coding-Agent Tool Bridge (lib/bridge/toolBridge.mjs) adds tools / tool_calls and multi-turn memory to web channels',
          'RiskGuard v2 strict serialization (maxConcurrency: 1), jitter, 429 + Retry-After failover, and HUD cooldown sync',
        ],
        quickSample: `magpie plugin login nest-inkstone\nmagpie provider test nest-inkstone\nmagpie quota`,
      },
      zh: {
        title: '鹊巢 · magpie-nest',
        subtitle: 'plugins/magpie-nest · 27 家网页版 / IDE AI 渠道',
        summary: '零运行时依赖的 27 渠道合订包，统一使用 nest-* 独立命名空间；一次安装、各自登录互不影响，内置 Coding-Agent 工具调用桥、RiskGuard v2 防封护栏与一键浏览器 / OAuth 登录。',
        tags: ['27 家渠道', 'nest-* 零冲突', '工具调用桥', 'RiskGuard v2'],
        highlights: [
          '10 家网页渠道支持零依赖手写 CDP 一键弹窗抓令牌，自动发现 Chrome/Edge、透传代理并支持同渠道多账号池',
          '5 家纯 API 自动化 OAuth / 微信扫码 / 短信登录（Gemini Code Assist、TRAE 国内外、LobsterAI、Raccoon、Loomy）',
          '内置 Coding-Agent 工具调用桥（lib/bridge/toolBridge.mjs），让网页渠道具备 tools / tool_calls 与多轮记忆',
          'RiskGuard v2 单账号严格串行、拟人抖动、429 + Retry-After 自动切号，并实时同步冷却状态到鹊楼 HUD',
        ],
        quickSample: `magpie plugin login nest-inkstone\nmagpie provider test nest-inkstone\nmagpie quota`,
      },
    },
    {
      id: 'magpie-hud',
      version: VERSION,
      depsLabel: { en: '1 dep (fzstd)', zh: '1 个依赖 (fzstd)' },
      testCmd: 'npm --workspace=plugins/magpie-hud test && npm --workspace=plugins/magpie-hud run check',
      installCmd: 'magpie plugin add "<path-to-repo>/plugins/magpie-hud"',
      en: {
        title: 'Magpie HUD (鹊楼)',
        subtitle: 'plugins/magpie-hud · desktop HUD + 7 MCP tools',
        summary: 'One plugin, two halves sharing one honest data engine: an always-on-top native Desktop HUD and web dashboard (105+ host-aligned agents, 27 session scanners, quota rings, 3D thermal receipt) plus 7 MCP tools.',
        tags: ['105+ Agents', '27 Scanners', '7 MCP Tools', 'Rust + WebView2'],
        highlights: [
          'Full parity with host magpie: 105+ agent definitions, dynamic WSL sync, and 27 local session scanners with strict mtime honesty invariants',
          'Provider quota ring cards, burn rate, smart failover recommendations, 24h/7d/30d/90d cost tracking (unpriced kept explicit), and RiskGuard status',
          '7 MCP tools: list_sessions, send_message, start_session, get_message, list_quotas, get_usage_summary, update_hud_settings',
          'Windows native shell (Rust + WebView2 default, Go Win32 GDI fallback) plus a DSH companion channel for in-panel approval replies',
        ],
        quickSample: `# Verify honesty invariants & npm pack tarball\nnpm --workspace=plugins/magpie-hud run check\n\n# Start standalone HUD tests\nnpm --workspace=plugins/magpie-hud test`,
      },
      zh: {
        title: '鹊楼 · magpie-hud',
        subtitle: 'plugins/magpie-hud · 桌面悬浮 HUD + 7 个 MCP 工具',
        summary: '一个插件两半、共用同一套诚实数据引擎：Windows 常驻桌面悬浮 HUD 与总览面板（105+ Agent 对齐、27 类本地会话扫描、全渠道额度环、3D 热敏算力小票）+ 面向任意 MCP Agent 的 7 个工具。',
        tags: ['105+ Agents', '27 类扫描器', '7 个 MCP 工具', 'Rust + WebView2'],
        highlights: [
          '与宿主 magpie 全量对齐：105+ Agent 定义 + 动态同步 WSL 实例，27 类本地会话扫描严格遵循 mtime 诚实口径',
          '全量渠道额度环卡、烧录率、智能切号推荐、24h/7d/30d/90d 花费统计（对不上价的请求单列 unpriced）与风控冷却视图',
          '7 个 MCP 工具：list_sessions / send_message / start_session / get_message / list_quotas / get_usage_summary / update_hud_settings',
          'Windows 原生桌面壳（Rust + WebView2 默认 + Go Win32 GDI 兜底），并支持安装 DSH 伴生插件在面板侧直接代答审批',
        ],
        quickSample: `# 校验诚实不变量与发布包完整性\nnpm --workspace=plugins/magpie-hud run check\n\n# 运行 magpie-hud 单元测试\nnpm --workspace=plugins/magpie-hud test`,
      },
    },
  ]

  const CHANNELS = [
    { id: 'nest-inkstone', mode: 'direct', badge: 'CN', en: { name: 'Shusheng Inkstone', detail: 'Orbit Agent + TokenPlan API dual channel & credit usage', login: 'Windows client one-click import / Web SSO' }, zh: { name: '书生·端砚', detail: 'Orbit Agent + TokenPlan API 双通道与墨点用量', login: 'Windows 本机端砚一键导入 / 网页 SSO' } },
    { id: 'nest-lobsterai', mode: 'oauth', badge: 'CN', en: { name: 'Youdao LobsterAI', detail: '18 models (DeepSeek V4, Kimi K2.x, Qwen3, MiniMax M3, GLM-5.x), daily check-in', login: 'Loopback OAuth / redirect token' }, zh: { name: '有道 LobsterAI', detail: '18 个模型（DeepSeek V4 / Kimi / Qwen3 / GLM-5.x），每日签到', login: '一键本地回调 OAuth / 粘贴令牌' } },
    { id: 'nest-zai-web', mode: 'browser', badge: 'Global', en: { name: 'Z.ai Web', detail: 'GLM-5.3 / 5.2 / 5.1 / 5 OpenAI-compatible passthrough', login: 'One-click browser login / token' }, zh: { name: 'Z.ai 网页版', detail: 'GLM-5.3 / 5.2 / 5.1 / 5，OpenAI 兼容直通', login: '浏览器一键登录 / 粘贴令牌' } },
    { id: 'nest-opencode-free', mode: 'direct', badge: 'Free', en: { name: 'OpenCode Free Pool', detail: '9 anonymous pool models, zero account or key required', login: 'One-click enable (no input)' }, zh: { name: 'OpenCode 免密通道', detail: '9 个匿名池免费模型，无需账号与密钥', login: '一键启用（无输入）' } },
    { id: 'nest-glm', mode: 'browser', badge: 'CN', en: { name: 'Zhipu ChatGLM Web', detail: 'GLM-5.3 / 5.2 / 5, signed requests + cumulative stream + Tool Bridge', login: 'One-click browser login / refresh token' }, zh: { name: '智谱清言网页版', detail: 'GLM-5.3 / 5.2 / 5，签名请求 + 累积流 + 工具调用桥', login: '浏览器一键登录 / refresh_token' } },
    { id: 'nest-qwen-ai', mode: 'browser', badge: 'Global', en: { name: 'Qwen AI Web (chat.qwen.ai)', detail: '10 models, session-then-message + Tool Bridge', login: 'One-click browser login / web token' }, zh: { name: 'Qwen AI 国际网页版', detail: '10 个模型，先建会话再发消息 + 工具调用桥', login: '浏览器一键登录 / 粘贴令牌' } },
    { id: 'nest-perplexity', mode: 'browser', badge: 'Global', en: { name: 'Perplexity Web', detail: '11 models (Sonar / GPT-5.4 / Claude / Gemini / Grok), SSE patch stream', login: 'One-click browser login / session cookie' }, zh: { name: 'Perplexity 网页版', detail: '11 个模型（Sonar / GPT-5.4 / Claude / Gemini / Grok），SSE 差分流', login: '浏览器一键登录 / 会话 Cookie' } },
    { id: 'nest-kimi-web', mode: 'browser', badge: 'CN', en: { name: 'Kimi Web', detail: 'K3 / K2.7-Code / K2.6 / K2.5, gRPC-Web framing + Tool Bridge', login: 'One-click browser login / access token' }, zh: { name: 'Kimi 网页版', detail: 'K3 / K2.7-Code / K2.6 / K2.5，gRPC-Web 封装 + 工具调用桥', login: '浏览器一键登录 / access_token' } },
    { id: 'nest-qwen-web', mode: 'browser', badge: 'CN', en: { name: 'Tongyi Qianwen Web', detail: '9 Qwen3 models, full multi-turn memory + reasoning + Tool Bridge', login: 'One-click browser login / cookie' }, zh: { name: '通义千问网页版', detail: '9 个 Qwen3 模型，完整多轮记忆 + 思考分片 + 工具调用桥', login: '浏览器一键登录 / Cookie' } },
    { id: 'nest-doubao', mode: 'browser', badge: 'CN', en: { name: 'Doubao Web', detail: 'Real-browser pageStream/pageRequest + multi-turn memory + Tool Bridge', login: 'One-click browser login / cookie' }, zh: { name: '豆包网页版', detail: '真浏览器 pageStream/pageRequest + 多轮记忆 + 工具调用桥', login: '浏览器一键登录 / Cookie' } },
    { id: 'nest-loomy', mode: 'oauth', badge: 'CN', en: { name: 'iFlytek Loomy', detail: '8 models + dynamic catalog + points quota + daily check-in', login: 'SMS verification / session token' }, zh: { name: '讯飞 Loomy', detail: '8 个模型 + 动态目录 + 积分额度 + 每日自动签到', login: '手机短信验证码 / 会话令牌' } },
    { id: 'nest-gemini-code-assist', mode: 'oauth', badge: 'Global', en: { name: 'Gemini Code Assist', detail: 'v1internal native Function Calling (thoughtSignature) + 5h/7d quota', login: 'Google loopback OAuth / JSON' }, zh: { name: 'Gemini Code Assist', detail: 'v1internal 原生 Function Calling（含 thoughtSignature）+ 5h/7d 额度', login: 'Google 本地回调 OAuth / 凭据 JSON' } },
    { id: 'nest-raccoon', mode: 'oauth', badge: 'CN', en: { name: 'SenseTime Raccoon Work', detail: 'Dynamic catalog + points balance + auto-refresh', login: 'WeChat QR polling / browser / token' }, zh: { name: '商汤 Raccoon Work', detail: '动态模型目录 + 积分余额额度 + 自动续期', login: '微信扫码纯 API 轮询 / 浏览器 / 令牌' } },
    { id: 'nest-agnes', mode: 'direct', badge: 'Global', en: { name: 'Agnes AI', detail: 'Text models via API key (image/video not implemented)', login: 'Paste API key' }, zh: { name: 'Agnes AI', detail: '文本模型通道（图像/视频未实现）', login: '粘贴 API Key' } },
    { id: 'nest-deepseek-web', mode: 'browser', badge: 'CN', en: { name: 'DeepSeek Web', detail: 'Bundled sha3 PoW wasm + deferred cleanup + Tool Bridge', login: 'One-click browser login / token JSON' }, zh: { name: 'DeepSeek 网页版', detail: '随包 sha3 PoW wasm + 延迟会话清理 + 工具调用桥', login: '浏览器一键登录 / 令牌 JSON' } },
    { id: 'nest-chatgpt-web', mode: 'browser', badge: 'Exp', en: { name: 'ChatGPT Web (experimental)', detail: 'Sentinel handshake + local PoW/turnstile + /f/conversation + Tool Bridge', login: 'One-click browser login / access token' }, zh: { name: 'ChatGPT 网页版（实验性）', detail: 'sentinel 握手 + 本地 PoW/turnstile + /f/conversation + 工具桥', login: '浏览器一键登录 / access token' } },
    { id: 'nest-qoder', mode: 'oauth', badge: 'Global', en: { name: 'Alibaba Qoder Global', detail: 'qoder.com · 17 models, COSY encrypted envelope', login: 'Device-code OAuth / PAT' }, zh: { name: '阿里 Qoder 国际版', detail: 'qoder.com · 17 个模型，COSY 加密信封', login: '设备码 OAuth / 粘贴 PAT' } },
    { id: 'nest-qoder-cn', mode: 'oauth', badge: 'CN', en: { name: 'Alibaba Qoder China', detail: 'qoder.cn · 11 models (qmodel_* family)', login: 'Device-code OAuth / PAT' }, zh: { name: '阿里 Qoder 中国版', detail: 'qoder.cn · 11 个模型（qmodel_* 族）', login: '设备码 OAuth / 粘贴 PAT' } },
    { id: 'nest-trae-global', mode: 'oauth', badge: 'Global', en: { name: 'ByteDance TRAE Global', detail: 'trae.ai · ~67 models, SOLO protocol + auto-refresh', login: 'Loopback OAuth / IDE token' }, zh: { name: '字节 TRAE 国际版', detail: 'trae.ai · 实测 67 个模型，SOLO 协议 + 自动续期', login: '一键本地回调 OAuth / IDE 令牌' } },
    { id: 'nest-trae-cn', mode: 'oauth', badge: 'CN', en: { name: 'ByteDance TRAE China', detail: 'trae.cn · ~88 models, SOLO protocol + auto-refresh', login: 'Loopback OAuth / IDE token' }, zh: { name: '字节 TRAE 中国版', detail: 'trae.cn · 实测 88 个模型，SOLO 协议 + 自动续期', login: '一键本地回调 OAuth / IDE 令牌' } },
    { id: 'nest-workbuddy-ai', mode: 'oauth', badge: 'Global', en: { name: 'Tencent WorkBuddy Global', detail: 'workbuddy.ai · 21 models, OpenAI-compatible', login: 'One-click OAuth / token' }, zh: { name: '腾讯 WorkBuddy 国际版', detail: 'workbuddy.ai · 21 个模型，OpenAI 兼容', login: 'OAuth 一键登录 / 粘贴令牌' } },
    { id: 'nest-workbuddy', mode: 'oauth', badge: 'CN', en: { name: 'Tencent WorkBuddy China', detail: 'workbuddy.cn · 17 models via copilot.tencent.com', login: 'One-click OAuth / token' }, zh: { name: '腾讯 WorkBuddy 中国版', detail: 'workbuddy.cn · 17 个模型（copilot.tencent.com）', login: 'OAuth 一键登录 / 粘贴令牌' } },
    { id: 'nest-codebuddy', mode: 'oauth', badge: 'CN', en: { name: 'Tencent CodeBuddy China', detail: 'copilot.tencent.com · dedicated CodeBuddy product slot', login: 'One-click OAuth / token' }, zh: { name: '腾讯 CodeBuddy 中国版', detail: 'copilot.tencent.com · 与 WorkBuddy 同协议独立产品', login: 'OAuth 一键登录 / 粘贴令牌' } },
    { id: 'nest-autoclaw', mode: 'oauth', badge: 'Global', en: { name: 'Zhipu AutoClaw Global', detail: 'autoglm.ai · 4 models with official client fingerprint headers', login: 'One-click OAuth / token' }, zh: { name: '智谱 AutoClaw 国际版', detail: 'autoglm.ai · 4 个模型，官方客户端指纹头', login: 'OAuth 一键登录 / 粘贴令牌' } },
    { id: 'nest-autoclaw-cn', mode: 'oauth', badge: 'CN', en: { name: 'Zhipu AutoClaw China', detail: 'zhipuai.cn · 4 models for mainland accounts', login: 'SMS login / token' }, zh: { name: '智谱 AutoClaw 国内版', detail: 'zhipuai.cn · 4 个模型，国内独立账号体系', login: '手机验证码登录 / 粘贴令牌' } },
    { id: 'nest-cline', mode: 'oauth', badge: 'Global', en: { name: 'Cline', detail: 'OpenAI-compatible dynamic catalog (Free / Recommended / Cline Pass)', login: 'Device-code OAuth / workos token' }, zh: { name: 'Cline', detail: 'OpenAI 兼容，动态拉取免费 / 推荐 / Cline Pass 模型目录', login: '浏览器设备码 OAuth / workos 令牌' } },
    { id: 'nest-minimax', mode: 'oauth', badge: 'CN', en: { name: 'MiniMax Code China', detail: 'Anthropic Messages bridge · M3.1-Flash / M3 / M2.7-highspeed / M2.7', login: 'Device-code OAuth' }, zh: { name: 'MiniMax Code 中国版', detail: 'Anthropic Messages 端点，M3.1-Flash / M3 / M2.7 系列', login: '设备码 OAuth' } },
  ]

  const UI = {
    en: {
      navOverview: 'Overview',
      navPlugins: 'Packages',
      navReceipt: 'Receipt',
      navChannels: 'Channels',
      navInstall: 'Install',
      navContrib: 'Contributing',
      navRoadmap: 'Roadmap',
      navChangelog: 'Changelog',
      navCommunity: 'Community',
      navTutorial: 'Tutorial',
      navFaq: 'FAQ',
      navDocs: 'Docs',
      navFeedback: 'Feedback',
      navSponsor: 'Sponsor',
      navMore: 'More',
      navOpen: 'Open navigation menu',
      navClose: 'Close navigation menu',
      navTitle: 'Contents',

      secTagOverview: 'OVERVIEW',
      secTagPackages: 'PACKAGES',
      secTagReceipt: 'LIVE DEMO',
      receiptTitle: '3D thermal compute receipt — live, same engine as the HUD',
      receiptDesc: 'Not a screenshot: the exact WebGL receipt from Magpie HUD\'s overview panel runs right here — Verlet paper physics, thermal / cyber themes, zoom, copy, PNG export and print. The numbers below are sample data.',
      receiptNote: 'Drag the lower paper to bend or flick · wheel / +− to zoom · switch period, scope and theme in the card',
      secTagChannels: 'CATALOG',
      secTagInstall: 'COMMANDS',
      secTagPrinciples: 'PRINCIPLES',
      secTagRoadmap: 'ROADMAP',
      secTagChangelog: 'CHANGELOG',
      secTagCommunity: 'COMMUNITY',
      secTagTutorial: 'TUTORIAL',
      secTagDocs: 'DOCS',
      secTagFeedback: 'FEEDBACK',
      secTagFaq: 'FAQ',
      secTagSponsor: 'SPONSORSHIP',

      sponsorRibbonTag: 'PARTNER',
      sponsorRibbonTitle: 'OpenDesign Router',
      sponsorRibbonText: 'One key for 100+ language, image, video and audio models — unlimited team seats, usage-based budget.',
      sponsorRibbonCta: 'Why we recommend it',
      sponsorRibbonBecomeTitle: 'Become a sponsor',
      sponsorRibbonBecomeText: 'Put your developer tool in front of 27-channel AI power users — clearly labelled, never disguised as editorial.',
      sponsorRibbonBecomeCta: 'Talk to the maintainer',
      sponsorRibbonPrev: 'Previous sponsor message',
      sponsorRibbonNext: 'Next sponsor message',
      sponsorRibbonDismiss: 'Dismiss sponsor banner',

      sponsorTitle: 'Sponsorship & partners',
      sponsorLead: 'This project stays free because a few partners cover the unglamorous parts: CI minutes, test devices and the hours spent reproducing issues. We only recommend tools we actually use for AI coding work — and a sponsorship never buys a technical conclusion.',
      sponsorWhyTitle: 'How we pick a partner',
      sponsorWhy1: 'We use the product ourselves for at least two weeks before recommending it.',
      sponsorWhy2: 'It has to help people running several AI agents or channels, not a generic ad network.',
      sponsorWhy3: 'The recommendation is labelled, dismissible, and every commercial link is marked as sponsored.',
      sponsorProductTag: 'CURRENT SPONSOR',
      sponsorProductName: 'OpenDesign Router',
      sponsorProductLead: 'An AI model gateway for teams that run several coding agents: one account and one API key for 100+ language, image, video and audio models, with shared quota and per-member budgets.',
      sponsorProductPoint1: '100+ models behind one OpenAI-compatible endpoint, so switching models does not mean juggling keys.',
      sponsorProductPoint2: 'Unlimited team seats, usage-based billing and per-member budgets instead of per-seat licences.',
      sponsorProductPoint3: 'Handy when magpie-nest runs many channels and you want one cost line for all of them.',
      sponsorProductCta: 'Explore OpenDesign Router',
      sponsorReadmeCta: 'See it in the README',
      sponsorDisclosure: 'Sponsored link: signing up through it may support this project at no extra cost to you. It does not change the price you pay, and we never see your prompts or usage.',
      sponsorBecomeTitle: 'Want to sponsor?',
      sponsorBecomeLead: 'Sponsorship covers CI, test hardware and maintenance time. Tell us what you build and how it helps people running local AI agents.',
      sponsorBecomeCta: 'Email 2496155694@qq.com',

      langLabel: '中文',
      themeDark: 'Dark',
      themeLight: 'Light',

      heroTitlePre: 'Two independent plugins for',
      heroTitleGrad: 'Magpie & local AI agents',
      heroLead: 'Install magpie-nest for 27 isolated web-session & IDE AI channels with the Coding-Agent Tool Bridge and RiskGuard v2, and magpie-hud for an always-on-top native Desktop HUD, 105+ host-aligned agents, 27 session scanners and 7 MCP tools.',
      ctaExplore: 'Explore packages',
      ctaChannels: 'Browse 27 channels',
      ctaInstall: 'Build install command',

      specLabelChannels: 'Web / IDE channels',
      specLabelAgents: 'Host-aligned agents',
      specLabelScanners: 'Local session scanners',
      specLabelMcp: 'MCP tools for agents',
      specLabelDeps: 'Runtime dependencies',
      specValueDeps: '0 · fzstd',

      stampLine1: 'ARTIFACTS FREE',
      stampLine2: 'SOURCE PAID',
      termVerified: 'VERIFIED',

      pluginsTitle: 'Two independent packages',
      pluginsDesc: 'Each package under plugins/ is a standard OpenCode v1 plugin you can install, enable or update on its own. Open Read Docs for full capabilities, login flows and verification commands.',
      showcaseCaption: 'Magpie HUD (鹊楼) preview: frameless floating HUD pill, desktop pet Xiaoque, overview dashboard with 24h usage curves and the interactive 3D thermal compute receipt.',
      shotBar: 'Floating HUD (bar / notch): brand orb, agent chips, 24h usage, tightest quota ring, collapse arrow.',
      shotDock: 'Side dock: snaps to the left / right screen edge automatically and returns to the bar when dragged back.',
      shotSessions: 'Dashboard · sessions: all seven views render, live / pending / done colouring, TOKEN totals.',
      shotQuotas: 'Quotas: high-risk alert with switchable backup channels, live 429 log, native subscription windows.',
      shotUsage: 'Usage & performance: dual-ledger banner, token totals, cache hit rate, gateway P95 latency.',
      shotIntel: 'Intel radar: reset cross-check across users / vendors, distinguishing pending notices from confirmed resets.',
      shotSettings: 'Settings · pet: three skins and idle / working / pending / pat / sleepy mood previews.',
      shotReceipt: '3D thermal receipt: dual-ledger reconciliation, engine breakdown, cache savings, rate-limit marker.',
      shotChannels: 'Magpie → Providers: 27 nest-* channels listed independently with no community-plugin clash.',
      shotCoexist: 'HUD over the host window: stays on top, draggable, pet moves independently.',
      readDocs: 'Read docs',
      sourceLink: 'Source',

      channelsTitle: '27-channel catalog (magpie-nest)',
      channelsDesc: 'Every channel uses an isolated nest-* namespace with independent credentials. Vendors with China & Global editions ship both. Click a provider ID to copy it.',
      filterAll: 'All (27)',
      filterBrowser: 'Browser login (9)',
      filterOauth: 'OAuth / QR / SMS (15)',
      filterDirect: 'Client import (3)',
      searchPh: 'Search provider ID, vendor, or model…',
      searchSitePh: 'Search 27 channels, docs, FAQ, changelog, roadmap…',
      searchOpen: 'Search',
      searchTitle: 'Site search',
      searchHint: '↑↓ to move · Enter to open · Esc to close',
      searchEmptyHint: 'No matches. Try: install, channels, license, sponsor, v0.5.0',
      searchCount: '{n} results',
      searchCountOne: '1 result',
      srChannel: 'Channel',
      srFaq: 'FAQ',
      srChangelog: 'Changelog',
      srRoadmap: 'Roadmap',
      srTutorial: 'Tutorial',
      srDoc: 'Doc',
      srSection: 'Section',
      srPlugin: 'Package',
      srEmpty: 'No matches. Try a channel ID, version number, or keyword.',

      jumpNav: 'Quick jump: back to top / jump to bottom',
      jumpTop: 'Top',
      jumpBottom: 'Bottom',
      jumpTopAria: 'Quick jump back to top',
      jumpBottomAria: 'Quick jump to bottom',
      noMatch: 'No matching channel. Try another keyword or switch category.',
      colId: 'PROVIDER ID',
      colChannel: 'CHANNEL',
      colDetail: 'MODELS / PROTOCOL',
      colLogin: 'SIGN-IN',
      colBadge: 'REGION',
      copyHint: 'Click to copy',

      installTitle: 'Interactive install & CLI builder',
      installDesc: 'Select the packages you want, choose a platform or workflow, and copy ready-to-run commands. Every interactive flow shows a branded banner with the author and links; non-interactive flags output pure JSON.',
      selectAll: 'Select both',
      tabWindows: 'Windows (PowerShell)',
      tabUnix: 'macOS / Linux (Bash)',
      tabLifecycle: 'Update & uninstall',
      tabVerify: 'Login & verify',
      copyBtn: 'Copy',
      copiedBtn: 'Copied ✓',

      archTitle: 'Engineering principles & guardrails',
      archDesc: 'Built for zero-conflict isolation, anti-ban guardrails, honest telemetry and cross-platform verification.',
      pillars: [
        { num: '01 · ZERO-CONFLICT', title: 'Isolated nest-* namespace, decoupled packs', desc: 'All 27 channels share zero state and never collide with community plugins. magpie-nest and magpie-hud install, test and publish independently.' },
        { num: '02 · RISKGUARD V2', title: 'Tool bridge and anti-ban protection', desc: 'Per-account serialization (maxConcurrency: 1), jitter, 402 / risk detection and 429 + Retry-After failover keep web channels safe while the Tool Bridge powers coding agents.' },
        { num: '03 · HONESTY-FIRST HUD', title: 'Truthful telemetry, dual native shells', desc: '27 local session scanners follow strict mtime honesty invariants, unpriced spend stays explicit, and Windows ships Rust + WebView2 with a Go Win32 GDI fallback.' },
      ],
      contribTitle: 'Open-source contributing',
      contribDesc: 'Bug fixes, upstream protocol drift patches, new channel adapters, translations and Desktop HUD improvements are all welcome.',
      steps: [
        { n: '01', title: 'Fork and clone', desc: 'Fork the repo on GitHub, run npm install (only fzstd for the HUD), and create a feature branch.' },
        { n: '02', title: 'Edit or add a channel', desc: 'Keep the entry index.mjs pure (plugin functions only) and isolate new channels under lib/<id>/.' },
        { n: '03', title: 'Run the verification gate', desc: 'Run npm test, the HUD honesty / packaging checks and smoke:nest before opening a PR.' },
        { n: '04', title: 'Submit a PR', desc: 'Use Conventional Commits and never include cookies, tokens, secrets or local paths.' },
      ],
      contribGuideBtn: 'Read CONTRIBUTING.md',
      contribIssueBtn: 'Open an issue',
      contribPrBtn: 'Submit a PR',
      contribLicenseBtn: 'Community License v2.0',

      tutorialTitle: 'Tutorial',
      tutorialDesc: 'Install, sign in, verify, update and uninstall — eight copyable steps from a fresh checkout to a working setup.',
      tutorialFaqLink: 'FAQ ↓',
      faqTitle: 'FAQ',
      faqDesc: 'The questions people actually ask about install, channels, HUD, updates, uninstall and licensing.',
      faqIssueLink: 'Report an issue ↗',
      guideEmpty: 'Guide data is not loaded. Open docs/guides.js.',
      faqEmpty: 'FAQ data is not loaded. Open docs/guides.js.',

      docsTitle: 'Documentation',
      docsDesc: 'Read the full Markdown files in-site — no GitHub round trip. Pick a document to open it in the reader; content is synced from the repository.',
      docsSynced: 'Synced from repository Markdown · version',
      docsRepoLink: 'Browse source on GitHub ↗',
      docsEmpty: 'Document data is not loaded. Run npm run docs:sync.',
      docsOpen: 'Read',
      docReaderSource: 'Source ↗',

      feedbackTitle: 'Guestbook & Stats',
      feedbackDesc: 'Leave a public message without leaving the site (stored as GitHub Issues) and see live repository numbers. No backend, no tracking scripts.',
      guestbookTitle: 'Guestbook',
      guestbookHint: 'Messages live in GitHub Issues with the guestbook label — public, permanent and moderation-friendly.',
      guestbookWrite: 'Write a message ↗',
      guestbookAll: 'View all ↗',
      guestbookLoading: 'Loading messages…',
      guestbookEmpty: 'No messages yet — be the first to leave one.',
      guestbookError: 'Messages are unavailable right now (offline or rate-limited). Open GitHub Issues to read or post.',
      guestbookOpen: 'Open on GitHub ↗',
      guestbookAnonymous: 'Anonymous',
      statsTitle: 'Site stats',
      statsHint: 'Live from the public GitHub API; cached locally for 10 minutes. Offline or rate-limited visitors still see static links.',
      statStars: 'Stars',
      statForks: 'Forks',
      statWatchers: 'Watchers',
      statIssues: 'Open issues',
      statRelease: 'Latest release',
      statVisits: 'Your visits',
      statsUpdated: 'Updated',
      statsOffline: 'GitHub API unreachable — showing cached or placeholder values.',
      statsSnapshot: 'GitHub API rate-limited — snapshot from {date}; open GitHub for live numbers.',
      statsVisitsUnit: 'time(s) on this device',

      roadmapTitle: 'Roadmap',
      roadmapDesc: 'What is shipping now, what comes next and what is further out. A direction, not a contract — shipped work is recorded in the changelog.',
      roadmapUpdated: 'Last updated',
      rmEmpty: 'Roadmap data is not loaded. Open docs/releases.js.',
      rmNow: 'Now',
      rmNext: 'Next',
      rmLater: 'Later',

      changelogTitle: 'Changelog',
      changelogDesc: 'Every release, newest first. Semantic versions, dated entries and bilingual notes; full history lives in CHANGELOG.md.',
      changelogReleases: 'GitHub Releases ↗',
      changelogCurrent: 'CURRENT',
      changelogViewRelease: 'Release notes',
      clEmpty: 'Changelog data is not loaded. Open docs/releases.js.',

      communityTitle: 'Community',
      communityDesc: 'License, author, public knowledge base, more products, sponsorship and the community around them — one section, one name.',
      licLineFreeTitle: 'Free — use the artifacts',
      licLineFreeDesc: 'npm packages, Release bundles, dist/ and this site: any use, commercial included, no application and no fee.',
      licLinePaidTitle: 'Paid — commercial use of the source',
      licLinePaidDesc: 'Forking, modifying, redistributing or white-labelling the source for a commercial purpose needs a paid written license.',
      licLineBothTitle: 'Both — attribution required',
      licLineBothDesc: 'Keep the LICENSE and credit the author and upstream repository; never resell a clone as your own product.',

      licenseCardTitle: 'Magpie Plugin Pack Community License v2.0',
      licenseCardDesc: 'Built on the PolyForm Perimeter License 1.0.1 plus the artifact / source split and attribution terms. Artifacts are free for any use; commercial use of the source code requires a paid written license; copies obtained under v1.0 stay under v1.0.',
      licTagArtifact: 'Artifacts free',
      licTagSource: 'Source: paid for commercial',
      licTagCredit: 'Attribution required',
      licTagCompete: 'No competing resale',

      authorTitle: 'Author',
      authorDesc: 'Builds the Magpie plugin suite, the Agent OS knowledge base and the tools around them. Commercial licensing, partnership and bug reports all reach the same person.',
      contactWebsiteLabel: 'Author website (more products)',
      contactEmailLabel: 'Email (commercial license)',
      contactWechatLabel: 'WeChat',
      contactQqIdLabel: 'QQ',
      contactQqLabel: 'QQ group (tech only)',
      contactXLabel: 'X (Twitter)',
      contactBilibiliLabel: 'Bilibili',
      contactGithubLabel: 'GitHub upstream',

      kbTitle: 'Knowledge base (public)',
      kbDesc: 'Agent OS knowledge and engineering governance: blueprints, field practice, memory and context strategy, evaluation methods, open-source picks and model rankings. The channel protocol notes of this project land here too.',
      kbCta: 'Open the public knowledge base ↗',

      moreTitle: 'More products',
      moreDesc: 'Other open-source products and tools by the same author.',
      moreMemloom: 'Layered cognition and procedural memory OS',
      moreDsh: 'Native plugin suite for DeepSeek Harness',
      moreStrike: 'Browser tactics game with zero external assets',
      moreAll: 'Everything else on the author website ↗',

      planetTitle: 'Knowledge Planet · 枫琳agent社群',
      planetPill: '¥99 / year',
      planetDesc: 'Grow together with serious AI coding developers in 枫琳agent社群 (hosted by 夏韵鸿枫 / 鸿枫).',
      planetPerk1: 'Exclusive skill packs and config templates',
      planetPerk2: 'Deep real-world case study breakdowns',
      planetPerk3: '1v1 Q&A with community experts',
      planetPerk4: 'Early access to new features',
      planetCta: 'Join Knowledge Planet ↗',
      planetBoundary: 'A paid learning community, not a commercial licensing channel. Paying for the community grants no commercial source rights; commercial use needs a separate written license.',

      sponsorCardTitle: 'Voluntary sponsorship',
      sponsorCardPill: 'Voluntary',
      sponsorCardDesc: 'If Magpie Nest (27 channels) or Magpie HUD saved you time, a voluntary sponsorship funds protocol maintenance and community iteration. Entirely optional — using the artifacts is free anyway.',
      qrWechat: 'WeChat Pay',
      qrAlipay: 'Alipay',
      qrZoomHint: 'Scan with WeChat · click to zoom',
      qrZoomHintAli: 'Scan with Alipay · click to zoom',
      qrZoomHintZsxq: 'Scan to join · click to zoom',
      qrZoomHintOa: 'Scan to follow · click to zoom',
      oaTitle: 'WeChat Official Account · 鸿枫技术栈',
      oaDesc: 'Scan to follow release notes, Agent engineering write-ups and open-source tutorials.',
      readLicenseBtn: 'Read full license ↗',
      commercialInquiryBtn: 'Commercial licensing inquiry',

      footerText: 'Community License v2.0 · artifacts free · by 鸿枫 / hongmaple',
      footerKb: 'Knowledge Base',
      closeLabel: 'Close',
      drawerOverview: 'Core capabilities',
      drawerInstall: 'Install command',
      drawerQuick: 'Quick usage',
      drawerVerify: 'Verification command',
    },
    zh: {
      navOverview: '概览',
      navPlugins: '双插件',
      navReceipt: '3D 小票',
      navChannels: '渠道目录',
      navInstall: '安装',
      navContrib: '参与开源',
      navRoadmap: '路线图',
      navChangelog: '更新日志',
      navCommunity: '社区',
      navTutorial: '使用教程',
      navFaq: '常见问题',
      navDocs: '文档',
      navFeedback: '留言',
      navSponsor: '赞助',
      navMore: '更多',
      navOpen: '打开导航菜单',
      navClose: '关闭导航菜单',
      navTitle: '目录',

      secTagOverview: '概览',
      secTagPackages: '插件包',
      secTagReceipt: '在线体验',
      receiptTitle: '3D 柔性热敏算力小票 —— 与鹊楼同款引擎，站内直接上手',
      receiptDesc: '不是截图：这里跑的就是鹊楼总览面板里的 WebGL 小票本体 —— Verlet 纸张物理、热敏纸 / 赛博黑双主题、缩放、复制 3D 图片、保存 PNG 与打印。下方数字为演示数据。',
      receiptNote: '拖拽下半段纸张弯曲 / 松手甩动 · 滚轮或 +− 缩放 · 在卡片内切换 24h / 7d / 30d、口径与主题',
      secTagChannels: '渠道目录',
      secTagInstall: '命令',
      secTagPrinciples: '工程原则',
      secTagRoadmap: '路线图',
      secTagChangelog: '更新日志',
      secTagCommunity: '社区',
      secTagTutorial: '使用教程',
      secTagFaq: '常见问题',
      secTagSponsor: '赞助',

      sponsorRibbonTag: '伙伴',
      sponsorRibbonTitle: 'OpenDesign Router',
      sponsorRibbonText: '一把 API Key 接入 100+ 语言、图像、视频与音频模型，团队席位不限、按用量控预算。',
      sponsorRibbonCta: '看看我们为什么推荐',
      sponsorRibbonBecomeTitle: '成为赞助商',
      sponsorRibbonBecomeText: '把你的开发者工具推荐给 27 渠道的 AI 重度用户——明确标注，绝不伪装成正文。',
      sponsorRibbonBecomeCta: '联系维护者',
      sponsorRibbonPrev: '上一条赞助信息',
      sponsorRibbonNext: '下一条赞助信息',
      sponsorRibbonDismiss: '关闭赞助横幅',

      sponsorTitle: '赞助与伙伴',
      sponsorLead: '这个项目能一直免费，是因为有伙伴替我们承担了那些不性感的成本：CI 时长、测试设备，以及复现问题的时间。我们只推荐自己在 AI 编码里真的会用的工具，赞助也买不到技术结论。',
      sponsorWhyTitle: '我们怎么选伙伴',
      sponsorWhy1: '自己至少用满两周，确认它真的解决问题，才写推荐。',
      sponsorWhy2: '必须对同时跑多个 AI Agent 或渠道的人有用，而不是通用广告位。',
      sponsorWhy3: '推荐必须标注、可关闭，所有商业链接都标记为赞助链接。',
      sponsorProductTag: '当前赞助商',
      sponsorProductName: 'OpenDesign Router',
      sponsorProductLead: '面向多 Agent 团队的 AI 模型网关：一个账号、一把 API Key 接入 100+ 语言、图像、视频与音频模型，额度与成员预算统一管理。',
      sponsorProductPoint1: '100+ 模型统一到一个 OpenAI 兼容端点，换模型不用换一堆 Key。',
      sponsorProductPoint2: '团队席位不限，按用量计费、按成员设预算，不按人头买席位。',
      sponsorProductPoint3: '适合 magpie-nest 同时跑很多渠道、想把模型成本收成一条账的场景。',
      sponsorProductCta: '了解 OpenDesign Router',
      sponsorReadmeCta: '在 README 中查看',
      sponsorDisclosure: '赞助链接：通过它注册可能为本项目带来支持，不会增加你的费用；我们也看不到你的提示词与用量。',
      sponsorBecomeTitle: '想赞助这个项目？',
      sponsorBecomeLead: '赞助用于 CI、测试硬件与维护时间。告诉我们你做什么、以及它如何帮助本机 AI Agent 用户。',
      sponsorBecomeCta: '发邮件到 2496155694@qq.com',

      langLabel: 'EN',
      themeDark: '暗色',
      themeLight: '亮色',

      heroTitlePre: '两个互相独立的插件：',
      heroTitleGrad: '27 家渠道与本机 Agent 桌面 HUD',
      heroLead: 'magpie-nest 一次安装接入 27 家网页版 / IDE AI 渠道，内置 Coding-Agent 工具调用桥与 RiskGuard v2 防封护栏；magpie-hud 提供常驻桌面 HUD、105+ Agent 对齐、27 类本地会话扫描与 7 个 MCP 工具。',
      ctaExplore: '了解两个插件',
      ctaChannels: '浏览 27 家渠道',
      ctaInstall: '生成安装命令',

      specLabelChannels: '网页 / IDE 渠道',
      specLabelAgents: '宿主对齐 Agent',
      specLabelScanners: '本地会话扫描器',
      specLabelMcp: 'MCP 工具数',
      specLabelDeps: '运行时依赖',
      specValueDeps: '0 · fzstd',

      stampLine1: '制品免费',
      stampLine2: '源码商用付费',
      termVerified: '已验证',

      pluginsTitle: '两个互相独立的插件包',
      pluginsDesc: 'plugins/ 下两个插件互不依赖，可按需只装一个或全部安装。点击「查看文档」可在当前页面直接查阅完整能力、命令与验证方式。',
      showcaseCaption: '鹊楼（magpie-hud）效果预览：顶部无边框悬浮 HUD 胶囊、桌面小宠「小鹊」、总览面板（含 24h 用量趋势）与 3D 柔性热敏算力小票。',
      shotBar: '顶部常驻 HUD（bar / notch）：品牌球、Agent 胶囊、24h 用量、最紧额度环卡与收起按钮，切横 / 竖自适应不抖动。',
      shotDock: '侧边竖条 dock：拖贴屏幕左右边缘自动切换，拖回中央恢复横条。',
      shotSessions: '指挥台 · 会话：七个视图全部渲染，在跑 / 待处理 / 刚完成分色，TOKEN 计量有值。',
      shotQuotas: '额度：高危预警并给出可切换备用渠道，实时 429 限流记录，Agent 原生订阅窗口。',
      shotUsage: '用量与性能：双口径横幅、Token 合计、缓存命中率、网关 P95 延迟。',
      shotIntel: '情报雷达：各厂商重置多源交叉核验，区分「待生效预告」与「已确认重置」。',
      shotSettings: '设置 · 桌宠：三套皮肤与「空闲 / 工作中 / 待审批 / 摸头开心 / 打盹」情绪预览。',
      shotReceipt: '3D 热敏小票：双口径核对、Engine 消耗明细、缓存省钱与限流标记。',
      shotChannels: 'Magpie → 供应商：27 个 nest-* 渠道独立列出，不与社区插件冲突。',
      shotCoexist: 'HUD 悬浮于宿主窗口之上：置顶可拖，桌宠可独立拖动。',
      readDocs: '查看文档',
      sourceLink: '源码',

      channelsTitle: '27 家 AI 渠道目录（magpie-nest）',
      channelsDesc: '所有渠道统一采用 nest-* 独立命名空间与独立凭据槽位；国内外分帐号厂商均收录双版本。点击任意 Provider ID 可一键复制。',
      filterAll: '全部 (27)',
      filterBrowser: '浏览器登录 (9)',
      filterOauth: 'OAuth / 扫码 / 短信 (15)',
      filterDirect: '客户端导入 (3)',
      searchPh: '搜索渠道 ID、厂商或模型名…',
      searchSitePh: '检索 27 家渠道、文档、FAQ、更新日志、路线图…',
      searchOpen: '搜索',
      searchTitle: '站内搜索',
      searchHint: '↑↓ 选择 · Enter 打开 · Esc 关闭',
      searchEmptyHint: '没有匹配结果，试试：安装、渠道、许可证、赞助、v0.5.0',
      searchCount: '{n} 条结果',
      searchCountOne: '1 条结果',
      srChannel: '渠道',
      srFaq: 'FAQ',
      srChangelog: '更新日志',
      srRoadmap: '路线图',
      srTutorial: '教程',
      srDoc: '文档',
      srSection: '章节',
      srPlugin: '插件',
      srEmpty: '没有匹配结果，试试渠道 ID、版本号或关键词。',

      jumpNav: '快速上到顶 / 快速下到底',
      jumpTop: '顶部',
      jumpBottom: '底部',
      jumpTopAria: '快速回到页面顶部',
      jumpBottomAria: '快速直达页面底部',
      noMatch: '没有匹配的渠道，请更换关键词或切换分类。',
      colId: '渠道 ID',
      colChannel: '渠道',
      colDetail: '模型 / 协议',
      colLogin: '登录方式',
      colBadge: '区域',
      copyHint: '点击复制',

      installTitle: '交互式安装与 CLI 命令生成器',
      installDesc: '勾选需要安装的插件，切换操作系统或登录验证流程，即可一键复制可执行命令。所有交互式流程都会显示含作者与官网的品牌横幅；非交互参数输出纯 JSON，方便脚本与 CI。',
      selectAll: '全选两个插件',
      tabWindows: 'Windows (PowerShell)',
      tabUnix: 'macOS / Linux (Bash)',
      tabLifecycle: '更新与卸载',
      tabVerify: '登录与自测',
      copyBtn: '一键复制',
      copiedBtn: '已复制 ✓',

      archTitle: '工程原则与安全护栏',
      archDesc: '围绕零冲突隔离、防风控保护、诚实数据口径与跨平台自动化校验构建。',
      pillars: [
        { num: '01 · ZERO-CONFLICT', title: 'nest-* 零冲突隔离与双包解耦', desc: '27 个渠道之间零共享状态，绝不覆盖社区单插件；magpie-nest 与 magpie-hud 各自独立安装、测试与发布。' },
        { num: '02 · RISKGUARD V2', title: '工具调用桥与防封护栏', desc: '单账号严格串行、拟人抖动、402 / 业务风控识别与 429 + Retry-After 自动切号，配合 Tool Bridge 让网页渠道流畅驱动 Coding Agent。' },
        { num: '03 · HONESTY-FIRST HUD', title: '诚实遥测与双原生桌面壳', desc: '27 类会话扫描严格遵守 mtime 诚实口径，未定价费用显式归为 unpriced；Windows 提供 Rust + WebView2 默认壳与 Go GDI 兜底壳。' },
      ],
      contribTitle: '欢迎参与开源共建',
      contribDesc: '无论是修复 Bug、跟进上游协议变更、新增 AI 渠道适配、完善双语文档，还是增强桌面 HUD 体验，都欢迎提 Issue 与 PR。',
      steps: [
        { n: '01', title: 'Fork 并克隆', desc: '在 GitHub Fork 仓库并克隆到本地，执行 npm install（仅 HUD 依赖 fzstd）后新建分支。' },
        { n: '02', title: '开发或新增渠道', desc: '保持入口 index.mjs 纯净（只导出插件函数），新渠道协议代码独立放在 lib/<id>/。' },
        { n: '03', title: '运行全量闸门', desc: '提交前跑通 npm test、HUD 诚实与打包校验以及离线 smoke:nest 检查。' },
        { n: '04', title: '提交 Pull Request', desc: '使用 Conventional Commits 规范，确保不夹带真实 Cookie、Token 或本地路径。' },
      ],
      contribGuideBtn: '阅读贡献指南',
      contribIssueBtn: '提交 Issue',
      contribPrBtn: '发起 PR',
      contribLicenseBtn: '社区许可协议 v2.0',

      tutorialTitle: '使用教程',
      tutorialDesc: '从克隆仓库到可用：安装、登录、验证、更新与卸载，八步都附可直接复制的命令。',
      tutorialFaqLink: '常见问题 ↓',
      faqTitle: '常见问题',
      faqDesc: '关于安装、渠道、HUD、更新、卸载与授权的高频问题，答案与仓库 FAQ.md 同步。',
      faqIssueLink: '提交 Issue ↗',
      guideEmpty: '教程数据未加载，请检查 docs/guides.js。',
      faqEmpty: '常见问题数据未加载，请检查 docs/guides.js。',

      docsTitle: '在线文档',
      docsDesc: '完整 Markdown 文档直接在站内阅读，不必跳 GitHub。点选文档即可在阅读器中打开，内容与仓库逐字同步。',
      secTagDocs: '文档中心',
      secTagFeedback: '留言与统计',
      docsSynced: '内容同步自仓库 Markdown · 版本',
      docsRepoLink: '在 GitHub 浏览源文件 ↗',
      docsEmpty: '文档数据未加载，请运行 npm run docs:sync。',
      docsOpen: '阅读',
      docReaderSource: '源文件 ↗',

      feedbackTitle: '留言与统计',
      feedbackDesc: '不用离开本站就能公开留言（内容保存在 GitHub Issues），并查看仓库实时数据。零后端、无追踪脚本。',
      guestbookTitle: '留言板',
      guestbookHint: '留言保存在带 guestbook 标签的 GitHub Issue 中——公开、可追溯、便于管理。',
      guestbookWrite: '写留言 ↗',
      guestbookAll: '查看全部 ↗',
      guestbookLoading: '正在加载留言…',
      guestbookEmpty: '还没有留言，来写第一条吧。',
      guestbookError: '暂时无法读取留言（离线或触发限流），可前往 GitHub Issues 查看或发布。',
      guestbookOpen: '在 GitHub 打开 ↗',
      guestbookAnonymous: '匿名访客',
      statsTitle: '网站统计',
      statsHint: '数据来自 GitHub 公开 API，本地缓存 10 分钟；离线或限流时仍保留静态入口。',
      statStars: 'Star',
      statForks: 'Fork',
      statWatchers: '关注',
      statIssues: '开放 Issue',
      statRelease: '最新版本',
      statVisits: '你的访问',
      statsUpdated: '更新时间',
      statsOffline: 'GitHub API 暂不可达，显示缓存或占位值。',
      statsSnapshot: 'GitHub API 限流中 · 显示 {date} 的统计快照，实时数据请打开 GitHub。',
      statsVisitsUnit: '次（本机）',

      roadmapTitle: '更新路线图',
      roadmapDesc: '正在做什么、下一步做什么、更远处规划什么。路线图表达方向而非承诺；已完成的工作都记录在更新日志里。',
      roadmapUpdated: '最后更新',
      rmEmpty: '路线图数据未加载，请检查 docs/releases.js。',
      rmNow: '正在进行',
      rmNext: '下一步',
      rmLater: '更远规划',

      changelogTitle: '版本更新说明',
      changelogDesc: '每次发版按时间倒序排列，语义化版本、带日期的条目、中英双语说明；完整历史见 CHANGELOG.md。',
      changelogReleases: 'GitHub Releases ↗',
      changelogCurrent: '当前版本',
      changelogViewRelease: '查看发行说明',
      clEmpty: '更新日志数据未加载，请检查 docs/releases.js。',

      communityTitle: '社区',
      communityDesc: '协议、作者、公开知识库、更多产品、赞赏与社群 —— 这一整块统一叫「社区」，只用一个名字。',
      licLineFreeTitle: '免费 —— 使用制品',
      licLineFreeDesc: 'npm 包、Release 离线整包、dist/ 与本官网：任何用途都免费，包含商业使用，无需申请、无需付费。',
      licLinePaidTitle: '付费 —— 使用源码做商业活动',
      licLinePaidDesc: '为商业目的 fork、改造、再分发源码或做白标托管，需要事先取得付费书面授权。',
      licLineBothTitle: '两种情形都适用',
      licLineBothDesc: '必须保留 LICENSE、署名作者与上游仓库；不得把克隆版当作自有产品转卖。',

      licenseCardTitle: '《Magpie Plugin Pack 社区许可协议 v2.0》',
      licenseCardDesc: '基于 PolyForm Perimeter License 1.0.1，叠加【制品】与【源码】双轨授权与署名条款：制品任何用途免费；源码商用需付费书面授权；按 v1.0 取得的旧副本仍依 v1.0。',
      licTagArtifact: '制品免费',
      licTagSource: '源码商用付费',
      licTagCredit: '强制署名',
      licTagCompete: '不得售卖竞品',

      authorTitle: '作者',
      authorDesc: '长期维护鹊巢 / 鹊楼插件套件、Agent OS 公开知识库与周边工具；商业授权、合作与问题反馈都找同一个人。',
      contactWebsiteLabel: '作者官网（更多产品）',
      contactEmailLabel: '邮箱（商业授权）',
      contactWechatLabel: '微信',
      contactQqIdLabel: 'QQ',
      contactQqLabel: 'QQ 群（仅技术交流）',
      contactXLabel: 'X (Twitter)',
      contactBilibiliLabel: 'B 站（Bilibili）',
      contactGithubLabel: 'GitHub 上游仓库',

      kbTitle: '知识库（公开）',
      kbDesc: 'Agent OS 知识与工程化治理：蓝图、落地实践、记忆与上下文策略、评测方法、开源推荐与模型排行；本项目的渠道协议笔记也会沉淀在这里。',
      kbCta: '打开公开知识库 ↗',

      moreTitle: '更多产品',
      moreDesc: '同一作者的其它开源产品与工具。',
      moreMemloom: '分层认知与程序性记忆 OS',
      moreDsh: 'DeepSeek Harness 原生插件套件',
      moreStrike: '零外部素材的浏览器战术游戏',
      moreAll: '作者官网上的全部产品 ↗',

      planetTitle: '知识星球 · 枫琳agent社群',
      planetPill: '¥99 / 年',
      planetDesc: '加入「枫琳agent社群」（星主：夏韵鸿枫 / 鸿枫），和认真的 AI 编码开发者一起成长。',
      planetPerk1: '专属技能包和配置模板',
      planetPerk2: '深度实战案例拆解',
      planetPerk3: '社区专家 1v1 答疑',
      planetPerk4: '新功能优先体验权',
      planetCta: '加入知识星球 ↗',
      planetBoundary: '知识星球是付费学习社群，不是商业授权通道。缴纳年费不产生任何源码商用权利；商业用途需另行签署书面授权。',

      sponsorCardTitle: '自愿赞赏',
      sponsorCardPill: '完全自愿',
      sponsorCardDesc: '如果鹊巢（27 家渠道）或鹊楼桌面 HUD 为你节省了时间，欢迎自愿赞赏支持渠道协议维护与社区迭代。完全自愿 —— 制品使用本就免费。',
      qrWechat: '微信赞赏',
      qrAlipay: '支付宝赞赏',
      qrZoomHint: '微信扫码 · 点击放大',
      qrZoomHintAli: '支付宝扫码 · 点击放大',
      qrZoomHintZsxq: '微信扫码加入 · 点击放大',
      qrZoomHintOa: '微信扫码关注 · 点击放大',
      oaTitle: '微信公众号 · 鸿枫技术栈',
      oaDesc: '微信扫码关注，获取版本更新动态、AI Agent 工程实战与开源教程分享。',
      readLicenseBtn: '查看完整协议 ↗',
      commercialInquiryBtn: '咨询商业授权',

      footerText: '社区许可协议 v2.0 · 制品免费 · 作者：鸿枫 / hongmaple',
      footerKb: '知识库',
      closeLabel: '关闭',
      drawerOverview: '核心能力',
      drawerInstall: '安装命令',
      drawerQuick: '常用命令',
      drawerVerify: '自测命令',
    },
  }

  function safeStorageGet(key, fallback) {
    try {
      return localStorage.getItem(key) || fallback
    } catch {
      return fallback
    }
  }

  function safeStorageSet(key, val) {
    try {
      localStorage.setItem(key, val)
    } catch {}
  }

  const state = {
    lang: safeStorageGet(STORAGE_LANG, 'en') === 'zh' ? 'zh' : 'en',
    // 纸质底是这套设计语言的主体，因此默认浅色；暗色作为夜间校样本保留
    theme: safeStorageGet(STORAGE_THEME, 'light') === 'light' ? 'light' : 'dark',
    channelFilter: 'all',
    channelSearch: '',
    selectedPkgs: new Set(['magpie-nest', 'magpie-hud']),
    installTab: 'windows',
    activePluginId: null,
  }

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  // 更新日志条目来自 CHANGELOG.md（经 scripts/sync-releases.mjs 同步），只支持行内 `code` 与 **bold**，先转义再替换。
  function inlineMd(str) {
    return esc(str)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  }

  async function copyText(text, btn) {
    const t = UI[state.lang]
    const prev = btn ? btn.textContent : ''
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      if (btn) {
        btn.textContent = t.copiedBtn
        setTimeout(() => { btn.textContent = prev || t.copyBtn }, 1500)
      }
    } catch {}
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme)
    const btn = document.getElementById('themeToggle')
    if (btn) {
      const t = UI[state.lang]
      btn.textContent = state.theme === 'dark' ? `☀ ${t.themeLight}` : `☾ ${t.themeDark}`
    }
  }

  function renderStaticCopy() {
    const t = UI[state.lang]
    document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n')
      if (key && typeof t[key] === 'string') el.textContent = t[key]
    })
    const langBtn = document.getElementById('langToggle')
    if (langBtn) langBtn.textContent = t.langLabel
    const searchEl = document.getElementById('channelSearch')
    if (searchEl) searchEl.placeholder = t.searchPh
    const siteSearchEl = document.getElementById('siteSearch')
    if (siteSearchEl) {
      siteSearchEl.placeholder = t.searchSitePh
      siteSearchEl.setAttribute('aria-label', t.searchSitePh)
      if (siteSearchEl.value.trim()) renderSearchResults(siteSearchEl.value, 'hero')
    }
    const paletteInput = document.getElementById('searchPaletteInput')
    if (paletteInput) {
      paletteInput.placeholder = t.searchSitePh
      paletteInput.setAttribute('aria-label', t.searchSitePh)
      if (paletteInput.value.trim()) renderSearchResults(paletteInput.value, 'palette')
    }
    const quickJumpEl = document.getElementById('quickJump')
    if (quickJumpEl) quickJumpEl.setAttribute('aria-label', t.jumpNav)
    const jumpTopEl = document.getElementById('jumpTop')
    if (jumpTopEl) {
      jumpTopEl.title = t.jumpTopAria
      jumpTopEl.setAttribute('aria-label', t.jumpTopAria)
    }
    const jumpBottomEl = document.getElementById('jumpBottom')
    if (jumpBottomEl) {
      jumpBottomEl.title = t.jumpBottomAria
      jumpBottomEl.setAttribute('aria-label', t.jumpBottomAria)
    }
    applyTheme()
  }

  function renderPlugins() {
    const grid = document.getElementById('pluginGrid')
    if (!grid) return
    const t = UI[state.lang]
    grid.innerHTML = PLUGINS.map((p) => {
      const loc = p[state.lang]
      return `
        <article class="plugin-card" data-plugin-id="${esc(p.id)}">
          <div class="plugin-card-head">
            <div class="plugin-icon-wrap" aria-hidden="true">${ICONS[p.id] || ''}</div>
            <div class="plugin-title-col">
              <h3 class="plugin-name">${esc(loc.title)}</h3>
              <div class="plugin-pkg">${esc(loc.subtitle)}</div>
            </div>
            <span class="version-pill mono">v${esc(p.version)}</span>
          </div>
          <p class="plugin-desc">${esc(loc.summary)}</p>
          <ul class="plugin-bullets">${loc.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
          <div class="tag-row">
            <span class="meta-tag accent">${esc(p.depsLabel[state.lang])}</span>
            ${loc.tags.map((tag) => `<span class="meta-tag">${esc(tag)}</span>`).join('')}
          </div>
          <div class="plugin-actions">
            <button type="button" class="btn btn-primary btn-sm" data-open-doc="${esc(p.id)}">${esc(t.readDocs)}</button>
            <a class="btn btn-secondary btn-sm" href="${REPO_URL}/tree/main/plugins/${esc(p.id)}" target="_blank" rel="noreferrer noopener">${esc(t.sourceLink)} ↗</a>
          </div>
        </article>`
    }).join('')

    grid.querySelectorAll('[data-open-doc]').forEach((btn) => {
      btn.addEventListener('click', () => openDrawer(btn.getAttribute('data-open-doc')))
    })
  }

  function renderChannels() {
    const grid = document.getElementById('channelGrid')
    if (!grid) return
    const t = UI[state.lang]
    const q = state.channelSearch.trim().toLowerCase()
    const filtered = CHANNELS.filter((c) => {
      if (state.channelFilter !== 'all' && c.mode !== state.channelFilter) return false
      if (!q) return true
      const hay = `${c.id} ${c.badge} ${c.en.name} ${c.en.detail} ${c.en.login} ${c.zh.name} ${c.zh.detail} ${c.zh.login}`.toLowerCase()
      return hay.includes(q)
    })

    if (!filtered.length) {
      grid.innerHTML = `<p class="cat-empty">${esc(t.noMatch)}</p>`
      return
    }

    // 目录按「表格行」渲染：ID 可点击复制，其余列固定字段，便于跨渠道横向比对
    grid.innerHTML = filtered.map((c) => {
      const loc = c[state.lang]
      const badgeClass = c.badge === 'Free' ? 'emerald' : c.badge === 'Exp' ? 'amber' : ''
      return `
        <div class="cat-row">
          <button type="button" class="cat-id" data-copy-id="${esc(c.id)}" title="${esc(t.copyHint)}">${esc(c.id)}</button>
          <span class="cat-name">${esc(loc.name)}</span>
          <span class="cat-detail">${esc(loc.detail)}</span>
          <span class="cat-login">${esc(loc.login)}</span>
          <span class="meta-tag ${badgeClass}">${esc(c.badge)}</span>
        </div>`
    }).join('')

    grid.querySelectorAll('[data-copy-id]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-id'), btn))
    })
  }

  function buildInstallSnippet() {
    const hasNest = state.selectedPkgs.has('magpie-nest')
    const hasHud = state.selectedPkgs.has('magpie-hud')
    const both = hasNest && hasHud

    if (state.installTab === 'windows') {
      if (both) {
        return [
          'git clone https://github.com/hongmaple0820/magpie-plugin-pack.git',
          'cd magpie-plugin-pack',
          '',
          '# Interactive menu (install / update / status / doctor / uninstall)',
          '.\\install.ps1',
          '',
          '# One-shot silent install for scripts & CI (pure JSON on stdout)',
          '.\\install.ps1 -Action install -Yes',
        ].join('\n')
      }
      const lines = [
        'git clone https://github.com/hongmaple0820/magpie-plugin-pack.git',
        'cd magpie-plugin-pack',
        '',
      ]
      if (hasNest) lines.push('magpie plugin add "$PWD\\plugins\\magpie-nest"')
      if (hasHud) lines.push('magpie plugin add "$PWD\\plugins\\magpie-hud"')
      return lines.join('\n')
    }

    if (state.installTab === 'unix') {
      if (both) {
        return [
          'git clone https://github.com/hongmaple0820/magpie-plugin-pack.git',
          'cd magpie-plugin-pack',
          '',
          '# Interactive menu (install / update / status / doctor / uninstall)',
          './install.sh',
          '',
          '# One-shot silent install for scripts & CI (pure JSON on stdout)',
          './install.sh install --yes',
        ].join('\n')
      }
      const lines = [
        'git clone https://github.com/hongmaple0820/magpie-plugin-pack.git',
        'cd magpie-plugin-pack',
        '',
      ]
      if (hasNest) lines.push('magpie plugin add "$PWD/plugins/magpie-nest"')
      if (hasHud) lines.push('magpie plugin add "$PWD/plugins/magpie-hud"')
      return lines.join('\n')
    }

    if (state.installTab === 'lifecycle') {
      return [
        '# Update: preview current → latest version, then confirm (interactive)',
        '.\\install.ps1 -Action update              # Windows',
        '# ./install.sh update                     # macOS / Linux',
        '',
        '# Scriptable update: check only / auto apply, pure JSON',
        '.\\install.ps1 -Action update -CheckOnly',
        '.\\install.ps1 -Action update -Auto',
        '',
        '# Uninstall: keeps ~/.magpie-agents personal data by default',
        '.\\uninstall.ps1 -DryRun                   # preview only, deletes nothing',
        '.\\uninstall.ps1                           # asks for confirmation',
        '# ./uninstall.sh --dry-run',
        '# ./uninstall.sh --purge-data              # asks a second confirmation to purge data',
      ].join('\n')
    }

    const verifyLines = ['# Sign in, inspect quotas, and run automated checks']
    if (hasNest) {
      verifyLines.push('magpie plugin login nest-inkstone')
      verifyLines.push('magpie provider test nest-inkstone')
      verifyLines.push('magpie quota')
      verifyLines.push('npm run smoke:nest')
    }
    if (hasHud) {
      verifyLines.push('npm --workspace=plugins/magpie-hud run check')
    }
    verifyLines.push('npm test')
    return verifyLines.join('\n')
  }

  function renderInstallBuilder() {
    const selector = document.getElementById('pkgSelector')
    const codeEl = document.getElementById('installCode')
    if (selector) {
      selector.innerHTML = PLUGINS.map((p) => {
        const active = state.selectedPkgs.has(p.id)
        return `<button type="button" class="pkg-toggle${active ? ' is-selected' : ''}" data-toggle-pkg="${esc(p.id)}" aria-pressed="${active}">
          <span class="pkg-check">${active ? '✓' : ''}</span>
          <span>${esc(p.id)} (v${esc(p.version)})</span>
        </button>`
      }).join('')
      selector.querySelectorAll('[data-toggle-pkg]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-toggle-pkg')
          if (state.selectedPkgs.has(id) && state.selectedPkgs.size > 1) state.selectedPkgs.delete(id)
          else state.selectedPkgs.add(id)
          renderInstallBuilder()
        })
      })
    }
    if (codeEl) codeEl.textContent = buildInstallSnippet()
    document.querySelectorAll('[data-install-tab]').forEach((btn) => {
      const active = btn.getAttribute('data-install-tab') === state.installTab
      btn.classList.toggle('is-active', active)
      btn.setAttribute('aria-selected', String(active))
    })
  }

  function renderPillarsAndSteps() {
    const t = UI[state.lang]
    const pillarsEl = document.getElementById('pillarsGrid')
    if (pillarsEl) {
      pillarsEl.innerHTML = t.pillars.map((item) => `
        <div class="spec-item">
          <div class="spec-item-num">${esc(item.num)}</div>
          <div>
            <h3>${esc(item.title)}</h3>
            <p>${esc(item.desc)}</p>
          </div>
        </div>`).join('')
    }
    const stepsEl = document.getElementById('contribGrid')
    if (stepsEl) {
      stepsEl.innerHTML = t.steps.map((s) => `
        <div class="proc-item">
          <div class="proc-num">${esc(s.n)}</div>
          <div>
            <h4>${esc(s.title)}</h4>
            <p>${esc(s.desc)}</p>
          </div>
        </div>`).join('')
    }
  }

  function openDrawer(pluginId) {
    const p = PLUGINS.find((item) => item.id === pluginId)
    if (!p) return
    state.activePluginId = pluginId
    const t = UI[state.lang]
    const loc = p[state.lang]
    const backdrop = document.getElementById('docsModal')
    const iconEl = document.getElementById('drawerIcon')
    const titleEl = document.getElementById('drawerTitle')
    const pkgEl = document.getElementById('drawerPkg')
    const bodyEl = document.getElementById('drawerBody')

    if (iconEl) iconEl.innerHTML = ICONS[p.id] || ''
    if (titleEl) titleEl.textContent = `${loc.title} · v${p.version}`
    if (pkgEl) pkgEl.textContent = loc.subtitle

    if (bodyEl) {
      bodyEl.innerHTML = `
        <p style="margin-top:0;color:var(--ink-2);font-size:12.8px;">${esc(loc.summary)}</p>
        <div class="tag-row">
          <span class="meta-tag accent">v${esc(p.version)}</span>
          <span class="meta-tag">${esc(p.depsLabel[state.lang])}</span>
          ${loc.tags.map((tag) => `<span class="meta-tag">${esc(tag)}</span>`).join('')}
        </div>
        <div class="drawer-section">
          <h4>${esc(t.drawerOverview)}</h4>
          <ul class="drawer-list">${loc.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
        </div>
        <div class="drawer-section">
          <div class="tabs-bar" style="padding:0 0 8px;border-bottom:0;">
            <h4 style="margin:0;">${esc(t.drawerInstall)}</h4>
            <button type="button" class="btn btn-secondary btn-sm" id="drawerCopyInstall">${esc(t.copyBtn)}</button>
          </div>
          <pre class="code-block">${esc(p.installCmd)}</pre>
        </div>
        <div class="drawer-section">
          <div class="tabs-bar" style="padding:0 0 8px;border-bottom:0;">
            <h4 style="margin:0;">${esc(t.drawerQuick)}</h4>
            <button type="button" class="btn btn-secondary btn-sm" id="drawerCopyQuick">${esc(t.copyBtn)}</button>
          </div>
          <pre class="code-block">${esc(loc.quickSample)}</pre>
        </div>
        <div class="drawer-section">
          <h4>${esc(t.drawerVerify)}</h4>
          <pre class="code-block">${esc(p.testCmd)}</pre>
        </div>
        <div class="contrib-links">
          <button type="button" class="btn btn-primary btn-sm" id="drawerOpenDoc" data-doc-open="${esc(p.id === 'magpie-hud' ? 'hud-readme' : 'nest-readme')}">${esc(t.docsOpen)} README.md</button>
          <a class="btn btn-secondary btn-sm" href="${REPO_URL}/tree/main/plugins/${esc(p.id)}" target="_blank" rel="noreferrer noopener">GitHub Source ↗</a>
        </div>`

      const copyInstall = document.getElementById('drawerCopyInstall')
      if (copyInstall) copyInstall.addEventListener('click', () => copyText(p.installCmd, copyInstall))
      const copyQuick = document.getElementById('drawerCopyQuick')
      if (copyQuick) copyQuick.addEventListener('click', () => copyText(loc.quickSample, copyQuick))
      const drawerOpenDoc = document.getElementById('drawerOpenDoc')
      if (drawerOpenDoc) drawerOpenDoc.addEventListener('click', () => {
        const key = drawerOpenDoc.getAttribute('data-doc-open')
        closeDrawer()
        window.location.hash = `docs?doc=${encodeURIComponent(key)}`
        openDocReader(key)
      })
    }

    if (backdrop) {
      backdrop.classList.add('is-open')
      backdrop.setAttribute('aria-hidden', 'false')
    }
  }

  function closeDrawer() {
    state.activePluginId = null
    const backdrop = document.getElementById('docsModal')
    if (backdrop) {
      backdrop.classList.remove('is-open')
      backdrop.setAttribute('aria-hidden', 'true')
    }
  }

  function applyVersionPlaceholders() {
    document.querySelectorAll('[data-version]').forEach((el) => {
      const mode = String(el.getAttribute('data-version') || 'tag').toLowerCase()
      el.textContent = mode === 'clean' ? VERSION : `v${VERSION}`
    })
    const updatedEl = document.getElementById('roadmapUpdated')
    if (updatedEl && RELEASES.updated) updatedEl.textContent = RELEASES.updated
  }

  function renderReleases() {
    const t = UI[state.lang]
    const isZh = state.lang === 'zh'
    const roadmapEl = document.getElementById('roadmapList')
    if (roadmapEl) {
      const phases = Array.isArray(RELEASES.roadmap) ? RELEASES.roadmap : []
      if (!phases.length) {
        roadmapEl.innerHTML = `<p class="release-empty">${esc(t.rmEmpty)}</p>`
      } else {
        roadmapEl.innerHTML = phases.map((phase) => {
          const status = ['now', 'next', 'later'].includes(phase.status) ? phase.status : 'next'
          const labelKey = status === 'now' ? 'rmNow' : status === 'next' ? 'rmNext' : 'rmLater'
          const title = isZh ? phase.titleZh : phase.titleEn
          const scope = isZh ? phase.scopeZh : phase.scopeEn
          const items = Array.isArray(phase.items) ? phase.items : []
          return `
            <article class="phase phase-${status}" id="rm-${status}">
              <div class="phase-head">
                <span class="phase-tag mono">[${status.toUpperCase()}] · ${esc(t[labelKey])}</span>
                <h3 class="phase-title">${esc(title)}</h3>
                <span class="phase-scope mono">${esc(scope)}</span>
              </div>
              <ul class="phase-items">
                ${items.map((item, idx) => `<li><span class="phase-dot mono">${String(idx + 1).padStart(2, '0')}</span><span class="phase-text">${esc(isZh ? item.zh : item.en)}</span></li>`).join('')}
              </ul>
            </article>`
        }).join('')
      }
    }

    const changelogEl = document.getElementById('changelogList')
    if (changelogEl) {
      const entries = Array.isArray(RELEASES.changelog) ? RELEASES.changelog : []
      if (!entries.length) {
        changelogEl.innerHTML = `<p class="release-empty">${esc(t.clEmpty)}</p>`
      } else {
        changelogEl.innerHTML = entries.map((entry) => {
          const lines = (isZh ? entry.itemsZh : entry.itemsEn) || []
          const releaseUrl = `${REPO_URL}/releases/tag/v${entry.version}`
          return `
            <article class="cl-entry${entry.current ? ' cl-current' : ''}" id="cl-v${esc(entry.version)}">
              <div class="cl-meta">
                <a class="cl-version mono" href="${esc(releaseUrl)}" target="_blank" rel="noreferrer noopener">v${esc(entry.version)}</a>
                <span class="cl-date mono">${esc(entry.date)}</span>
                ${entry.current ? `<span class="cl-badge mono">${esc(t.changelogCurrent)}</span>` : ''}
              </div>
              <div class="cl-body">
                <ul class="cl-items">${lines.map((line) => `<li>${inlineMd(line)}</li>`).join('')}</ul>
                <a class="cl-link mono" href="${esc(releaseUrl)}" target="_blank" rel="noreferrer noopener">${esc(t.changelogViewRelease)} →</a>
              </div>
            </article>`
        }).join('')
      }
    }
  }

  function renderGuides() {
    const t = UI[state.lang]
    const isZh = state.lang === 'zh'
    const guide = (GUIDES.tutorial && (isZh ? GUIDES.tutorial.zh : GUIDES.tutorial.en)) || { steps: [] }

    const introEl = document.getElementById('tutorialIntro')
    if (introEl) introEl.textContent = guide.intro || t.guideEmpty
    const listEl = document.getElementById('tutorialList')
    if (listEl) {
      const steps = Array.isArray(guide.steps) ? guide.steps : []
      listEl.innerHTML = steps.length ? steps.map((step, idx) => `
        <article class="guide-step">
          <div class="guide-head"><span class="guide-num mono">${esc(step.n || String(idx + 1).padStart(2, '0'))}</span><h3 class="guide-title">${esc(step.title || '')}</h3></div>
          <p class="guide-body">${esc(step.body || '')}</p>
          ${step.img ? `<img class="guide-img" src="${esc(step.img)}" alt="${esc(step.imgAlt || step.title || '')}" loading="lazy" decoding="async" data-zoom-src="${esc(step.img)}">` : ''}
          ${step.code ? `<pre class="guide-code mono"><code>${esc(step.code)}</code></pre>` : ''}
        </article>`).join('') : `<p class="release-empty">${esc(t.guideEmpty)}</p>`
    }
    const outroEl = document.getElementById('tutorialOutro')
    if (outroEl) outroEl.textContent = guide.outro || ''

    const faqEl = document.getElementById('faqList')
    if (faqEl) {
      const faq = (GUIDES.faq && (isZh ? GUIDES.faq.zh : GUIDES.faq.en)) || []
      const items = Array.isArray(faq) ? faq : []
      faqEl.innerHTML = items.length ? items.map((item) => `
        <details class="faq-item">
          <summary class="faq-q"><span class="faq-tag mono">${esc(item.tag || '')}</span><span>${esc(item.q || '')}</span><span class="faq-plus mono" aria-hidden="true"></span></summary>
          <div class="faq-a">${esc(item.a || '')}</div>
        </details>`).join('') : `<p class="release-empty">${esc(t.faqEmpty)}</p>`
    }
  }

  // 站内 Markdown 文档中心：数据来自 docs/docs-data.js，渲染器来自 docs/markdown.js。
  const DOC_BY_KEY = {
    readme: 'readme', 'readme-en': 'readme-en', tutorial: 'tutorial', faq: 'faq',
    roadmap: 'roadmap', changelog: 'changelog', contributing: 'contributing',
    'contributing-en': 'contributing-en', guidelines: 'guidelines', license: 'license',
    'hud-readme': 'hud-readme', 'nest-readme': 'nest-readme',
  }
  const MD_LINK_MAP = {
    'readme.md': 'readme', 'readme.en.md': 'readme-en', 'tutorial.md': 'tutorial',
    'faq.md': 'faq', 'roadmap.md': 'roadmap', 'changelog.md': 'changelog',
    'contributing.md': 'contributing-en', 'contributing.zh-cn.md': 'contributing',
    'open_source_guidelines.md': 'guidelines', 'license': 'license',
  }
  // 插件 README 与根 README.md 同名，按原始路径区分，避免插件文档链接落到根 README。
  const MD_PATH_MAP = [
    [/plugins\/magpie-hud\/README\.md/i, 'hud-readme'],
    [/plugins\/magpie-nest\/README\.md/i, 'nest-readme'],
  ]

  function docLabel(meta) {
    return state.lang === 'zh' ? meta.titleZh : meta.titleEn
  }

  function renderDocs() {
    const t = UI[state.lang]
    const grid = document.getElementById('docsGrid')
    if (!grid) return
    const meta = Array.isArray(DOCS.meta) ? DOCS.meta : []
    if (!meta.length || !window.MagpieMarkdown) {
      grid.innerHTML = `<p class="release-empty">${esc(t.docsEmpty)}</p>`
      return
    }
    grid.innerHTML = meta.map((item) => `
      <article class="doc-card">
        <div class="doc-card-head">
          <span class="doc-card-tag mono">${esc(item.tag || 'DOC')}</span>
          <span class="doc-card-version mono">${esc(DOCS.version || VERSION)}</span>
        </div>
        <h3 class="doc-card-title">${esc(docLabel(item))}</h3>
        <p class="doc-card-path mono">${esc(item.sourcePath || '')}</p>
        <div class="doc-card-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-doc-open="${esc(item.key)}">${esc(t.docsOpen)}</button>
        </div>
      </article>`).join('')

    grid.querySelectorAll('[data-doc-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-doc-open')
        window.location.hash = `docs?doc=${encodeURIComponent(key)}`
        openDocReader(key)
      })
    })
  }

  function openDocReader(key) {
    const canonical = DOC_BY_KEY[key]
    const meta = (DOCS.meta || []).find((item) => item.key === canonical)
    const markdown = canonical && DOCS.files ? DOCS.files[canonical] : null
    if (!meta || typeof markdown !== 'string' || !window.MagpieMarkdown) return
    const t = UI[state.lang]
    const backdrop = document.getElementById('docReader')
    const titleEl = document.getElementById('docReaderTitle')
    const tagEl = document.getElementById('docReaderTag')
    const versionEl = document.getElementById('docReaderVersion')
    const sourceEl = document.getElementById('docReaderSource')
    const bodyEl = document.getElementById('docReaderBody')
    if (titleEl) titleEl.textContent = docLabel(meta)
    if (tagEl) tagEl.textContent = meta.tag || 'DOC'
    if (versionEl) versionEl.textContent = `v${DOCS.version || VERSION}`
    if (sourceEl) {
      sourceEl.href = meta.source
      sourceEl.textContent = t.docReaderSource
    }
    if (bodyEl) {
      bodyEl.innerHTML = window.MagpieMarkdown.render(markdown, {
        docResolver: (file, rawUrl) => {
          const byPath = MD_PATH_MAP.find(([re]) => re.test(String(rawUrl || '')))
          const doc = byPath ? byPath[1] : MD_LINK_MAP[file]
          return doc ? `#docs?doc=${doc}` : null
        },
      })
      bodyEl.scrollTop = 0
    }
    if (backdrop) {
      backdrop.classList.add('is-open')
      backdrop.setAttribute('aria-hidden', 'false')
    }
  }

  function closeDocReader() {
    const backdrop = document.getElementById('docReader')
    if (backdrop) {
      backdrop.classList.remove('is-open')
      backdrop.setAttribute('aria-hidden', 'true')
    }
    if (window.location.hash.startsWith('#docs?doc=')) {
      history.replaceState(null, '', `${window.location.pathname}${window.location.search}#docs`)
    }
  }

  function syncDocHash() {
    const hash = window.location.hash || ''
    if (!hash.startsWith('#docs?doc=')) return
    const key = decodeURIComponent(hash.slice('#docs?doc='.length).split('&')[0])
    openDocReader(key)
  }

  // 留言板与网站统计：静态站零后端，读取 GitHub 公开 API，结果本地缓存 10 分钟，失败时降级为静态入口。
  const API_REPO = 'https://api.github.com/repos/hongmaple0820/magpie-plugin-pack'
  const STATS_SNAPSHOT = window.MAGPIE_STATS_SNAPSHOT || null
  const CACHE_TTL = 10 * 60 * 1000
  const feedbackState = { loaded: false, issues: null, error: false, repo: null, release: null }

  function readCache(key) {
    try {
      const raw = window.localStorage.getItem(key)
      if (!raw) return null
      const parsed = JSON.parse(raw)
      if (!parsed || !parsed.t || Date.now() - parsed.t > CACHE_TTL) return null
      return parsed.data
    } catch (_err) {
      return null
    }
  }

  function writeCache(key, data) {
    try {
      window.localStorage.setItem(key, JSON.stringify({ t: Date.now(), data }))
    } catch (_err) {
      /* 隐私模式或存储已满时静默降级 */
    }
  }

  function bumpVisits() {
    try {
      const key = 'magpie.pack.site.visits'
      const next = (parseInt(window.localStorage.getItem(key) || '0', 10) || 0) + 1
      window.localStorage.setItem(key, String(next))
      return next
    } catch (_err) {
      return null
    }
  }

  function formatCount(value) {
    if (value == null || value === '') return '—'
    const num = Number(value)
    if (!Number.isFinite(num)) return '—'
    return num >= 1000 ? `${(num / 1000).toFixed(1)}k` : String(num)
  }

  function renderGuestbook() {
    const t = UI[state.lang]
    const listEl = document.getElementById('guestbookList')
    if (!listEl) return
    if (feedbackState.error) {
      listEl.innerHTML = `<p class="guestbook-msg">${esc(t.guestbookError)} <a class="inline-link" href="${REPO_URL}/issues?q=label%3Aguestbook" target="_blank" rel="noreferrer noopener">${esc(t.guestbookOpen)}</a></p>`
      return
    }
    const issues = Array.isArray(feedbackState.issues) ? feedbackState.issues : []
    if (!issues.length) {
      listEl.innerHTML = `<p class="guestbook-msg">${esc(t.guestbookEmpty)}</p>`
      return
    }
    listEl.innerHTML = issues.map((issue) => {
      const author = (issue.user && issue.user.login) || t.guestbookAnonymous
      const date = String(issue.created_at || '').slice(0, 10)
      const rawBody = String(issue.body || '').replace(/\s+/g, ' ').trim()
      const excerpt = rawBody.length > 140 ? `${rawBody.slice(0, 140)}…` : rawBody
      const title = issue.title || '(no title)'
      return `
        <article class="guestbook-item">
          <div class="guestbook-meta mono">
            <span class="guestbook-author">@${esc(author)}</span>
            <span class="guestbook-date">${esc(date)}</span>
          </div>
          <a class="guestbook-title" href="${esc(issue.html_url || '#')}" target="_blank" rel="noreferrer noopener">${esc(title)}</a>
          ${excerpt ? `<p class="guestbook-body">${esc(excerpt)}</p>` : ''}
        </article>`
    }).join('')
  }

  function renderStats() {
    const t = UI[state.lang]
    const repo = feedbackState.repo || {}
    const release = feedbackState.release || {}
    const set = (id, text) => {
      const el = document.getElementById(id)
      if (el) el.textContent = text
    }
    // 实时 API 不可用时退回仓库内的统计快照，避免整块统计区只有「—」看起来像没做。
    const stat = (live, fallback) => formatCount(live != null ? live : fallback)
    const snap = STATS_SNAPSHOT
    set('statStars', stat(repo.stargazers_count, snap && snap.stars))
    set('statForks', stat(repo.forks_count, snap && snap.forks))
    set('statWatchers', stat(repo.subscribers_count, snap && snap.watchers))
    set('statIssues', stat(repo.open_issues_count, snap && snap.issues))
    set('statRelease', release.tag_name ? String(release.tag_name) : `v${VERSION}`)
    const visits = feedbackState.visits
    const visitsEl = document.getElementById('statVisits')
    if (visitsEl) visitsEl.textContent = visits == null ? '—' : `${visits} ${t.statsVisitsUnit}`
    const updatedEl = document.getElementById('statsUpdated')
    if (updatedEl) {
      const when = feedbackState.fetchedAt ? new Date(feedbackState.fetchedAt).toLocaleString() : ''
      if (!feedbackState.repo && STATS_SNAPSHOT && STATS_SNAPSHOT.updated) {
        updatedEl.textContent = t.statsSnapshot.replace('{date}', STATS_SNAPSHOT.updated)
      } else {
        updatedEl.textContent = feedbackState.error
          ? t.statsOffline
          : `${t.statsUpdated}: ${when}`
      }
    }
  }

  async function loadFeedback() {
    const listEl = document.getElementById('guestbookList')
    const t = UI[state.lang]
    feedbackState.visits = bumpVisits()
    feedbackState.fetchedAt = Date.now()

    const cachedIssues = readCache('magpie.pack.site.cache.guestbook')
    const cachedStats = readCache('magpie.pack.site.cache.stats')
    if (cachedIssues) feedbackState.issues = cachedIssues
    if (cachedStats) {
      feedbackState.repo = cachedStats.repo || null
      feedbackState.release = cachedStats.release || null
    }
    if (listEl && !feedbackState.issues) listEl.innerHTML = `<p class="guestbook-msg">${esc(t.guestbookLoading)}</p>`
    renderStats()

    if (cachedIssues && cachedStats) {
      feedbackState.loaded = true
      renderGuestbook()
      return
    }
    if (typeof fetch !== 'function') {
      feedbackState.error = true
      renderGuestbook()
      renderStats()
      return
    }

    try {
      const headers = { Accept: 'application/vnd.github+json' }
      const [issuesRes, repoRes, releaseRes] = await Promise.all([
        fetch(`${API_REPO}/issues?labels=guestbook&state=open&per_page=8&sort=created&direction=desc`, { headers }),
        fetch(API_REPO, { headers }),
        fetch(`${API_REPO}/releases/latest`, { headers }),
      ])
      if (issuesRes.ok) {
        const issues = await issuesRes.json()
        feedbackState.issues = Array.isArray(issues) ? issues.filter((item) => !item.pull_request) : []
        writeCache('magpie.pack.site.cache.guestbook', feedbackState.issues)
      }
      if (repoRes.ok) {
        const repo = await repoRes.json()
        feedbackState.repo = repo
        if (releaseRes.ok) {
          try {
            feedbackState.release = await releaseRes.json()
          } catch (_err) {
            feedbackState.release = null
          }
        }
        writeCache('magpie.pack.site.cache.stats', { repo: feedbackState.repo, release: feedbackState.release })
      }
      feedbackState.error = !issuesRes.ok && !feedbackState.issues
    } catch (_err) {
      feedbackState.error = true
    }
    feedbackState.loaded = true
    renderGuestbook()
    renderStats()
  }

  function renderFeedback() {
    const writeEl = document.getElementById('guestbookWrite')
    if (writeEl) {
      writeEl.href = `${REPO_URL}/issues/new?labels=guestbook&title=${encodeURIComponent('[Guestbook] ')}`
    }
    if (!feedbackState.loaded) {
      loadFeedback()
    } else {
      renderGuestbook()
      renderStats()
    }
  }

  // ── 全站检索：纯前端索引（渠道目录 / FAQ / 更新日志 / 路线图 / 教程 / 文档），零后端零依赖 ──
  let searchIndexCache = { lang: null, items: [] }
  let searchHits = []
  let searchActive = -1
  // 两处输入共用同一份索引：首屏大搜索框（hero）与顶栏命令面板（palette）
  const SEARCH_SCOPES = {
    hero: { input: 'siteSearch', results: 'siteSearchResults' },
    palette: { input: 'searchPaletteInput', results: 'searchPaletteResults' },
  }
  let activeSearchScope = 'hero'

  function searchEls(scope) {
    const cfg = SEARCH_SCOPES[scope] || SEARCH_SCOPES.hero
    return { input: document.getElementById(cfg.input), wrap: document.getElementById(cfg.results) }
  }

  function isTypingTarget(target) {
    const tag = (target && target.tagName) || ''
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target && target.isContentEditable)
  }

  // 抽屉关闭钩子：抽屉的 DOM 绑定在 init() 里，模块级函数只能通过钩子调用，
  // 否则会踩 ReferenceError（openSearchPalette 在模块作用域）
  let closeNavDrawerHook = null

  function openSearchPalette() {
    const palette = document.getElementById('searchPalette')
    if (!palette) return
    // 抽屉与命令面板都盖住页面，同时开着会互相遮挡（层级 95 vs 90）
    if (typeof closeNavDrawerHook === 'function') closeNavDrawerHook()
    palette.hidden = false
    document.body.classList.add('is-search-open')
    const toggle = document.getElementById('searchToggle')
    if (toggle) toggle.setAttribute('aria-expanded', 'true')
    const input = document.getElementById('searchPaletteInput')
    if (input) {
      input.focus()
      input.select()
      if (input.value.trim()) renderSearchResults(input.value, 'palette')
    }
  }

  function closeSearchPalette() {
    const palette = document.getElementById('searchPalette')
    if (palette) palette.hidden = true
    document.body.classList.remove('is-search-open')
    const toggle = document.getElementById('searchToggle')
    if (toggle) toggle.setAttribute('aria-expanded', 'false')
    const { input, wrap } = searchEls('palette')
    if (wrap) {
      wrap.hidden = true
      wrap.innerHTML = ''
    }
    if (input) {
      input.value = ''
      input.setAttribute('aria-expanded', 'false')
    }
    searchHits = []
    searchActive = -1
  }

  function buildSearchIndex() {
    const lang = state.lang
    if (searchIndexCache.lang === lang) return searchIndexCache.items
    const isZh = lang === 'zh'
    const items = []
    for (const c of CHANNELS) {
      const loc = c[lang] || c.zh
      items.push({
        type: 'channel',
        key: c.id,
        title: loc.name,
        sub: `${c.id} · ${loc.detail}`,
        hay: `${c.id} ${c.en?.name || ''} ${c.zh?.name || ''} ${c.en?.detail || ''} ${c.zh?.detail || ''} ${c.mode} ${c.badge}`.toLowerCase(),
      })
    }
    const faq = (GUIDES.faq && GUIDES.faq[lang]) || []
    faq.forEach((it, idx) => items.push({
      type: 'faq',
      key: String(idx),
      title: it.q || '',
      sub: it.a || '',
      hay: `${it.tag || ''} ${it.q || ''} ${it.a || ''}`.toLowerCase(),
    }))
    for (const entry of (RELEASES.changelog || [])) {
      const lines = (isZh ? entry.itemsZh : entry.itemsEn) || []
      items.push({
        type: 'changelog',
        key: String(entry.version),
        title: `v${entry.version} · ${entry.date}`,
        sub: lines.join(' '),
        hay: `v${entry.version} ${entry.version} ${entry.date} ${lines.join(' ')}`.toLowerCase(),
      })
    }
    for (const phase of (RELEASES.roadmap || [])) {
      for (const item of (phase.items || [])) {
        const text = isZh ? item.zh : item.en
        items.push({
          type: 'roadmap',
          key: phase.status,
          title: `${isZh ? phase.titleZh : phase.titleEn} · ${isZh ? phase.scopeZh : phase.scopeEn}`,
          sub: text,
          hay: `${text} ${phase.titleZh || ''} ${phase.titleEn || ''} ${item.zh || ''} ${item.en || ''}`.toLowerCase(),
        })
      }
    }
    const guide = (GUIDES.tutorial && GUIDES.tutorial[lang]) || { steps: [] }
    for (const [idx, step] of (guide.steps || []).entries()) {
      items.push({
        type: 'tutorial',
        key: String(idx),
        title: `${step.n ? `${step.n} · ` : ''}${step.title || ''}`,
        sub: step.body || '',
        hay: `${step.title || ''} ${step.body || ''} ${step.code || ''}`.toLowerCase(),
      })
    }
    // 章节锚点：搜「安装 / 许可证 / 赞助」能直接跳到对应章节，而不是只给文档标题
    const seenSection = new Set()
    document.querySelectorAll('section[id]').forEach((sec) => {
      const id = sec.getAttribute('id')
      if (!id || seenSection.has(id)) return
      seenSection.add(id)
      const heading = sec.querySelector('.sec-title, .hero-title, h2, h1')
      const desc = sec.querySelector('.sec-desc, .hero-lead')
      const title = heading ? heading.textContent.replace(/§/g, ' ').replace(/\s+/g, ' ').trim() : ''
      if (!title) return
      const sub = desc ? desc.textContent.replace(/\s+/g, ' ').trim() : ''
      items.push({
        type: 'section',
        key: id,
        title,
        sub,
        hay: `${id} ${title} ${sub}`.toLowerCase(),
      })
    })
    // 插件包本身也要能被搜到（只搜文档标题会漏掉「鹊巢干什么」这类问题）
    for (const plugin of PLUGINS) {
      const loc = plugin[lang] || plugin.en
      items.push({
        type: 'plugin',
        key: plugin.id,
        title: loc.title,
        sub: loc.summary,
        hay: `${plugin.id} ${plugin.en?.title || ''} ${plugin.zh?.title || ''} ${loc.summary || ''} ${(loc.tags || []).join(' ')} ${(loc.highlights || []).join(' ')}`.toLowerCase(),
      })
    }
    for (const meta of (DOCS.meta || [])) {
      const body = (DOCS.files && DOCS.files[meta.key]) || ''
      items.push({
        type: 'doc',
        key: meta.key,
        title: docLabel(meta),
        sub: meta.sourcePath || '',
        body,
        hay: `${docLabel(meta)} ${meta.titleZh || ''} ${meta.titleEn || ''} ${meta.sourcePath || ''} ${body}`.toLowerCase(),
      })
    }
    searchIndexCache = { lang, items }
    return items
  }

  function searchSnippet(item, query) {
    const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
    const plain = (item.type === 'doc' ? (item.body || '') : (item.sub || ''))
      .replace(/[#>*`|_\[\]()!]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (item.type !== 'doc') return plain.length > 120 ? `${plain.slice(0, 120)}…` : plain
    const lower = plain.toLowerCase()
    const hit = tokens.map((tk) => lower.indexOf(tk)).filter((i) => i >= 0).sort((a, b) => a - b)[0]
    if (hit == null) return `${plain.slice(0, 120)}${plain.length > 120 ? '…' : ''}`
    const start = Math.max(0, hit - 40)
    const cut = plain.slice(start, start + 130)
    return `${start > 0 ? '…' : ''}${cut}${start + 130 < plain.length ? '…' : ''}`
  }

  function renderSearchResults(query, scope = activeSearchScope) {
    activeSearchScope = scope
    const { input, wrap } = searchEls(scope)
    if (!wrap || !input) return
    const q = String(query || '').trim()
    if (!q) {
      wrap.hidden = true
      wrap.innerHTML = ''
      searchHits = []
      searchActive = -1
      input.setAttribute('aria-expanded', 'false')
      return
    }
    const t = UI[state.lang]
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean)
    searchHits = buildSearchIndex()
      .map((item) => {
        if (!tokens.every((tk) => item.hay.includes(tk))) return null
        const titleLower = item.title.toLowerCase()
        const subLower = (item.sub || '').toLowerCase()
        const score = tokens.reduce((n, tk) => n + (titleLower.includes(tk) ? 3 : 0) + (subLower.includes(tk) ? 1 : 0), 0)
        return { item, score }
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, 14)
      .map((hit) => hit.item)
    const kindLabel = {
      channel: t.srChannel, faq: t.srFaq, changelog: t.srChangelog,
      roadmap: t.srRoadmap, tutorial: t.srTutorial, doc: t.srDoc,
      section: t.srSection, plugin: t.srPlugin,
    }
    if (!searchHits.length) {
      wrap.innerHTML = `<p class="sr-empty">${esc(t.srEmpty)}</p><p class="sr-empty sr-empty-hint">${esc(t.searchEmptyHint)}</p>`
    } else {
      const countText = searchHits.length === 1 ? t.searchCountOne : String(t.searchCount).replace('{n}', String(searchHits.length))
      wrap.innerHTML = `<p class="sr-count mono" aria-live="polite">${esc(countText)}</p>` + searchHits.map((item, idx) => `
        <button type="button" class="sr-item" role="option" data-sr-idx="${idx}" aria-selected="false">
          <span class="sr-kind mono">${esc(kindLabel[item.type] || item.type)}</span>
          <span class="sr-text">
            <span class="sr-title">${esc(item.title)}</span>
            <span class="sr-sub">${esc(searchSnippet(item, q))}</span>
          </span>
        </button>`).join('')
    }
    wrap.hidden = false
    input.setAttribute('aria-expanded', 'true')
  }

  function updateSearchActive(scope = activeSearchScope) {
    const { wrap } = searchEls(scope)
    if (!wrap) return
    wrap.querySelectorAll('.sr-item').forEach((el, idx) => {
      const on = idx === searchActive
      el.classList.toggle('is-active', on)
      el.setAttribute('aria-selected', String(on))
      if (on) el.scrollIntoView({ block: 'nearest' })
    })
  }

  function clearSiteSearch() {
    for (const scope of Object.keys(SEARCH_SCOPES)) {
      const { input, wrap } = searchEls(scope)
      if (wrap) {
        wrap.hidden = true
        wrap.innerHTML = ''
      }
      if (input) {
        input.setAttribute('aria-expanded', 'false')
        if (scope === 'hero') input.blur()
      }
    }
    searchHits = []
    searchActive = -1
  }

  function highlightEl(el) {
    if (!el) return
    el.classList.add('is-hit')
    window.setTimeout(() => el.classList.remove('is-hit'), 2200)
  }

  function openSearchHit(item) {
    if (!item) return
    clearSiteSearch()
    closeSearchPalette()
    if (item.type === 'channel') {
      state.channelFilter = 'all'
      state.channelSearch = item.key
      document.querySelectorAll('[data-channel-filter]').forEach((p) => p.classList.toggle('is-active', p.getAttribute('data-channel-filter') === 'all'))
      const channelInput = document.getElementById('channelSearch')
      if (channelInput) channelInput.value = item.key
      renderChannels()
      const section = document.getElementById('channels')
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }
    if (item.type === 'faq') {
      const section = document.getElementById('faq')
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' })
      const detail = document.querySelectorAll('#faqList .faq-item')[Number(item.key)]
      if (detail) {
        detail.open = true
        highlightEl(detail)
      }
      return
    }
    if (item.type === 'changelog') {
      const section = document.getElementById('changelog')
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' })
      highlightEl(document.getElementById(`cl-v${item.key}`))
      return
    }
    if (item.type === 'tutorial') {
      const section = document.getElementById('tutorial')
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' })
      highlightEl(document.querySelectorAll('#tutorialList .guide-step')[Number(item.key)])
      return
    }
    if (item.type === 'roadmap') {
      const section = document.getElementById('roadmap')
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' })
      highlightEl(document.getElementById(`rm-${item.key}`))
      return
    }
    if (item.type === 'doc') {
      window.location.hash = `docs?doc=${encodeURIComponent(item.key)}`
      openDocReader(item.key)
      return
    }
    if (item.type === 'section') {
      const el = document.getElementById(item.key)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        highlightEl(el)
        try {
          history.replaceState(null, '', `#${item.key}`)
        } catch (_) {}
      }
      return
    }
    if (item.type === 'plugin') {
      const section = document.getElementById('plugins')
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' })
      highlightEl(document.querySelector(`[data-plugin-id="${item.key}"]`) || section)
    }
  }

  function renderAll() {
    renderStaticCopy()
    applyVersionPlaceholders()
    renderPlugins()
    renderChannels()
    renderInstallBuilder()
    renderPillarsAndSteps()
    renderReleases()
    renderGuides()
    renderDocs()
    renderFeedback()
    if (state.activePluginId) openDrawer(state.activePluginId)
    if ((window.location.hash || '').startsWith('#docs?doc=')) syncDocHash()
  }

  function init() {
    // 快速上到顶 / 下到底：固定悬浮按钮；到达边界弱化，尊重减动效偏好。
    const jumpTopBtn = document.getElementById('jumpTop')
    const jumpBottomBtn = document.getElementById('jumpBottom')
    if (jumpTopBtn && jumpBottomBtn) {
      const prefersReducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const pageBottom = () => Math.max(
        0,
        Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0) - window.innerHeight
      )
      const syncQuickJump = () => {
        const y = window.scrollY || document.documentElement.scrollTop || 0
        jumpTopBtn.classList.toggle('is-at-edge', y <= 2)
        jumpBottomBtn.classList.toggle('is-at-edge', pageBottom() - y <= 2)
      }
      const scrollToEdge = (edge) => {
        const top = edge === 'top' ? 0 : pageBottom()
        window.scrollTo({ top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
        syncQuickJump()
      }
      jumpTopBtn.addEventListener('click', () => scrollToEdge('top'))
      jumpBottomBtn.addEventListener('click', () => scrollToEdge('bottom'))
      let jumpTicking = false
      window.addEventListener('scroll', () => {
        if (jumpTicking) return
        jumpTicking = true
        const run = () => { jumpTicking = false; syncQuickJump() }
        if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(run)
        else window.setTimeout(run, 80)
      }, { passive: true })
      window.addEventListener('resize', syncQuickJump)
      syncQuickJump()
    }

    const langBtn = document.getElementById('langToggle')
    if (langBtn) {
      langBtn.addEventListener('click', () => {
        state.lang = state.lang === 'zh' ? 'en' : 'zh'
        safeStorageSet(STORAGE_LANG, state.lang)
        renderAll()
      })
    }

    const themeBtn = document.getElementById('themeToggle')
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        state.theme = state.theme === 'dark' ? 'light' : 'dark'
        safeStorageSet(STORAGE_THEME, state.theme)
        applyTheme()
      })
    }

    document.querySelectorAll('[data-channel-filter]').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.channelFilter = pill.getAttribute('data-channel-filter') || 'all'
        document.querySelectorAll('[data-channel-filter]').forEach((p) => p.classList.toggle('is-active', p === pill))
        renderChannels()
      })
    })

    const searchEl = document.getElementById('channelSearch')
    if (searchEl) {
      searchEl.addEventListener('input', (e) => {
        state.channelSearch = e.target.value || ''
        renderChannels()
      })
    }

    // 首屏大搜索框与顶栏命令面板共用一套索引与交互
    for (const scope of Object.keys(SEARCH_SCOPES)) {
      const { input, wrap } = searchEls(scope)
      if (!input || !wrap) continue
      input.addEventListener('input', () => {
        searchActive = -1
        renderSearchResults(input.value, scope)
      })
      input.addEventListener('focus', () => {
        if (input.value.trim()) renderSearchResults(input.value, scope)
      })
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (scope === 'palette') closeSearchPalette()
          else clearSiteSearch()
          return
        }
        if (!searchHits.length) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const delta = e.key === 'ArrowDown' ? 1 : -1
          searchActive = (searchActive + delta + searchHits.length) % searchHits.length
          updateSearchActive(scope)
        } else if (e.key === 'Enter') {
          e.preventDefault()
          openSearchHit(searchHits[searchActive >= 0 ? searchActive : 0])
        }
      })
      wrap.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('[data-sr-idx]') : null
        if (!btn) return
        openSearchHit(searchHits[Number(btn.getAttribute('data-sr-idx'))])
      })
    }

    const siteSearchBox = document.getElementById('siteSearchBox')
    if (siteSearchBox) {
      // 点首屏搜索框以外的地方收起内联结果（命令面板有自己的遮罩）
      document.addEventListener('click', (e) => {
        if (siteSearchBox.contains(e.target)) return
        const palette = document.getElementById('searchPalette')
        if (palette && !palette.hidden && palette.contains(e.target)) return
        const { wrap } = searchEls('hero')
        if (wrap) wrap.hidden = true
      })
    }

    // Ctrl/⌘+K 与 / 直接开命令面板：无论滚到哪都能搜，不用先滚回首屏
    document.addEventListener('keydown', (e) => {
      if (isTypingTarget(e.target)) return
      const isSlash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey
      const isPaletteShortcut = (e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'k'
      if (!isSlash && !isPaletteShortcut) return
      e.preventDefault()
      openSearchPalette()
    })

    const searchToggle = document.getElementById('searchToggle')
    if (searchToggle) searchToggle.addEventListener('click', () => openSearchPalette())
    const searchPalette = document.getElementById('searchPalette')
    if (searchPalette) {
      searchPalette.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('[data-search-close]')) closeSearchPalette()
      })
    }
    const searchPaletteClose = document.getElementById('searchPaletteClose')
    if (searchPaletteClose) searchPaletteClose.addEventListener('click', () => closeSearchPalette())
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return
      const palette = document.getElementById('searchPalette')
      if (palette && !palette.hidden) {
        e.preventDefault()
        closeSearchPalette()
      }
    })

    // ── 顶部导航折叠：桌面「更多」下拉 + 窄屏汉堡抽屉 ─────────────────────
    // 14 个章节入口不再挤成一行；窄屏改由抽屉列全，不用横向滚动把入口藏掉
    const navMore = document.getElementById('navMore')
    const navMoreBtn = document.getElementById('navMoreBtn')
    const navMorePanel = document.getElementById('navMorePanel')
    const navToggle = document.getElementById('navToggle')
    const navDrawer = document.getElementById('navDrawer')
    const navDrawerList = document.getElementById('navDrawerList')
    const NAV_COLLAPSE_QUERY = '(min-width: 1121px)'

    function setNavMore(open) {
      if (!navMoreBtn || !navMorePanel) return
      navMoreBtn.setAttribute('aria-expanded', String(!!open))
      navMorePanel.hidden = !open
    }

    function navMoreIsOpen() {
      return !!(navMoreBtn && navMoreBtn.getAttribute('aria-expanded') === 'true')
    }

    // 抽屉内容从 #siteNav 克隆：菜单只有一份数据源，改 HTML 不会漏改抽屉
    function buildNavDrawer() {
      if (!navDrawerList) return
      const links = Array.from(document.querySelectorAll('#siteNav a'))
      if (!links.length) return
      const items = links.map((link) => {
        const clone = link.cloneNode(true)
        clone.className = 'nav-drawer-link'
        // 克隆保留 data-i18n，切中英文时抽屉标签自动跟着变
        const numEl = clone.querySelector('.nav-num')
        const num = numEl ? numEl.textContent.trim() : ''
        return { order: parseInt(num, 10) || 0, clone }
      })
      // 「更多」里的条目在 DOM 中排在后面，按编号重排回 01…14
      items.sort((a, b) => a.order - b.order)
      navDrawerList.replaceChildren(...items.map((item) => item.clone))
    }

    function openNavDrawer() {
      if (!navDrawer) return
      // 命令面板优先级更高，先收起再开抽屉，避免两层遮罩叠在一起
      closeSearchPalette()
      buildNavDrawer()
      setNavMore(false)
      navDrawer.hidden = false
      document.body.classList.add('is-nav-open')
      if (navToggle) navToggle.setAttribute('aria-expanded', 'true')
      const closeBtn = document.getElementById('navDrawerClose')
      if (closeBtn) closeBtn.focus({ preventScroll: true })
    }

    function closeNavDrawer() {
      if (!navDrawer || navDrawer.hidden) return
      navDrawer.hidden = true
      document.body.classList.remove('is-nav-open')
      if (navToggle) {
        navToggle.setAttribute('aria-expanded', 'false')
        navToggle.focus({ preventScroll: true })
      }
    }

    if (navToggle) navToggle.addEventListener('click', () => openNavDrawer())
    closeNavDrawerHook = closeNavDrawer
    if (navDrawer) {
      navDrawer.addEventListener('click', (e) => {
        const target = e.target
        if (!target || !target.closest) return
        if (target.closest('[data-nav-close]')) {
          closeNavDrawer()
          return
        }
        if (target.closest('a')) closeNavDrawer()
      })
    }
    const navDrawerCloseBtn = document.getElementById('navDrawerClose')
    if (navDrawerCloseBtn) navDrawerCloseBtn.addEventListener('click', () => closeNavDrawer())

    if (navMoreBtn) {
      navMoreBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        setNavMore(!navMoreIsOpen())
      })
    }
    if (navMorePanel) {
      navMorePanel.addEventListener('click', (e) => {
        const target = e.target
        if (target && target.closest && target.closest('a')) setNavMore(false)
      })
    }
    document.addEventListener('click', (e) => {
      if (!navMoreIsOpen()) return
      if (navMore && e.target && navMore.contains(e.target)) return
      setNavMore(false)
    })
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return
      if (navMoreIsOpen()) {
        setNavMore(false)
        if (navMoreBtn) navMoreBtn.focus({ preventScroll: true })
        return
      }
      const drawer = document.getElementById('navDrawer')
      if (drawer && !drawer.hidden) {
        e.preventDefault()
        closeNavDrawer()
      }
    })
    // 拉宽窗口回到桌面断点时，抽屉的入口已经回到顶栏，收起来避免挡住页面
    if (typeof window.matchMedia === 'function') {
      const navWide = window.matchMedia(NAV_COLLAPSE_QUERY)
      const onNavWide = (e) => {
        if (e.matches) closeNavDrawer()
      }
      if (typeof navWide.addEventListener === 'function') navWide.addEventListener('change', onNavWide)
      else if (typeof navWide.addListener === 'function') navWide.addListener(onNavWide)
    }

    buildNavDrawer()

    document.querySelectorAll('[data-install-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.installTab = btn.getAttribute('data-install-tab') || 'windows'
        renderInstallBuilder()
      })
    })

    const selectAllBtn = document.getElementById('selectAllPkgs')
    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', () => {
        state.selectedPkgs = new Set(PLUGINS.map((p) => p.id))
        renderInstallBuilder()
      })
    }

    const copyInstallBtn = document.getElementById('copyInstallBtn')
    if (copyInstallBtn) {
      copyInstallBtn.addEventListener('click', () => copyText(buildInstallSnippet(), copyInstallBtn))
    }

    const closeBtn = document.getElementById('drawerClose')
    if (closeBtn) closeBtn.addEventListener('click', closeDrawer)
    const modal = document.getElementById('docsModal')
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeDrawer()
      })
    }

    const docReader = document.getElementById('docReader')
    const docReaderClose = document.getElementById('docReaderClose')
    if (docReaderClose) docReaderClose.addEventListener('click', closeDocReader)
    if (docReader) {
      docReader.addEventListener('click', (e) => {
        if (e.target === docReader) closeDocReader()
      })
    }
    window.addEventListener('hashchange', syncDocHash)
    syncDocHash()

    const lb = document.getElementById('qrLightbox')
    const lbImg = document.getElementById('qrLightboxImg')
    const lbCap = document.getElementById('qrLightboxCaption')
    const lbClose = document.getElementById('qrLightboxClose')
    const lbPrev = document.getElementById('qrLightboxPrev')
    const lbNext = document.getElementById('qrLightboxNext')
    const lbBackdrop = document.getElementById('qrLightboxBackdrop')
    const galleryImgs = Array.from(document.querySelectorAll('.showcase-card img'))
    let lbMode = 'qr'
    let lbIndex = 0

    function openGalleryLightbox(index) {
      if (!lb || !lbImg || !galleryImgs.length) return
      lbMode = 'gallery'
      lbIndex = ((index % galleryImgs.length) + galleryImgs.length) % galleryImgs.length
      const img = galleryImgs[lbIndex]
      const fig = img.closest('figure')
      const capEl = fig ? fig.querySelector('figcaption') : null
      const caption = (capEl && capEl.textContent ? capEl.textContent.trim() : img.alt) || ''
      lbImg.src = img.getAttribute('src') || ''
      lbImg.alt = img.alt || 'Zoomed screenshot'
      if (lbCap) lbCap.textContent = `${lbIndex + 1} / ${galleryImgs.length} · ${caption}`
      lb.classList.remove('is-qr')
      lb.classList.add('is-open')
      lb.setAttribute('aria-hidden', 'false')
    }

    function openQrLightbox(src, rawTitle) {
      if (!lb || !lbImg) return
      lbMode = 'qr'
      const t = UI[state.lang]
      const titleKey =
        rawTitle === 'Alipay' ? 'qrAlipay' :
        rawTitle === 'Knowledge Planet' ? 'planetTitle' :
        rawTitle === 'WeChat Official Account' ? 'oaTitle' :
        rawTitle === 'WeChat Pay' ? 'qrWechat' : null
      const caption = titleKey ? (t[titleKey] || rawTitle || '') : (rawTitle || '')
      lbImg.src = src
      lbImg.alt = caption || 'Zoomed preview'
      if (lbCap) lbCap.textContent = caption
      lb.classList.add('is-qr')
      lb.classList.add('is-open')
      lb.setAttribute('aria-hidden', 'false')
    }

    function closeQrLightbox() {
      if (!lb) return
      lb.classList.remove('is-open')
      lb.setAttribute('aria-hidden', 'true')
    }

    galleryImgs.forEach((img, idx) => {
      img.addEventListener('click', () => openGalleryLightbox(idx))
    })

    document.querySelectorAll('#community img[data-zoom-src]').forEach((img) => {
      img.addEventListener('click', () => {
        openQrLightbox(img.getAttribute('src') || img.getAttribute('data-zoom-src'), img.getAttribute('data-zoom-title'))
      })
    })
    // 教程配图与文档阅读器图片都会动态重渲染，用事件委托保证放大始终可用。
    document.addEventListener('click', (event) => {
      const target = event.target && event.target.closest ? event.target.closest('#tutorial img[data-zoom-src], #docReaderBody img[data-zoom-src]') : null
      if (target) openQrLightbox(target.getAttribute('src') || target.getAttribute('data-zoom-src'), target.getAttribute('alt') || '')
    })
    if (lbPrev) lbPrev.addEventListener('click', () => { if (lbMode === 'gallery') openGalleryLightbox(lbIndex - 1) })
    if (lbNext) lbNext.addEventListener('click', () => { if (lbMode === 'gallery') openGalleryLightbox(lbIndex + 1) })
    if (lbClose) lbClose.addEventListener('click', closeQrLightbox)
    if (lbBackdrop) lbBackdrop.addEventListener('click', closeQrLightbox)

    document.addEventListener('keydown', (e) => {
      if (lb && lb.classList.contains('is-open')) {
        if (e.key === 'Escape') closeQrLightbox()
        else if (e.key === 'ArrowLeft' && lbMode === 'gallery') openGalleryLightbox(lbIndex - 1)
        else if (e.key === 'ArrowRight' && lbMode === 'gallery') openGalleryLightbox(lbIndex + 1)
      } else if (e.key === 'Escape' && state.activePluginId) {
        closeDrawer()
      } else if (e.key === 'Escape') {
        const reader = document.getElementById('docReader')
        if (reader && reader.classList.contains('is-open')) closeDocReader()
      }
    })

    function initSponsorRibbon() {
      const ribbon = document.getElementById('sponsorRibbon')
      if (!ribbon) return
      const slides = Array.from(ribbon.querySelectorAll('[data-sponsor-slide]'))
      const prevBtn = document.getElementById('sponsorPrev')
      const nextBtn = document.getElementById('sponsorNext')
      const dismissBtn = document.getElementById('sponsorDismiss')
      const STORAGE_KEY = 'magpie_sponsor_ribbon_dismissed_v1'
      try {
        if (window.localStorage && window.localStorage.getItem(STORAGE_KEY) === '1') {
          ribbon.hidden = true
          return
        }
      } catch (_) {}

      let idx = 0
      let timer = 0
      const reduced = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)

      function show(nextIdx) {
        if (!slides.length) return
        idx = ((nextIdx % slides.length) + slides.length) % slides.length
        slides.forEach((slide, i) => {
          const active = i === idx
          slide.hidden = !active
          slide.classList.toggle('is-active', active)
        })
      }

      function stopAuto() {
        if (timer) {
          window.clearInterval(timer)
          timer = 0
        }
      }

      function startAuto() {
        if (reduced || slides.length < 2 || ribbon.hidden) return
        stopAuto()
        timer = window.setInterval(() => show(idx + 1), 7000)
      }

      if (prevBtn) prevBtn.addEventListener('click', () => { show(idx - 1); startAuto() })
      if (nextBtn) nextBtn.addEventListener('click', () => { show(idx + 1); startAuto() })
      if (dismissBtn) {
        dismissBtn.addEventListener('click', () => {
          stopAuto()
          ribbon.hidden = true
          try {
            if (window.localStorage) window.localStorage.setItem(STORAGE_KEY, '1')
          } catch (_) {}
        })
      }
      ribbon.addEventListener('mouseenter', stopAuto)
      ribbon.addEventListener('mouseleave', startAuto)
      ribbon.addEventListener('focusin', stopAuto)
      ribbon.addEventListener('focusout', startAuto)
      show(0)
      startAuto()
    }

    initSponsorRibbon()
    renderAll()

    // 可分享的搜索深链：?search=安装 直接打开命令面板并填充关键词
    try {
      const deepQuery = new URLSearchParams(window.location.search).get('search')
      if (deepQuery && deepQuery.trim()) {
        openSearchPalette()
        const input = document.getElementById('searchPaletteInput')
        if (input) {
          input.value = deepQuery.trim()
          renderSearchResults(deepQuery.trim(), 'palette')
        }
      }
    } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init)
  } else {
    init()
  }
})()
