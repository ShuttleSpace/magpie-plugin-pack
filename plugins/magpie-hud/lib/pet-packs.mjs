// 零脚本声明式宠物皮肤包加载与白名单 SVG 安全净化引擎（借鉴 Coopanion/packs.ts）：
//   1. 扫描 ~/.magpie-agents/pet-packs/<packId>/pack.json（支持环境变量 MAGPIE_HUD_PET_PACKS 覆写）；
//   2. 严格白名单 SVG 标签与属性净化，硬性拒绝 <script>、<foreignObject>、<style>、<iframe>、
//      <use>、<image>、on* 事件属性、javascript:/vbscript:/data: URI 与外链 href/url(...)，确保零 XSS 风险。
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { agentsRoot, atomicWriteJson } from "./delivery/claude.mjs";

const MAX_PACKS = 32;
const MAX_SVG_BYTES = 64 * 1024;
const PACK_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/i;

// 严格白名单 SVG 标签（小写键 -> 规范 SVG 标签名）
export const ALLOWED_SVG_TAGS = Object.freeze({
  svg: "svg",
  defs: "defs",
  lineargradient: "linearGradient",
  radialgradient: "radialGradient",
  stop: "stop",
  g: "g",
  path: "path",
  circle: "circle",
  ellipse: "ellipse",
  rect: "rect",
  polygon: "polygon",
  line: "line",
});

// 硬性拒绝的高危标签（命中即整包拒载，绝不静默放行潜在恶意载体）
const HARD_BANNED_TAG_RE = /<\s*\/?\s*(script|foreignobject|style|iframe|object|embed|applet|meta|link|base|form|input|button|textarea|audio|video|image|use|a|animate|animatemotion|animatetransform|set|handler|listener)\b/i;

// 硬性拒绝的高危载荷模式
const HARD_BANNED_PATTERNS = [
  { id: "doctype-or-entity", re: /<!\s*(doctype|entity)\b/i },
  { id: "cdata", re: /<!\[cdata\[/i },
  { id: "xml-pi", re: /<\?/ },
  { id: "event-handler", re: /\s+on[a-z0-9_-]+\s*=/i },
  { id: "javascript-uri", re: /\b(?:javascript|vbscript|livescript)\s*:/i },
  { id: "data-uri", re: /\bdata\s*:/i },
  { id: "external-href", re: /\b(?:xlink:)?href\s*=/i },
  { id: "external-url", re: /url\s*\(\s*['"]?\s*(?:https?:|\/\/|data:|javascript:|file:)/i },
  { id: "css-expression", re: /\bexpression\s*\(/i },
  { id: "import-rule", re: /@import\b/i },
];

// 允许的几何与纯展示属性白名单（严格排除 style / href / xlink:href / on*）
export const ALLOWED_SVG_ATTRS = new Set([
  "viewbox",
  "width",
  "height",
  "xmlns",
  "class",
  "id",
  "d",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-opacity",
  "opacity",
  "transform",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientunits",
  "gradienttransform",
  "shape-rendering",
  "clip-rule",
  "aria-hidden",
]);

const CANONICAL_ATTR_NAMES = Object.freeze({
  viewbox: "viewBox",
  gradientunits: "gradientUnits",
  gradienttransform: "gradientTransform",
});

const SAFE_ID_RE = /^[a-zA-Z_][a-zA-Z0-9_-]{0,47}$/;
const SAFE_CLASS_RE = /^[a-zA-Z0-9_\s-]{1,96}$/;
const SAFE_NUM_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:%|px)?$/;
const SAFE_VIEWBOX_RE = /^\s*-?\d+(?:\.\d+)?(?:\s+|,\s*)-?\d+(?:\.\d+)?(?:\s+|,\s*)\d+(?:\.\d+)?(?:\s+|,\s*)\d+(?:\.\d+)?\s*$/;
const SAFE_PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/;
const SAFE_POINTS_RE = /^[0-9.,+\-\s]+$/;
const SAFE_TRANSFORM_RE = /^(?:\s*(?:translate|scale|rotate|skewX|skewY|matrix)\s*\(\s*[0-9.,+\-\s]+\s*\)\s*)+$/;
const SAFE_COLOR_RE = /^(?:none|currentcolor|transparent|#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\(\s*[0-9.,%\s/]+\)|hsla?\(\s*[0-9.,%\s/]+\)|url\(\s*#[a-zA-Z_][a-zA-Z0-9_-]{0,47}\s*\))$/i;

function escapeAttr(val) {
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function validateAttrValue(lowerName, rawVal) {
  const val = String(rawVal ?? "").trim();
  if (!val || val.length > 4096) return null;
  if (/(?:javascript|vbscript|data)\s*:/i.test(val)) return null;
  if (/url\s*\(\s*['"]?\s*(?!#)/i.test(val)) return null;

  switch (lowerName) {
    case "xmlns":
      return val === "http://www.w3.org/2000/svg" ? val : null;
    case "viewbox":
      return SAFE_VIEWBOX_RE.test(val) ? val.replace(/,/g, " ").replace(/\s+/g, " ") : null;
    case "id":
      return SAFE_ID_RE.test(val) ? val : null;
    case "class":
      return SAFE_CLASS_RE.test(val) ? val : null;
    case "d":
      return SAFE_PATH_RE.test(val) ? val : null;
    case "points":
      return SAFE_POINTS_RE.test(val) ? val : null;
    case "transform":
    case "gradienttransform":
      return SAFE_TRANSFORM_RE.test(val) ? val : null;
    case "fill":
    case "stroke":
    case "stop-color":
      return SAFE_COLOR_RE.test(val) ? val : null;
    case "width":
    case "height":
    case "cx":
    case "cy":
    case "r":
    case "rx":
    case "ry":
    case "x":
    case "y":
    case "x1":
    case "y1":
    case "x2":
    case "y2":
    case "opacity":
    case "fill-opacity":
    case "stroke-opacity":
    case "stop-opacity":
    case "stroke-width":
    case "stroke-dashoffset":
    case "offset":
      return SAFE_NUM_RE.test(val) ? val : null;
    case "stroke-dasharray":
      return /^(?:none|[0-9.,\s]+)$/.test(val) ? val : null;
    case "stroke-linecap":
      return ["butt", "round", "square"].includes(val) ? val : null;
    case "stroke-linejoin":
      return ["miter", "round", "bevel"].includes(val) ? val : null;
    case "fill-rule":
    case "clip-rule":
      return ["nonzero", "evenodd"].includes(val) ? val : null;
    case "gradientunits":
      return ["userSpaceOnUse", "objectBoundingBox"].includes(val) ? val : null;
    case "shape-rendering":
      return ["auto", "optimizeSpeed", "crispEdges", "geometricPrecision"].includes(val) ? val : null;
    case "aria-hidden":
      return ["true", "false"].includes(val) ? val : null;
    default:
      return null;
  }
}

/**
 * 严格白名单净化 SVG 皮肤包内容。
 * 命中任何硬拒绝矢量（<script> / <foreignObject> / on* / javascript: / 外链 href 等）立刻返回 ok=false。
 */
export function sanitizePackSvg(rawSvg) {
  if (typeof rawSvg !== "string" || !rawSvg.trim()) {
    return { ok: false, svg: "", viewBox: "0 0 128 128", blocked: ["empty-svg"], stripped: [] };
  }
  const src = rawSvg.trim();
  if (Buffer.byteLength(src, "utf8") > MAX_SVG_BYTES) {
    return { ok: false, svg: "", viewBox: "0 0 128 128", blocked: ["svg-too-large"], stripped: [] };
  }

  const blocked = [];
  const bannedTag = HARD_BANNED_TAG_RE.exec(src);
  if (bannedTag) {
    blocked.push(`banned-tag:${bannedTag[1].toLowerCase()}`);
  }
  for (const rule of HARD_BANNED_PATTERNS) {
    if (rule.re.test(src)) blocked.push(rule.id);
  }
  if (blocked.length > 0) {
    return { ok: false, svg: "", viewBox: "0 0 128 128", blocked: [...new Set(blocked)], stripped: [] };
  }

  // 移除 HTML 注释，避免注释藏匿标签歧义
  const noComments = src.replace(/<!--[\s\S]*?-->/g, "").trim();

  // 逐标签词法扫描并严格重构白名单树（只允许标签，不允许任意文本节点脚本）
  const tagRe = /<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)([^<>]*?)(\/?)\s*>/g;
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

  const outTokens = [];
  const stack = [];
  const stripped = [];
  let rootSvgSeen = false;
  let viewBox = "0 0 128 128";
  let lastIndex = 0;
  let match;

  while ((match = tagRe.exec(noComments)) !== null) {
    // 禁止标签外非空白裸文本（纯几何矢量皮肤不需要文本节点）
    const between = noComments.slice(lastIndex, match.index);
    if (between.trim()) {
      stripped.push("text-node");
    }
    lastIndex = tagRe.lastIndex;

    const isClose = match[1] === "/";
    const rawTag = match[2];
    const lowerTag = rawTag.toLowerCase();
    const attrStr = match[3] || "";
    const selfClose = match[4] === "/";

    const canonicalTag = ALLOWED_SVG_TAGS[lowerTag];
    if (!canonicalTag) {
      return { ok: false, svg: "", viewBox, blocked: [`disallowed-tag:${lowerTag}`], stripped };
    }

    if (isClose) {
      if (stack.length === 0 || stack[stack.length - 1] !== canonicalTag) {
        return { ok: false, svg: "", viewBox, blocked: ["malformed-xml-nesting"], stripped };
      }
      stack.pop();
      outTokens.push(`</${canonicalTag}>`);
      continue;
    }

    if (!rootSvgSeen) {
      if (canonicalTag !== "svg") {
        return { ok: false, svg: "", viewBox, blocked: ["root-must-be-svg"], stripped };
      }
      rootSvgSeen = true;
    } else if (canonicalTag === "svg") {
      return { ok: false, svg: "", viewBox, blocked: ["nested-svg-disallowed"], stripped };
    }

    // 解析并校验所有属性
    const cleanAttrs = [];
    const seenAttr = new Set();
    let hasViewBox = false;
    attrRe.lastIndex = 0;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      const aLower = am[1].toLowerCase();
      const aVal = am[2] !== undefined ? am[2] : (am[3] ?? "");
      if (aLower.startsWith("on") || aLower === "href" || aLower === "xlink:href" || aLower === "style") {
        return { ok: false, svg: "", viewBox, blocked: [`banned-attr:${aLower}`], stripped };
      }
      if (!ALLOWED_SVG_ATTRS.has(aLower)) {
        stripped.push(`attr:${aLower}`);
        continue;
      }
      if (seenAttr.has(aLower)) continue;
      seenAttr.add(aLower);
      const safeVal = validateAttrValue(aLower, aVal);
      if (safeVal === null) {
        return { ok: false, svg: "", viewBox, blocked: [`invalid-attr-value:${aLower}`], stripped };
      }
      const canonAttr = CANONICAL_ATTR_NAMES[aLower] || aLower;
      if (aLower === "viewbox") {
        viewBox = safeVal;
        hasViewBox = true;
      }
      cleanAttrs.push(`${canonAttr}="${escapeAttr(safeVal)}"`);
    }

    if (canonicalTag === "svg" && !hasViewBox) {
      cleanAttrs.push(`viewBox="${viewBox}"`);
    }

    const attrOut = cleanAttrs.length ? " " + cleanAttrs.join(" ") : "";
    if (selfClose) {
      outTokens.push(`<${canonicalTag}${attrOut}/>`);
    } else {
      stack.push(canonicalTag);
      outTokens.push(`<${canonicalTag}${attrOut}>`);
    }
  }

  if (!rootSvgSeen || stack.length !== 0 || outTokens.length < 2) {
    return { ok: false, svg: "", viewBox, blocked: ["incomplete-svg-tree"], stripped };
  }

  return {
    ok: true,
    svg: outTokens.join(""),
    viewBox,
    blocked: [],
    stripped,
  };
}

export function petPacksDir(env = process.env) {
  if (env.MAGPIE_HUD_PET_PACKS) return env.MAGPIE_HUD_PET_PACKS;
  return join(agentsRoot(env), "pet-packs");
}

let packsCache = null; // { dir, sig, result }

export function resetPetPacksCache() {
  packsCache = null;
}

export function listPetPacks(env = process.env) {
  const dir = petPacksDir(env);
  if (!existsSync(dir)) {
    return { dir, packs: [], rejected: [] };
  }
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).slice(0, MAX_PACKS * 2);
  } catch {
    return { dir, packs: [], rejected: [] };
  }

  const sigParts = [];
  for (const ent of entries) {
    const pFile = join(dir, ent.name, "pack.json");
    try {
      const st = statSync(pFile);
      sigParts.push(`${ent.name}:${st.size}:${st.mtimeMs}`);
    } catch {
      sigParts.push(`${ent.name}:missing`);
    }
  }
  const sig = sigParts.join("|");
  if (packsCache && packsCache.dir === dir && packsCache.sig === sig) {
    return packsCache.result;
  }

  const packs = [];
  const rejected = [];
  const seenIds = new Set();

  for (const ent of entries) {
    if (packs.length >= MAX_PACKS) break;
    const pFile = join(dir, ent.name, "pack.json");
    if (!existsSync(pFile)) continue;
    try {
      const raw = JSON.parse(readFileSync(pFile, "utf8"));
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        rejected.push({ folder: ent.name, reasons: ["invalid-json-object"] });
        continue;
      }
      const rawId = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : ent.name;
      if (!PACK_ID_RE.test(rawId)) {
        rejected.push({ folder: ent.name, id: rawId, reasons: ["invalid-pack-id"] });
        continue;
      }
      const id = rawId.toLowerCase();
      if (seenIds.has(id)) {
        rejected.push({ folder: ent.name, id, reasons: ["duplicate-pack-id"] });
        continue;
      }
      const sanitized = sanitizePackSvg(raw.svg);
      if (!sanitized.ok) {
        rejected.push({ folder: ent.name, id, reasons: sanitized.blocked });
        continue;
      }
      seenIds.add(id);
      packs.push({
        id,
        skinId: `pack:${id}`,
        name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 32) : id,
        desc: typeof raw.desc === "string" ? raw.desc.trim().slice(0, 120) : "自定义声明式皮肤包",
        author: typeof raw.author === "string" ? raw.author.trim().slice(0, 48) : "",
        version: typeof raw.version === "string" ? raw.version.trim().slice(0, 24) : "1.0.0",
        viewBox: sanitized.viewBox,
        svg: sanitized.svg,
        custom: true,
      });
    } catch (err) {
      rejected.push({ folder: ent.name, reasons: [`parse-error:${String(err?.message ?? err).slice(0, 80)}`] });
    }
  }

  const result = { dir, packs, rejected };
  packsCache = { dir, sig, result };
  return result;
}

export function getPetPack(packId, env = process.env) {
  const norm = String(packId || "").trim().toLowerCase().replace(/^pack:/, "");
  if (!norm) return null;
  const { packs } = listPetPacks(env);
  return packs.find((p) => p.id === norm) || null;
}

export function installPetPack(pack, env = process.env) {
  if (!pack || typeof pack !== "object") return { ok: false, error: "皮肤包对象无效。" };
  const rawId = String(pack.id || "").trim().toLowerCase();
  if (!PACK_ID_RE.test(rawId)) return { ok: false, error: "皮肤包 id 仅支持字母、数字、连字符和下划线（1–32 字符）。" };
  const check = sanitizePackSvg(pack.svg);
  if (!check.ok) {
    return { ok: false, error: `SVG 安全校验未通过：${check.blocked.join(", ")}`, blocked: check.blocked };
  }
  const folder = join(petPacksDir(env), rawId);
  mkdirSync(folder, { recursive: true });
  const payload = {
    id: rawId,
    name: typeof pack.name === "string" && pack.name.trim() ? pack.name.trim().slice(0, 32) : rawId,
    desc: typeof pack.desc === "string" ? pack.desc.trim().slice(0, 120) : "",
    author: typeof pack.author === "string" ? pack.author.trim().slice(0, 48) : "",
    version: typeof pack.version === "string" ? pack.version.trim().slice(0, 24) : "1.0.0",
    svg: check.svg,
  };
  atomicWriteJson(join(folder, "pack.json"), payload);
  resetPetPacksCache();
  return { ok: true, pack: getPetPack(rawId, env) };
}
