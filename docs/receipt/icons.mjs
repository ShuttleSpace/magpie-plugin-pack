// 统一 Agent / Provider 品牌元数据与精细 SVG 矢量图标库（零 innerHTML，全安全 DOM 创建）。
const SVGNS = "http://www.w3.org/2000/svg";

export const CLIENTS = {
  claude: { id: "claude", name: "Claude Code", short: "Claude", color: "#d97757", glyph: "claude" },
  "claude-desktop": { id: "claude-desktop", name: "Claude Desktop", short: "Claude", color: "#d97757", glyph: "claude" },
  "claude-science": { id: "claude-science", name: "Claude Science", short: "Claude", color: "#d97757", glyph: "claude" },
  "claude#mem": { id: "claude#mem", name: "Claude · mem", short: "Claude·M", color: "#d97757", glyph: "claude" },
  anthropic: { id: "anthropic", name: "Anthropic", short: "Claude", color: "#d97757", glyph: "claude" },
  codex: { id: "codex", name: "Codex", short: "Codex", color: "#10a37f", glyph: "codex" },
  openai: { id: "openai", name: "OpenAI", short: "OpenAI", color: "#10a37f", glyph: "codex" },
  chatgpt: { id: "chatgpt", name: "ChatGPT", short: "GPT", color: "#10a37f", glyph: "codex" },
  dsh: { id: "dsh", name: "DeepSeek Harness", short: "DSH", color: "#4d6bfe", glyph: "deepseek" },
  deepseek: { id: "deepseek", name: "DeepSeek", short: "DeepSeek", color: "#4d6bfe", glyph: "deepseek" },
  "ds-bot": { id: "ds-bot", name: "DS Bot", short: "DS Bot", color: "#4d6bfe", glyph: "deepseek" },
  antigravity: { id: "antigravity", name: "Antigravity", short: "AGY", color: "#8b5cf6", glyph: "antigravity" },
  agy: { id: "agy", name: "Antigravity CLI", short: "AGY", color: "#8b5cf6", glyph: "antigravity" },
  gemini: { id: "gemini", name: "Gemini CLI", short: "Gemini", color: "#4285f4", glyph: "gemini" },
  google: { id: "google", name: "Google", short: "Gemini", color: "#4285f4", glyph: "gemini" },
  cursor: { id: "cursor", name: "Cursor", short: "Cursor", color: "#38bdf8", glyph: "cursor" },
  "cursor-local": { id: "cursor-local", name: "Cursor Private", short: "Cursor", color: "#38bdf8", glyph: "cursor" },
  copilot: { id: "copilot", name: "GitHub Copilot", short: "Copilot", color: "#22c55e", glyph: "copilot" },
  "copilot-jetbrains": { id: "copilot-jetbrains", name: "Copilot JB", short: "Copilot", color: "#22c55e", glyph: "copilot" },
  opencode: { id: "opencode", name: "OpenCode", short: "OpenCode", color: "#f59e0b", glyph: "opencode" },
  openchamber: { id: "openchamber", name: "OpenChamber", short: "Chamber", color: "#f59e0b", glyph: "opencode" },
  mimocode: { id: "mimocode", name: "MiMo Code", short: "MiMo", color: "#ff6900", glyph: "opencode" },
  kilo: { id: "kilo", name: "Kilo Code", short: "Kilo", color: "#eab308", glyph: "opencode" },
  kimi: { id: "kimi", name: "Kimi Code", short: "Kimi", color: "#0ea5e9", glyph: "kimi" },
  qwen: { id: "qwen", name: "Qwen Code", short: "Qwen", color: "#a855f7", glyph: "qwen" },
  qwenpaw: { id: "qwenpaw", name: "QwenPaw", short: "QwenPaw", color: "#a855f7", glyph: "qwen" },
  glm: { id: "glm", name: "GLM Coding", short: "GLM", color: "#06b6d4", glyph: "hex" },
  zhipu: { id: "zhipu", name: "智谱清言", short: "智谱", color: "#06b6d4", glyph: "hex" },
  zcode: { id: "zcode", name: "ZCode", short: "ZCode", color: "#06b6d4", glyph: "hex" },
  minimax: { id: "minimax", name: "MiniMax", short: "MiniMax", color: "#f43f5e", glyph: "wave" },
  "minimax-code": { id: "minimax-code", name: "MiniMax Code", short: "MiniMax", color: "#f43f5e", glyph: "wave" },
  ark: { id: "ark", name: "火山方舟", short: "方舟", color: "#fb923c", glyph: "bolt" },
  trae: { id: "trae", name: "TRAE", short: "TRAE", color: "#14b8a6", glyph: "bolt" },
  "trae-cn": { id: "trae-cn", name: "TRAE CN", short: "TRAE CN", color: "#14b8a6", glyph: "bolt" },
  qoder: { id: "qoder", name: "Qoder", short: "Qoder", color: "#6366f1", glyph: "hex" },
  "qoder-cn": { id: "qoder-cn", name: "Qoder CN", short: "Qoder CN", color: "#6366f1", glyph: "hex" },
  workbuddy: { id: "workbuddy", name: "WorkBuddy", short: "WBuddy", color: "#3b82f6", glyph: "wave" },
  "workbuddy-ai": { id: "workbuddy-ai", name: "WorkBuddy AI", short: "WBuddy AI", color: "#60a5fa", glyph: "wave" },
  codebuddy: { id: "codebuddy", name: "CodeBuddy", short: "CBuddy", color: "#2563eb", glyph: "opencode" },
  windsurf: { id: "windsurf", name: "Windsurf", short: "Windsurf", color: "#06b6d4", glyph: "wave" },
  cline: { id: "cline", name: "Cline", short: "Cline", color: "#64748b", glyph: "opencode" },
  roo: { id: "roo", name: "Roo Code", short: "Roo", color: "#818cf8", glyph: "opencode" },
  openclaw: { id: "openclaw", name: "OpenClaw", short: "OpenClaw", color: "#ef4444", glyph: "bolt" },
  grok: { id: "grok", name: "Grok Build", short: "Grok", color: "#94a3b8", glyph: "bolt" },
  "grok-app": { id: "grok-app", name: "Grok App", short: "Grok", color: "#94a3b8", glyph: "bolt" },
  pi: { id: "pi", name: "Pi", short: "Pi", color: "#ec4899", glyph: "hex" },
  omp: { id: "omp", name: "omp", short: "omp", color: "#f472b6", glyph: "hex" },
  omo: { id: "omo", name: "OmO", short: "OmO", color: "#c084fc", glyph: "hex" },
  goose: { id: "goose", name: "Goose", short: "Goose", color: "#22d3ee", glyph: "wave" },
  hermes: { id: "hermes", name: "Hermes Agent", short: "Hermes", color: "#fbbf24", glyph: "bolt" },
  droid: { id: "droid", name: "Factory Droid", short: "Droid", color: "#f97316", glyph: "hex" },
  devin: { id: "devin", name: "Devin", short: "Devin", color: "#2dd4bf", glyph: "wave" },
  astrbot: { id: "astrbot", name: "AstrBot", short: "AstrBot", color: "#a78bfa", glyph: "gemini" },
  jcode: { id: "jcode", name: "jcode", short: "jcode", color: "#34d399", glyph: "opencode" },
  t3code: { id: "t3code", name: "T3 Code", short: "T3 Code", color: "#e879f9", glyph: "opencode" },
  cherrystudio: { id: "cherrystudio", name: "Cherry Studio", short: "Cherry", color: "#fb7185", glyph: "wave" },
  vscode: { id: "vscode", name: "VS Code", short: "VS Code", color: "#38bdf8", glyph: "opencode" },
  "vscode-insiders": { id: "vscode-insiders", name: "VS Code Insiders", short: "VSCode·I", color: "#22c55e", glyph: "opencode" },
  vscodium: { id: "vscodium", name: "VSCodium", short: "VSCodium", color: "#60a5fa", glyph: "opencode" },
  zed: { id: "zed", name: "Zed", short: "Zed", color: "#3b82f6", glyph: "bolt" },
  crush: { id: "crush", name: "Crush", short: "Crush", color: "#ec4899", glyph: "bolt" },
  vibe: { id: "vibe", name: "Mistral Vibe", short: "Vibe", color: "#f97316", glyph: "wave" },
  stepcode: { id: "stepcode", name: "StepCode", short: "Step", color: "#38bdf8", glyph: "hex" },
  deveco: { id: "deveco", name: "DevEco Code", short: "DevEco", color: "#3b82f6", glyph: "hex" },
  air: { id: "air", name: "JetBrains Air", short: "Air", color: "#f43f5e", glyph: "bolt" },
  "air-ide": { id: "air-ide", name: "Air (JB IDEs)", short: "Air IDE", color: "#f43f5e", glyph: "bolt" },
  obsidian: { id: "obsidian", name: "Obsidian", short: "Obsidian", color: "#a855f7", glyph: "hex" },
  human: { id: "human", name: "你", short: "你", color: "#64748b", glyph: "user" },
  magpie: { id: "magpie", name: "鹊楼", short: "鹊楼", color: "#5b7cfa", glyph: "magpie" },
};

const PALETTE = ["#3b82f6", "#10b981", "#8b5cf6", "#f59e0b", "#06b6d4", "#ec4899", "#6366f1", "#14b8a6"];

function hashColor(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function clientMeta(id) {
  const raw = String(id ?? "");
  const key = raw.toLowerCase();
  if (CLIENTS[key]) return CLIENTS[key];
  // 宿主动态 WSL 变体：如 claude@wsl:Ubuntu-24.04 / hermes@wsl:Ubuntu-24.04
  const wsl = /^([^@]+)@wsl:(.+)$/i.exec(raw);
  if (wsl) {
    const base = clientMeta(wsl[1]);
    return { ...base, id: key, name: `${base.name} · WSL ${wsl[2]}`, short: `${base.short}·WSL` };
  }
  // 模糊前缀匹配，如 claude-code / deepseek-ai / google-antigravity
  for (const [k, v] of Object.entries(CLIENTS)) {
    if (k.length >= 3 && key.includes(k)) return { ...v, id: key, name: raw || v.name };
  }
  const clean = raw || "unknown";
  return { id: clean, name: clean, short: clean.slice(0, 10), color: hashColor(clean), glyph: "mono" };
}

function s(tag, attrs = {}) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

// 品牌微图形（16x16 viewBox，单色 currentColor）
const BRAND_PATHS = {
  claude: [
    ["path", { d: "M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round" }],
  ],
  codex: [
    ["circle", { cx: "8", cy: "8", r: "5.2", fill: "none", stroke: "currentColor", "stroke-width": "1.6" }],
    ["circle", { cx: "8", cy: "8", r: "2", fill: "currentColor" }],
  ],
  deepseek: [
    ["path", { d: "M2.5 9.5c1.5-3.2 4.2-4.8 7.5-4.8 1.7 0 3 .7 3.8 1.8-.9.3-1.6.9-2 1.8-.8 1.9-2.8 3.2-5.4 3.2-1.8 0-3.1-.7-3.9-2z", fill: "currentColor" }],
    ["circle", { cx: "10.3", cy: "6.8", r: "0.8", fill: "#141518" }],
  ],
  antigravity: [
    ["path", { d: "M8 2L13.5 12.5H10.5L8 7.5L5.5 12.5H2.5L8 2Z", fill: "currentColor" }],
  ],
  gemini: [
    ["path", { d: "M8 1.8C8.5 5.4 10.6 7.5 14.2 8C10.6 8.5 8.5 10.6 8 14.2C7.5 10.6 5.4 8.5 1.8 8C5.4 7.5 7.5 5.4 8 1.8Z", fill: "currentColor" }],
  ],
  cursor: [
    ["path", { d: "M3 2.5L13.2 7.5L8.6 9.1L7 13.5L3 2.5Z", fill: "currentColor" }],
  ],
  copilot: [
    ["rect", { x: "2.5", y: "5", width: "11", height: "6.5", rx: "3", fill: "none", stroke: "currentColor", "stroke-width": "1.5" }],
    ["circle", { cx: "6", cy: "8.2", r: "1.1", fill: "currentColor" }],
    ["circle", { cx: "10", cy: "8.2", r: "1.1", fill: "currentColor" }],
  ],
  opencode: [
    ["path", { d: "M4.5 5.2L7.5 8L4.5 10.8M8.8 10.8H12", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  kimi: [
    ["path", { d: "M10.8 2.8A5.6 5.6 0 1 0 13.2 11.4A4.5 4.5 0 1 1 10.8 2.8Z", fill: "currentColor" }],
  ],
  qwen: [
    ["circle", { cx: "8", cy: "8", r: "4.6", fill: "none", stroke: "currentColor", "stroke-width": "1.6" }],
    ["path", { d: "M9.5 9.5L13 13", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round" }],
  ],
  hex: [
    ["path", { d: "M8 2L13 5V11L8 14L3 11V5L8 2Z", fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linejoin": "round" }],
  ],
  wave: [
    ["path", { d: "M2.5 9.5Q5 4.5 8 8T13.5 6.5", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round" }],
  ],
  bolt: [
    ["path", { d: "M9 1.8L3.8 8.8H8L7 14.2L12.2 7.2H8L9 1.8Z", fill: "currentColor" }],
  ],
  user: [
    ["circle", { cx: "8", cy: "5.5", r: "2.4", fill: "currentColor" }],
    ["path", { d: "M3.2 13.2C3.8 10.7 5.7 9.5 8 9.5s4.2 1.2 4.8 3.7", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round" }],
  ],
  magpie: [
    ["path", { d: "M3 10.5L7.5 4.5L13 3.5L10.2 8.8L13 12.2L8.2 10.8L3 10.5Z", fill: "currentColor" }],
  ],
};

export function brandSvg(clientId, size = 14) {
  const meta = clientMeta(clientId);
  const svg = s("svg", { width: size, height: size, viewBox: "0 0 16 16", "aria-hidden": "true" });
  const shapes = BRAND_PATHS[meta.glyph];
  if (shapes) {
    for (const [tag, attrs] of shapes) svg.append(s(tag, attrs));
  } else {
    const t = s("text", {
      x: "8", y: "8.5", "text-anchor": "middle", "dominant-baseline": "middle",
      fill: "currentColor", "font-size": "9.5", "font-weight": "700", "font-family": "var(--font)",
    });
    t.textContent = (meta.short || "?").slice(0, 1).toUpperCase();
    svg.append(t);
  }
  return svg;
}

// UI 导航与动作图标（16x16 viewBox）
const UI_PATHS = {
  overview: [["rect", { x: "2", y: "2", width: "5", height: "5", rx: "1.3" }], ["rect", { x: "9", y: "2", width: "5", height: "5", rx: "1.3" }], ["rect", { x: "2", y: "9", width: "5", height: "5", rx: "1.3" }], ["rect", { x: "9", y: "9", width: "5", height: "5", rx: "1.3" }]],
  sessions: [["path", { d: "M3 4.5h10M3 8h7M3 11.5h9" }]],
  quotas: [["circle", { cx: "8", cy: "8", r: "5.5" }], ["path", { d: "M8 2.5A5.5 5.5 0 0 1 13.5 8H8Z" }]],
  usage: [["path", { d: "M3 12.5V8.5M7 12.5V4.5M11 12.5V6.5M2 12.5h12" }]],
  messages: [["path", { d: "M2.5 8L13.5 3L10.5 13L7.5 9.2L2.5 8Z" }]],
  settings: [["circle", { cx: "8", cy: "8", r: "2.3" }], ["path", { d: "M8 2v1.6M8 12.4V14M2 8h1.6M12.4 8H14M3.8 3.8l1.1 1.1M11.1 11.1l1.1 1.1M12.2 3.8l-1.1 1.1M4.9 11.1l-1.1 1.1" }]],
  orb: [["circle", { cx: "8", cy: "8", r: "5.5" }], ["path", { d: "M8 2.5v11" }]],
  bar: [["rect", { x: "1.8", y: "5.5", width: "12.4", height: "5", rx: "2.5" }]],
  dock: [["rect", { x: "5.5", y: "1.8", width: "5", height: "12.4", rx: "2.5" }]],
  eye: [["path", { d: "M1.8 8s2.4-4 6.2-4 6.2 4 6.2 4-2.4 4-6.2 4-6.2-4-6.2-4Z" }], ["circle", { cx: "8", cy: "8", r: "1.7" }]],
  eyeOff: [["path", { d: "M2 2l12 12M6.2 4.3A6.5 6.5 0 0 1 8 4c3.8 0 6.2 4 6.2 4a10 10 0 0 1-1.9 2.3M9.8 11.7A6.5 6.5 0 0 1 8 12c-3.8 0-6.2-4-6.2-4a10 10 0 0 1 2.2-2.6" }]],
  refresh: [["path", { d: "M13 8a5 5 0 1 1-1.3-3.4M13 2.5v2.6h-2.6" }]],
  external: [["path", { d: "M9.5 2.5h4v4M13.5 2.5L7.5 8.5M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" }]],
  chevronDown: [["path", { d: "M4 6l4 4 4-4" }]],
  chevronUp: [["path", { d: "M4 10l4-4 4 4" }]],
  chevronLeft: [["path", { d: "M10 4l-4 4 4 4" }]],
  chevronRight: [["path", { d: "M6 4l4 4-4 4" }]],
  send: [["path", { d: "M2.5 7.8L13.5 2.8L10.6 13.2L7.7 9.1L2.5 7.8Z" }]],
  alert: [["path", { d: "M8 2.2L14 13H2L8 2.2Z" }], ["path", { d: "M8 6.5v3M8 11.2v.2" }]],
  sparkles: [["path", { d: "M8 2l1.2 3.8L13 7l-3.8 1.2L8 12l-1.2-3.8L3 7l3.8-1.2L8 2Z" }]],
  clock: [["circle", { cx: "8", cy: "8", r: "5.5" }], ["path", { d: "M8 4.8v3.4l2.2 1.4" }]],
  minus: [["path", { d: "M3.5 8h9" }]],
  radar: [["circle", { cx: "8", cy: "8", r: "5.8" }], ["circle", { cx: "8", cy: "8", r: "2.8" }], ["path", { d: "M8 8l4.1-4.1" }]],
  flame: [["path", { d: "M8.3 2.2c.4 2.1 2.9 3.2 2.9 6A3.6 3.6 0 1 1 4 8.5c0-1.5.7-2.8 1.8-3.7.2 1.2.9 2 1.7 2.2-.3-1.6.1-3.4.8-4.8Z" }]],
  gift: [["rect", { x: "2.5", y: "6.5", width: "11", height: "7", rx: "1.2" }], ["path", { d: "M2 6.5h12M8 6.5v7M8 6.5C6.5 6.5 5 5.4 5 4.2A1.4 1.4 0 0 1 8 4.2 1.4 1.4 0 0 1 11 4.2c0 1.2-1.5 2.3-3 2.3Z" }]],
  news: [["rect", { x: "2.5", y: "3", width: "11", height: "10", rx: "1.3" }], ["path", { d: "M5 6h6M5 8.5h6M5 11h3.5" }]],
  shield: [["path", { d: "M8 2.2l4.8 1.8v4c0 3-2 4.9-4.8 5.8C5.2 12.9 3.2 11 3.2 8V4L8 2.2Z" }]],
  download: [["path", { d: "M8 2.5v7.5M5.2 7.5L8 10.3l2.8-2.8M3 13h10" }]],
  trash: [["path", { d: "M3 4.5h10M6.2 4.5V3h3.6v1.5M5 4.5l.6 8.2h4.8l.6-8.2" }]],
  check: [["path", { d: "M3.5 8.2l3 3 6-6.2" }]],
  copy: [["rect", { x: "5.5", y: "5.5", width: "7.5", height: "7.5", rx: "1.2" }], ["path", { d: "M10.5 5.5V3.8A1.2 1.2 0 0 0 9.3 2.6H3.8a1.2 1.2 0 0 0-1.2 1.2v5.5a1.2 1.2 0 0 0 1.2 1.2h1.7" }]],
};

export function uiIcon(name, size = 15) {
  const svg = s("svg", {
    width: size, height: size, viewBox: "0 0 16 16", fill: "none",
    stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  for (const [tag, attrs] of UI_PATHS[name] ?? []) svg.append(s(tag, attrs));
  return svg;
}
