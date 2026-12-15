#!/usr/bin/env node
// 官网与开源规范的一致性校验（零依赖，Node >= 22 ESM）。
// 覆盖 docs/OPEN_SOURCE_GUIDELINES.md §9 的自动化门禁：
//   1. docs/releases.js 与 package.json、CHANGELOG.md、ROADMAP.md 版本一致
//   2. 路线图 / 更新日志数据结构完整（中英双语、阶段齐全）
//   3. docs/site.js 的 UI.en / UI.zh 键集合完全相等，index.html 的 data-i18n 键两侧都存在
//   4. index.html DOM id 唯一，site.js 通过 getElementById 引用的 id 全部存在
//   5. 官网不硬编码版本号（只允许出现在 [data-version] 占位元素里）
//   6. #roadmap / #changelog 进入导航与脚本顺序正确，README 家族链接到 ROADMAP.md / CHANGELOG.md
//
// 用法: node scripts/site-check.mjs [--json]
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const jsonMode = process.argv.includes("--json");
const results = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function check(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail: detail || "" });
  } catch (error) {
    results.push({ name, ok: false, detail: String(error?.message || error) });
  }
}

function read(rel) {
  const file = join(root, rel);
  assert(existsSync(file), `缺少文件 ${rel}`);
  return readFileSync(file, "utf8");
}

// ── 读取 docs/releases.js（浏览器全局脚本，用 vm 提供 window） ──
function loadReleases() {
  const code = read("docs/releases.js");
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox, { filename: "docs/releases.js" });
  assert(sandbox.window.MAGPIE_RELEASES && typeof sandbox.window.MAGPIE_RELEASES === "object", "docs/releases.js 未定义 window.MAGPIE_RELEASES");
  return sandbox.window.MAGPIE_RELEASES;
}

function loadGuides() {
  const code = read("docs/guides.js");
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox, { filename: "docs/guides.js" });
  assert(sandbox.window.MAGPIE_GUIDES && typeof sandbox.window.MAGPIE_GUIDES === "object", "docs/guides.js 未定义 window.MAGPIE_GUIDES");
  return sandbox.window.MAGPIE_GUIDES;
}

// ── 轻量 JS 对象字面量扫描：字符串 / 模板 / 注释安全 ──
function findMatchingBrace(src, openIdx) {
  assert(src[openIdx] === "{", "内部错误：起始位置不是 {");
  let depth = 0;
  let i = openIdx;
  const templateStack = [];
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === "/" && next === "/") {
      const nl = src.indexOf("\n", i);
      i = nl === -1 ? src.length : nl + 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      assert(end !== -1, "未闭合的块注释");
      i = end + 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      i = skipQuoted(src, i, ch);
      continue;
    }
    if (ch === "`") {
      i = skipTemplate(src, i);
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  throw new Error("未找到匹配的 }");
}

function skipQuoted(src, start, quote) {
  let i = start + 1;
  while (i < src.length) {
    if (src[i] === "\\") { i += 2; continue; }
    if (src[i] === quote) return i + 1;
    i += 1;
  }
  throw new Error("未闭合的字符串字面量");
}

function skipTemplate(src, start) {
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") { i += 2; continue; }
    if (ch === "`") return i + 1;
    if (ch === "$" && src[i + 1] === "{") {
      const end = findMatchingBrace(src, i + 1);
      i = end + 1;
      continue;
    }
    i += 1;
  }
  throw new Error("未闭合的模板字符串");
}

function loadUiDicts() {
  const src = read("docs/site.js");
  const uiIdx = src.indexOf("const UI =");
  assert(uiIdx !== -1, "docs/site.js 未找到 const UI =");
  const openIdx = src.indexOf("{", uiIdx);
  const closeIdx = findMatchingBrace(src, openIdx);
  const literal = src.slice(openIdx, closeIdx + 1);
  const ui = new Function(`return (${literal})`)();
  assert(ui && ui.en && ui.zh, "docs/site.js 的 UI 缺少 en / zh 词典");
  return { ui };
}

const pkg = JSON.parse(read("package.json"));
const releases = loadReleases();
const guides = loadGuides();

// 1. 版本一致性
check("docs/releases.js 版本与 package.json 一致", () => {
  assert(/^\d+\.\d+\.\d+$/.test(String(releases.version || "")), `非法版本号 ${releases.version}`);
  assert(releases.version === pkg.version, `releases.js=${releases.version} ≠ package.json=${pkg.version}`);
  return `v${releases.version}`;
});

check("releases.js 元信息完整", () => {
  assert(/^\d{4}-\d{2}-\d{2}$/.test(String(releases.updated || "")), "updated 需为 YYYY-MM-DD");
  return `updated ${releases.updated}`;
});

check("CHANGELOG.md 与 ROADMAP.md 已同步当前版本", () => {
  const changelog = read("CHANGELOG.md");
  const roadmap = read("ROADMAP.md");
  assert(changelog.includes(`## [${pkg.version}]`), `CHANGELOG.md 缺少 ## [${pkg.version}] 条目`);
  assert(roadmap.includes(`v${pkg.version}`), `ROADMAP.md 未标注当前版本 v${pkg.version}`);
  return "CHANGELOG / ROADMAP 同步";
});

// 2. 数据结构
check("路线图结构（Now / Next / Later，中英双语）", () => {
  const phases = Array.isArray(releases.roadmap) ? releases.roadmap : [];
  assert(phases.length >= 3, `roadmap 至少 3 个阶段，当前 ${phases.length}`);
  const statuses = new Set(phases.map((p) => p.status));
  for (const s of ["now", "next", "later"]) assert(statuses.has(s), `roadmap 缺少 ${s} 阶段`);
  for (const phase of phases) {
    for (const key of ["titleZh", "titleEn", "scopeZh", "scopeEn"]) {
      assert(typeof phase[key] === "string" && phase[key].trim(), `roadmap.${phase.status}.${key} 为空`);
    }
    assert(Array.isArray(phase.items) && phase.items.length > 0, `roadmap.${phase.status}.items 为空`);
    for (const item of phase.items) {
      assert(typeof item.zh === "string" && item.zh.trim(), `roadmap.${phase.status} 条目缺少 zh`);
      assert(typeof item.en === "string" && item.en.trim(), `roadmap.${phase.status} 条目缺少 en`);
    }
  }
  return `${phases.length} 个阶段 / ${phases.reduce((n, p) => n + p.items.length, 0)} 条规划`;
});

check("更新日志结构（最新条目 = 当前版本，中英双语）", () => {
  const entries = Array.isArray(releases.changelog) ? releases.changelog : [];
  assert(entries.length > 0, "changelog 为空");
  assert(entries[0].version === pkg.version, `changelog 首条 ${entries[0].version} ≠ ${pkg.version}`);
  assert(entries.some((e) => e.current === true), "changelog 缺少 current: true 标记");
  for (const entry of entries) {
    assert(/^\d+\.\d+\.\d+$/.test(String(entry.version || "")), `changelog 版本号非法: ${entry.version}`);
    assert(/^\d{4}-\d{2}-\d{2}$/.test(String(entry.date || "")), `changelog ${entry.version} 日期非法: ${entry.date}`);
    assert(Array.isArray(entry.itemsZh) && entry.itemsZh.length > 0, `changelog ${entry.version} 缺少 itemsZh`);
    assert(Array.isArray(entry.itemsEn) && entry.itemsEn.length > 0, `changelog ${entry.version} 缺少 itemsEn`);
    assert(entry.itemsZh.length === entry.itemsEn.length, `changelog ${entry.version} 中英条目数不一致`);
  }
  for (let i = 1; i < entries.length; i++) {
    assert(entries[i - 1].version > entries[i].version || entries[i - 1].version !== entries[i].version, "changelog 版本重复");
  }
  return `${entries.length} 个版本`;
});

// 2b. 教程与 FAQ 数据（docs/guides.js）
check("docs/guides.js 元信息与仓库文档双语齐全", () => {
  assert(/^\d+\.\d+$/.test(String(guides.version || "")), `guides.js 版本号非法: ${guides.version}`);
  assert(/^\d{4}-\d{2}-\d{2}$/.test(String(guides.updated || "")), "guides.js 的 updated 需为 YYYY-MM-DD");
  for (const rel of ["TUTORIAL.md", "FAQ.md"]) {
    const text = read(rel);
    assert(/^## 中文\s*$/m.test(text), `${rel} 缺少 ## 中文 段落`);
    assert(/^## English\s*$/m.test(text), `${rel} 缺少 ## English 段落`);
    assert(text.includes("#tutorial") && text.includes("#faq"), `${rel} 未同时链接官网 #tutorial / #faq`);
  }
  return `guides v${guides.version} · TUTORIAL.md / FAQ.md`;
});

check("教程步骤中英结构与条目数一致", () => {
  const zh = guides.tutorial?.zh || {};
  const en = guides.tutorial?.en || {};
  assert(typeof zh.intro === "string" && zh.intro.trim(), "tutorial.zh.intro 为空");
  assert(typeof en.intro === "string" && en.intro.trim(), "tutorial.en.intro 为空");
  assert(typeof zh.outro === "string" && zh.outro.trim(), "tutorial.zh.outro 为空");
  assert(typeof en.outro === "string" && en.outro.trim(), "tutorial.en.outro 为空");
  const zhSteps = Array.isArray(zh.steps) ? zh.steps : [];
  const enSteps = Array.isArray(en.steps) ? en.steps : [];
  assert(zhSteps.length >= 5, `教程步骤过少: ${zhSteps.length}`);
  assert(zhSteps.length === enSteps.length, `教程步骤中英数量不一致: ${zhSteps.length} ≠ ${enSteps.length}`);
  zhSteps.forEach((step, i) => {
    for (const key of ["n", "title", "body"]) {
      assert(typeof step[key] === "string" && step[key].trim(), `tutorial.zh.steps[${i}].${key} 为空`);
      assert(typeof enSteps[i]?.[key] === "string" && enSteps[i][key].trim(), `tutorial.en.steps[${i}].${key} 为空`);
    }
    if (step.code !== undefined) {
      assert(typeof step.code === "string", `tutorial.zh.steps[${i}].code 非字符串`);
      assert(typeof enSteps[i].code === "string", `tutorial.en.steps[${i}].code 非字符串`);
    }
  });
  return `${zhSteps.length} 步 × 2 语言`;
});

check("FAQ 中英条目结构与数量一致", () => {
  const zh = Array.isArray(guides.faq?.zh) ? guides.faq.zh : [];
  const en = Array.isArray(guides.faq?.en) ? guides.faq.en : [];
  assert(zh.length >= 8, `FAQ 条目过少: ${zh.length}`);
  assert(zh.length === en.length, `FAQ 中英数量不一致: ${zh.length} ≠ ${en.length}`);
  zh.forEach((item, i) => {
    for (const key of ["tag", "q", "a"]) {
      assert(typeof item[key] === "string" && item[key].trim(), `faq.zh[${i}].${key} 为空`);
      assert(typeof en[i]?.[key] === "string" && en[i][key].trim(), `faq.en[${i}].${key} 为空`);
    }
  });
  return `${zh.length} 条 × 2 语言`;
});

// 3. i18n
check("site.js 的 UI.en 与 UI.zh 键集合相等", () => {
  const { ui } = loadUiDicts();
  const en = Object.keys(ui.en).sort();
  const zh = Object.keys(ui.zh).sort();
  const missingInZh = en.filter((k) => !zh.includes(k));
  const missingInEn = zh.filter((k) => !en.includes(k));
  assert(missingInZh.length === 0, `UI.zh 缺少键: ${missingInZh.join(", ")}`);
  assert(missingInEn.length === 0, `UI.en 缺少键: ${missingInEn.join(", ")}`);
  const filled = (v) => (typeof v === "string" && v.trim().length > 0) || (Array.isArray(v) && v.length > 0);
  const emptyEn = en.filter((k) => !filled(ui.en[k]));
  const emptyZh = zh.filter((k) => !filled(ui.zh[k]));
  assert(emptyEn.length === 0, `UI.en 存在空文案: ${emptyEn.join(", ")}`);
  assert(emptyZh.length === 0, `UI.zh 存在空文案: ${emptyZh.join(", ")}`);
  return `${en.length} 个键`;
});

check("index.html 的 data-i18n 键在 en / zh 中都存在", () => {
  const { ui } = loadUiDicts();
  const html = read("docs/index.html");
  const used = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  const unique = [...new Set(used)];
  const missingZh = unique.filter((k) => !(k in ui.zh));
  const missingEn = unique.filter((k) => !(k in ui.en));
  assert(missingZh.length === 0, `data-i18n 引用了 UI.zh 不存在的键: ${missingZh.join(", ")}`);
  assert(missingEn.length === 0, `data-i18n 引用了 UI.en 不存在的键: ${missingEn.join(", ")}`);
  return `${unique.length} 个键`;
});

// 4. DOM id
check("index.html DOM id 唯一", () => {
  const html = read("docs/index.html");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const seen = new Set();
  const dup = [];
  for (const id of ids) {
    if (seen.has(id)) dup.push(id);
    seen.add(id);
  }
  assert(dup.length === 0, `重复的 id: ${[...new Set(dup)].join(", ")}`);
  return `${ids.length} 个 id`;
});

check("site.js 通过 getElementById 引用的 id 都存在于 index.html 或 site.js 模板", () => {
  const html = read("docs/index.html");
  const src = read("docs/site.js");
  const ids = new Set([
    ...[...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]),
    ...[...src.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]),
  ]);
  const refs = [...new Set([...src.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]))];
  const missing = refs.filter((id) => !ids.has(id));
  assert(missing.length === 0, `缺少 id: ${missing.join(", ")}`);
  return `${refs.length} 个引用`;
});

// 5. 版本占位符
check("index.html 不硬编码版本号（仅允许 [data-version] 占位）", () => {
  const html = read("docs/index.html");
  assert(html.includes("data-version"), "index.html 未使用 [data-version] 占位符");
  const escaped = pkg.version.replace(/\./g, "\\.");
  const re = new RegExp(escaped, "g");
  const bad = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const before = html.slice(Math.max(0, m.index - 160), m.index);
    if (!/data-version/.test(before)) {
      const line = html.slice(0, m.index).split("\n").length;
      bad.push(`第 ${line} 行`);
    }
  }
  assert(bad.length === 0, `发现硬编码版本号: ${bad.join("、")}`);
  const placeholders = [...html.matchAll(/data-version(?:="[^"]*")?/g)].length;
  return `${placeholders} 个占位符`;
});

// 6. 章节、导航、脚本顺序与样式
check("官网包含 roadmap / changelog / tutorial / faq 章节并进入导航", () => {
  const html = read("docs/index.html");
  for (const id of ["roadmap", "changelog", "tutorial", "faq", "roadmapList", "changelogList", "roadmapUpdated", "tutorialIntro", "tutorialList", "tutorialOutro", "faqList"]) {
    assert(html.includes(`id="${id}"`), `index.html 缺少 id="${id}"`);
  }
  for (const anchor of ["roadmap", "changelog", "tutorial", "faq"]) {
    assert(html.includes(`href="#${anchor}"`), `导航缺少 #${anchor} 链接`);
  }
  return "4 个章节 · 8 个锚点";
});

check("index.html 先加载 releases.js / guides.js 再加载 site.js", () => {
  const html = read("docs/index.html");
  const rel = html.indexOf("releases.js");
  const guide = html.indexOf("guides.js");
  const site = html.indexOf("site.js");
  assert(rel !== -1, "index.html 未加载 releases.js");
  assert(guide !== -1, "index.html 未加载 guides.js");
  assert(site !== -1, "index.html 未加载 site.js");
  assert(rel < guide && guide < site, "加载顺序必须是 releases.js → guides.js → site.js");
  return "releases.js → guides.js → site.js";
});

check("site.css 包含路线图、更新日志、教程与 FAQ 样式", () => {
  const css = read("docs/site.css");
  for (const cls of [".roadmap", ".phase", ".phase-tag", ".phase-items", ".changelog", ".cl-entry", ".cl-version", ".guide-step", ".guide-code", ".faq-list", ".faq-item", ".faq-q", ".faq-a"]) {
    assert(css.includes(cls), `docs/site.css 缺少 ${cls}`);
  }
  return "roadmap / changelog / guide / faq 样式齐全";
});

check("README 家族链接到更新/路线图、教程 FAQ 与官网锚点", () => {
  for (const rel of ["README.md", "README.en.md", ".github/README.md", ".github/README.zh-CN.md"]) {
    const text = read(rel);
    for (const token of ["ROADMAP.md", "CHANGELOG.md", "TUTORIAL.md", "FAQ.md", "#roadmap", "#changelog", "#tutorial", "#faq"]) {
      assert(text.includes(token), `${rel} 缺少 ${token} 链接`);
    }
  }
  return "4 份 README";
});

check("开源规范包含 §9 / §10 / §11 与 CLI 入口约定", () => {
  const doc = read("docs/OPEN_SOURCE_GUIDELINES.md");
  assert(/^## 9\. /m.test(doc), "缺少 §9 章节");
  assert(/^## 10\. /m.test(doc), "缺少 §10 章节");
  assert(/^## 11\. /m.test(doc), "缺少 §11 章节");
  assert(doc.includes("docs/releases.js"), "§9 未约定 docs/releases.js 单一数据源");
  assert(doc.includes("docs/guides.js"), "§11 未约定 docs/guides.js 单一数据源");
  assert(doc.includes("magpie-pack"), "§10 未约定统一 CLI");
  return "v2.2";
});

// 输出
const failed = results.filter((r) => !r.ok);
if (jsonMode) {
  process.stdout.write(`${JSON.stringify({ ok: failed.length === 0, total: results.length, passed: results.length - failed.length, failed: failed.length, results }, null, 2)}\n`);
} else {
  for (const r of results) {
    console.log(`  ${r.ok ? "✓" : "✗"} ${r.name}${r.detail ? `  · ${r.detail}` : ""}`);
  }
  console.log(failed.length === 0 ? `\n官网与开源规范校验通过（${results.length} 项）` : `\n${failed.length}/${results.length} 项校验失败`);
}
process.exit(failed.length === 0 ? 0 : 1);
