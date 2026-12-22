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
  openchamber: { id: "openchamber", name: "OpenChamber", short: "Chamber", color: "#d97706", glyph: "chamber" },
  mimocode: { id: "mimocode", name: "MiMo Code", short: "MiMo", color: "#ff6900", glyph: "mimo" },
  kilo: { id: "kilo", name: "Kilo Code", short: "Kilo", color: "#eab308", glyph: "kilo" },
  kimi: { id: "kimi", name: "Kimi Code", short: "Kimi", color: "#0ea5e9", glyph: "kimi" },
  qwen: { id: "qwen", name: "Qwen Code", short: "Qwen", color: "#a855f7", glyph: "qwen" },
  qwenpaw: { id: "qwenpaw", name: "QwenPaw", short: "QwenPaw", color: "#9333ea", glyph: "qwen" },
  glm: { id: "glm", name: "GLM Coding", short: "GLM", color: "#06b6d4", glyph: "zhipu" },
  zhipu: { id: "zhipu", name: "智谱清言", short: "智谱", color: "#06b6d4", glyph: "zhipu" },
  zcode: { id: "zcode", name: "ZCode", short: "ZCode", color: "#0891b2", glyph: "zhipu" },
  minimax: { id: "minimax", name: "MiniMax", short: "MiniMax", color: "#f43f5e", glyph: "minimax" },
  "minimax-code": { id: "minimax-code", name: "MiniMax Code", short: "MiniMax", color: "#f43f5e", glyph: "minimax" },
  ark: { id: "ark", name: "火山方舟", short: "方舟", color: "#fb923c", glyph: "ark" },
  trae: { id: "trae", name: "TRAE", short: "TRAE", color: "#14b8a6", glyph: "trae" },
  "trae-cn": { id: "trae-cn", name: "TRAE CN", short: "TRAE CN", color: "#0d9488", glyph: "trae" },
  qoder: { id: "qoder", name: "Qoder", short: "Qoder", color: "#6366f1", glyph: "qoder" },
  "qoder-cn": { id: "qoder-cn", name: "Qoder CN", short: "Qoder CN", color: "#4f46e5", glyph: "qoder" },
  workbuddy: { id: "workbuddy", name: "WorkBuddy", short: "WBuddy", color: "#3b82f6", glyph: "buddy" },
  "workbuddy-ai": { id: "workbuddy-ai", name: "WorkBuddy AI", short: "WBuddy AI", color: "#60a5fa", glyph: "buddy" },
  codebuddy: { id: "codebuddy", name: "CodeBuddy", short: "CBuddy", color: "#2563eb", glyph: "codebuddy" },
  windsurf: { id: "windsurf", name: "Windsurf", short: "Windsurf", color: "#06b6d4", glyph: "windsurf" },
  cline: { id: "cline", name: "Cline", short: "Cline", color: "#38bdf8", glyph: "cline" },
  roo: { id: "roo", name: "Roo Code", short: "Roo", color: "#818cf8", glyph: "roo" },
  openclaw: { id: "openclaw", name: "OpenClaw", short: "OpenClaw", color: "#ef4444", glyph: "claw" },
  grok: { id: "grok", name: "Grok Build", short: "Grok", color: "#cbd5e1", glyph: "grok" },
  "grok-app": { id: "grok-app", name: "Grok App", short: "Grok", color: "#cbd5e1", glyph: "grok" },
  pi: { id: "pi", name: "Pi", short: "Pi", color: "#ec4899", glyph: "pi" },
  omp: { id: "omp", name: "omp", short: "omp", color: "#f472b6", glyph: "pi" },
  omo: { id: "omo", name: "OmO", short: "OmO", color: "#c084fc", glyph: "omo" },
  goose: { id: "goose", name: "Goose", short: "Goose", color: "#22d3ee", glyph: "goose" },
  hermes: { id: "hermes", name: "Hermes Agent", short: "Hermes", color: "#fbbf24", glyph: "hermes" },
  droid: { id: "droid", name: "Factory Droid", short: "Droid", color: "#f97316", glyph: "droid" },
  devin: { id: "devin", name: "Devin", short: "Devin", color: "#2dd4bf", glyph: "devin" },
  astrbot: { id: "astrbot", name: "AstrBot", short: "AstrBot", color: "#a78bfa", glyph: "gemini" },
  jcode: { id: "jcode", name: "jcode", short: "jcode", color: "#34d399", glyph: "jcode" },
  t3code: { id: "t3code", name: "T3 Code", short: "T3 Code", color: "#e879f9", glyph: "t3" },
  cherrystudio: { id: "cherrystudio", name: "Cherry Studio", short: "Cherry", color: "#fb7185", glyph: "cherry" },
  vscode: { id: "vscode", name: "VS Code", short: "VS Code", color: "#007acc", glyph: "vscode" },
  "vscode-insiders": { id: "vscode-insiders", name: "VS Code Insiders", short: "VSCode·I", color: "#22c55e", glyph: "vscode" },
  vscodium: { id: "vscodium", name: "VSCodium", short: "VSCodium", color: "#60a5fa", glyph: "vscode" },
  zed: { id: "zed", name: "Zed", short: "Zed", color: "#3b82f6", glyph: "zed" },
  crush: { id: "crush", name: "Crush", short: "Crush", color: "#ec4899", glyph: "crush" },
  vibe: { id: "vibe", name: "Mistral Vibe", short: "Vibe", color: "#f97316", glyph: "vibe" },
  stepcode: { id: "stepcode", name: "StepCode", short: "Step", color: "#38bdf8", glyph: "step" },
  deveco: { id: "deveco", name: "DevEco Code", short: "DevEco", color: "#0a59f7", glyph: "deveco" },
  air: { id: "air", name: "JetBrains Air", short: "Air", color: "#f43f5e", glyph: "air" },
  "air-ide": { id: "air-ide", name: "Air (JB IDEs)", short: "Air IDE", color: "#f43f5e", glyph: "air" },
  obsidian: { id: "obsidian", name: "Obsidian", short: "Obsidian", color: "#a855f7", glyph: "hex" },
  human: { id: "human", name: "你", short: "你", color: "#64748b", glyph: "user" },
  magpie: { id: "magpie", name: "鹊楼", short: "鹊楼", color: "#2bc4d8", glyph: "magpie" },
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

// 品牌专属微图形（16x16 viewBox，单色 currentColor，各平台高辨识度独立图形）
const BRAND_PATHS = {
  claude: [
    ["path", { d: "M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round" }],
  ],
  codex: [
    ["path", { d: "M8 2.2L12.8 5v6L8 13.8 3.2 11V5L8 2.2Z", fill: "none", stroke: "currentColor", "stroke-width": "1.45", "stroke-linejoin": "round" }],
    ["path", { d: "M8 2.2V8m4.8-3L8 8m4.8 3L8 8m0 5.8V8M3.2 11L8 8M3.2 5L8 8", stroke: "currentColor", "stroke-width": "1.1", opacity: "0.75" }],
    ["circle", { cx: "8", cy: "8", r: "1.9", fill: "currentColor" }],
  ],
  deepseek: [
    ["path", { d: "M2.5 9.5c1.5-3.2 4.2-4.8 7.5-4.8 1.7 0 3 .7 3.8 1.8-.9.3-1.6.9-2 1.8-.8 1.9-2.8 3.2-5.4 3.2-1.8 0-3.1-.7-3.9-2z", fill: "currentColor" }],
    ["circle", { cx: "10.3", cy: "6.8", r: "0.8", fill: "#141518" }],
  ],
  antigravity: [
    ["path", { d: "M8 2L13.5 12.5H10.5L8 7.5L5.5 12.5H2.5L8 2Z", fill: "currentColor" }],
    ["circle", { cx: "8", cy: "12.2", r: "1.2", fill: "currentColor" }],
  ],
  gemini: [
    ["path", { d: "M8 1.8C8.5 5.4 10.6 7.5 14.2 8C10.6 8.5 8.5 10.6 8 14.2C7.5 10.6 5.4 8.5 1.8 8C5.4 7.5 7.5 5.4 8 1.8Z", fill: "currentColor" }],
  ],
  cursor: [
    ["path", { d: "M3 2.5L13.2 7.5L8.6 9.1L7 13.5L3 2.5Z", fill: "currentColor" }],
  ],
  copilot: [
    ["rect", { x: "2.2", y: "5", width: "11.6", height: "6.4", rx: "3.1", fill: "none", stroke: "currentColor", "stroke-width": "1.5" }],
    ["circle", { cx: "6", cy: "8.2", r: "1.15", fill: "currentColor" }],
    ["circle", { cx: "10", cy: "8.2", r: "1.15", fill: "currentColor" }],
  ],
  opencode: [
    ["rect", { x: "2", y: "3", width: "12", height: "10", rx: "2.2", fill: "none", stroke: "currentColor", "stroke-width": "1.35" }],
    ["path", { d: "M5 6.2L7.3 8 5 9.8M8.7 9.8h2.4", fill: "none", stroke: "currentColor", "stroke-width": "1.45", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  chamber: [
    ["rect", { x: "2.5", y: "2.5", width: "11", height: "11", rx: "2.4", fill: "none", stroke: "currentColor", "stroke-width": "1.45" }],
    ["circle", { cx: "8", cy: "8", r: "2.5", fill: "currentColor" }],
  ],
  mimo: [
    ["path", { d: "M2.8 12V4.5h2.2l3 4 3-4h2.2V12h-1.8V7.4L8 11.4 4.6 7.4V12H2.8Z", fill: "currentColor" }],
  ],
  kilo: [
    ["path", { d: "M4 2.8v10.4M4 8.2l6.8-5.4M6.6 6.4l5.2 6.8", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  kimi: [
    ["path", { d: "M10.8 2.8A5.6 5.6 0 1 0 13.2 11.4A4.5 4.5 0 1 1 10.8 2.8Z", fill: "currentColor" }],
  ],
  qwen: [
    ["circle", { cx: "7.6", cy: "7.6", r: "4.5", fill: "none", stroke: "currentColor", "stroke-width": "1.7" }],
    ["path", { d: "M9.6 9.6L13.3 13.3", stroke: "currentColor", "stroke-width": "1.85", "stroke-linecap": "round" }],
  ],
  zhipu: [
    ["path", { d: "M3.2 3.8h9.6L3.2 12.2h9.6", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  minimax: [
    ["path", { d: "M2.2 11.2L5.2 4.8L8 9.2L10.8 4.8L13.8 11.2", fill: "none", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  ark: [
    ["path", { d: "M8 2.2L13.6 12.4H2.4L8 2.2Z", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linejoin": "round" }],
    ["path", { d: "M8 6.2L10.6 11H5.4L8 6.2Z", fill: "currentColor" }],
  ],
  trae: [
    ["path", { d: "M2.5 3.6h11M8 3.6v9.4", fill: "none", stroke: "currentColor", "stroke-width": "2.1", "stroke-linecap": "round" }],
    ["circle", { cx: "12.4", cy: "11.8", r: "1.4", fill: "currentColor" }],
  ],
  qoder: [
    ["rect", { x: "3", y: "3", width: "10", height: "10", rx: "2.8", fill: "none", stroke: "currentColor", "stroke-width": "1.6" }],
    ["path", { d: "M9.2 9.2L13.2 13.2", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round" }],
  ],
  buddy: [
    ["path", { d: "M3.2 4.2h9.6a1.4 1.4 0 0 1 1.4 1.4v5.2a1.4 1.4 0 0 1-1.4 1.4H7.2L4.2 14v-1.8H3.2A1.4 1.4 0 0 1 1.8 10.8V5.6a1.4 1.4 0 0 1 1.4-1.4Z", fill: "none", stroke: "currentColor", "stroke-width": "1.5" }],
    ["circle", { cx: "6.2", cy: "8.2", r: "1", fill: "currentColor" }],
    ["circle", { cx: "9.8", cy: "8.2", r: "1", fill: "currentColor" }],
  ],
  codebuddy: [
    ["path", { d: "M5.5 4.8L2.5 8l3 3.2M10.5 4.8L13.5 8l-3 3.2M8.8 3.8L7.2 12.2", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  windsurf: [
    ["path", { d: "M2.5 10.2C4.5 6.4 6.5 6.4 8.2 9.2C9.8 11.8 11.8 11.2 13.5 6.4", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" }],
    ["path", { d: "M3.5 6.4C5.5 4.2 7.8 4.2 9.8 6.4", fill: "none", stroke: "currentColor", "stroke-width": "1.35", "stroke-linecap": "round", opacity: "0.7" }],
  ],
  cline: [
    ["path", { d: "M11.6 4.8A4.8 4.8 0 1 0 11.6 11.2", fill: "none", stroke: "currentColor", "stroke-width": "2.1", "stroke-linecap": "round" }],
    ["circle", { cx: "11.5", cy: "8", r: "1.4", fill: "currentColor" }],
  ],
  roo: [
    ["path", { d: "M4.5 13V3.2h4.2a2.8 2.8 0 0 1 0 5.6H4.5m4.2 0L12 13", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  claw: [
    ["path", { d: "M4 3.2L6.2 12.8M8 2.6L8 13.4M12 3.2L9.8 12.8", fill: "none", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round" }],
  ],
  grok: [
    ["circle", { cx: "8", cy: "8", r: "4.6", fill: "none", stroke: "currentColor", "stroke-width": "1.6" }],
    ["path", { d: "M3.2 12.8L12.8 3.2", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round" }],
  ],
  pi: [
    ["path", { d: "M3 4.5h10M6 4.5v8M10.5 4.5v6.8c0 1 .6 1.5 1.5 1.5", fill: "none", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round" }],
  ],
  omo: [
    ["circle", { cx: "4.8", cy: "8", r: "2.4", fill: "none", stroke: "currentColor", "stroke-width": "1.5" }],
    ["circle", { cx: "11.2", cy: "8", r: "2.4", fill: "none", stroke: "currentColor", "stroke-width": "1.5" }],
  ],
  goose: [
    ["path", { d: "M3 11.5C3.8 7 6.8 4 11.5 3.6c-.8 2.4-2.4 4.2-4.6 5.2 2 .4 3.6 1.4 4.8 3.2-2.8.8-5.8.6-8.7-.5Z", fill: "currentColor" }],
  ],
  hermes: [
    ["path", { d: "M2.5 6.5h7.5L13.5 4l-1.5 4.2L13.5 12l-3.5-2.5H2.5l2-1.5-2-1.5Z", fill: "currentColor" }],
  ],
  droid: [
    ["rect", { x: "3", y: "4.2", width: "10", height: "8.2", rx: "2.2", fill: "none", stroke: "currentColor", "stroke-width": "1.5" }],
    ["path", { d: "M5.5 4.2L4.2 2.2M10.5 4.2L11.8 2.2", stroke: "currentColor", "stroke-width": "1.4", "stroke-linecap": "round" }],
    ["circle", { cx: "6.2", cy: "8.2", r: "1", fill: "currentColor" }],
    ["circle", { cx: "9.8", cy: "8.2", r: "1", fill: "currentColor" }],
  ],
  devin: [
    ["path", { d: "M4.2 3.2h3.4a4.8 4.8 0 0 1 0 9.6H4.2V3.2Z", fill: "none", stroke: "currentColor", "stroke-width": "1.75", "stroke-linejoin": "round" }],
  ],
  jcode: [
    ["path", { d: "M10.2 3.2v6.6a3 3 0 0 1-6 0", fill: "none", stroke: "currentColor", "stroke-width": "1.85", "stroke-linecap": "round" }],
    ["circle", { cx: "10.2", cy: "3.2", r: "1.1", fill: "currentColor" }],
  ],
  t3: [
    ["path", { d: "M2.5 4.2h6M5.5 4.2v8.2M10 4.5h3.2l-1.8 3.2a2.2 2.2 0 1 1-1.6 3.7", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  cherry: [
    ["circle", { cx: "5.5", cy: "11", r: "2.4", fill: "currentColor" }],
    ["circle", { cx: "10.8", cy: "10.5", r: "2.4", fill: "currentColor" }],
    ["path", { d: "M5.8 8.6C6.5 5.4 8 3.6 10.2 2.6M10.5 8.1C10.2 5.6 10.2 4 10.2 2.6", fill: "none", stroke: "currentColor", "stroke-width": "1.4", "stroke-linecap": "round" }],
  ],
  vscode: [
    ["path", { d: "M11.6 2.2L13.8 3.4v9.2l-2.2 1.2L4.2 8l7.4-5.8ZM2.4 5.4L4.2 8l-1.8 2.6", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  zed: [
    ["path", { d: "M3 3.4h10L3 12.6h10", fill: "none", stroke: "currentColor", "stroke-width": "1.9", "stroke-linecap": "round", "stroke-linejoin": "round" }],
    ["path", { d: "M6.5 8h3", stroke: "currentColor", "stroke-width": "1.4", "stroke-linecap": "round" }],
  ],
  crush: [
    ["path", { d: "M8 2L13.2 6.8 8 14 2.8 6.8 8 2Z", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linejoin": "round" }],
    ["path", { d: "M2.8 6.8h10.4", stroke: "currentColor", "stroke-width": "1.2" }],
  ],
  vibe: [
    ["path", { d: "M3 4l5 8.5L13 4", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  step: [
    ["path", { d: "M3 12.5h3.5V9h3.5V5.5h3.5", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }],
  ],
  deveco: [
    ["circle", { cx: "8", cy: "8", r: "5.2", fill: "none", stroke: "currentColor", "stroke-width": "1.6" }],
    ["path", { d: "M5 10.6h6", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round" }],
  ],
  air: [
    ["path", { d: "M2.5 11.5L13.5 3.2 10.2 12.8 7.6 9.2 2.5 11.5Z", fill: "currentColor" }],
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

export function clientBadgeText(clientId, maxLen = 7) {
  const meta = clientMeta(clientId);
  const raw = String(meta.short || meta.name || clientId || "?").trim();
  return raw.length > maxLen ? raw.slice(0, maxLen) : raw;
}

export function brandSvg(clientId, size = 14) {
  const meta = clientMeta(clientId);
  const svg = s("svg", { width: size, height: size, viewBox: "0 0 16 16", "aria-hidden": "true" });
  const shapes = BRAND_PATHS[meta.glyph];
  if (shapes) {
    for (const [tag, attrs] of shapes) svg.append(s(tag, attrs));
  } else {
    const letters = (meta.short || "?").replace(/[^A-Za-z0-9\u4e00-\u9fa5]/g, "").slice(0, 2).toUpperCase() || "?";
    const t = s("text", {
      x: "8", y: "8.6", "text-anchor": "middle", "dominant-baseline": "middle",
      fill: "currentColor", "font-size": letters.length > 1 ? "7.5" : "9.5", "font-weight": "750", "font-family": "var(--font)",
    });
    t.textContent = letters;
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
  collab: [["circle", { cx: "5.5", cy: "5.5", r: "2" }], ["circle", { cx: "11", cy: "6.2", r: "1.7" }], ["path", { d: "M2.2 12.8c.5-2 1.8-3 3.3-3s2.8 1 3.3 3M9.5 12.8c.3-1.5 1.2-2.4 2.5-2.4 1 0 1.8.8 2.2 2.4" }]],
  folder: [["path", { d: "M2 4.2A1.2 1.2 0 0 1 3.2 3h3l1.4 1.6h5.2A1.2 1.2 0 0 1 14 5.8v6a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 11.8Z" }]],
  paperclip: [["path", { d: "M11.6 7.4L7.2 11.8a2.4 2.4 0 0 1-3.4-3.4l5.1-5.1a1.6 1.6 0 0 1 2.3 2.3L6.1 10.7a.8.8 0 0 1-1.1-1.1L9.6 5" }]],
  fork: [["circle", { cx: "4.5", cy: "3.8", r: "1.4" }], ["circle", { cx: "11.5", cy: "3.8", r: "1.4" }], ["circle", { cx: "8", cy: "12.4", r: "1.4" }], ["path", { d: "M4.5 5.2v1.6c0 1.5 1.2 2.4 3.5 2.4s3.5-.9 3.5-2.4V5.2M8 9.2v1.8" }]],
  plus: [["path", { d: "M8 3v10M3 8h10" }]],
  server: [["rect", { x: "2.5", y: "2.5", width: "11", height: "4.5", rx: "1" }], ["rect", { x: "2.5", y: "9", width: "11", height: "4.5", rx: "1" }], ["path", { d: "M5 4.8h.1M5 11.3h.1" }]],
  stop: [["rect", { x: "3.8", y: "3.8", width: "8.4", height: "8.4", rx: "1.4" }]],
  magpie: [["path", { d: "M2.5 10.5L7.4 4.2L13.5 3.3L10.3 8.8L13.2 12.2L8.1 10.8L2.5 10.5Z", fill: "currentColor", stroke: "none" }]],
  search: [["circle", { cx: "7.2", cy: "7.2", r: "4.5" }], ["path", { d: "M10.6 10.6L13.6 13.6" }]],
  mic: [["rect", { x: "5.8", y: "2.2", width: "4.4", height: "7.2", rx: "2.2" }], ["path", { d: "M3.5 7.8a4.5 4.5 0 0 0 9 0M8 12.3v1.8M5.8 14.1h4.4" }]],
  micOff: [["path", { d: "M2.2 2.2l11.6 11.6M6 4.2a2.2 2.2 0 0 1 4.2.9v2.4M3.5 7.8a4.5 4.5 0 0 0 7.4 3.4M8 12.3v1.8" }]],
  volume: [["path", { d: "M2.6 6.2h2.6l3.2-2.8v9.2L5.2 9.8H2.6Z" }], ["path", { d: "M10.8 5.6a3.4 3.4 0 0 1 0 4.8M12.6 4a5.6 5.6 0 0 1 0 8" }]],
  chat: [["path", { d: "M2.5 3.8A1.4 1.4 0 0 1 3.9 2.4h8.2a1.4 1.4 0 0 1 1.4 1.4v6.4a1.4 1.4 0 0 1-1.4 1.4H6.4L3 13.8v-2.2h-.5a1.4 1.4 0 0 1 0-7.8Z" }]],
  feather: [["path", { d: "M13.2 2.8C9.8 3 6.3 5.5 4.2 9.2L3 13l3.8-1.2c3.7-2.1 6.2-5.6 6.4-9Z" }], ["path", { d: "M3 13l6.5-6.5" }]],
  berry: [["circle", { cx: "6.2", cy: "9.8", r: "3" }], ["circle", { cx: "10.2", cy: "10.2", r: "2.8" }], ["path", { d: "M8 6.8C8.3 4.6 9.8 3.2 11.8 2.8" }]],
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
