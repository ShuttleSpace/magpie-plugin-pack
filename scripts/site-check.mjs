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
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { checkDualDeploy, checkSiteLinks } from "./dual-deploy-gate.mjs";
import { checkSponsorSurface } from "./sponsor-gate.mjs";
import { checkNavCollapse } from "./nav-gate.mjs";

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

function loadDocsData() {
  const code = read("docs/docs-data.js");
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox, { filename: "docs/docs-data.js" });
  assert(sandbox.window.MAGPIE_DOCS && typeof sandbox.window.MAGPIE_DOCS === "object", "docs/docs-data.js 未定义 window.MAGPIE_DOCS");
  return sandbox.window.MAGPIE_DOCS;
}

function loadMarkdown() {
  const code = read("docs/markdown.js");
  const sandbox = { window: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: "docs/markdown.js" });
  assert(sandbox.window.MagpieMarkdown && typeof sandbox.window.MagpieMarkdown.render === "function", "docs/markdown.js 未导出 MagpieMarkdown.render");
  return sandbox.window.MagpieMarkdown;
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

check("路线图已完成项已回写，Now 只保留进行中项", () => {
  const md = read("ROADMAP.md");
  const nowZh = (md.match(/## 正在进行 \/ Now([\s\S]*?)## 下一步 \/ Next/) || [])[1] || "";
  assert(nowZh.includes("跨平台原生体验与签名离线分发"), "ROADMAP Now 缺少当前主线进行中项");
  for (const done of ["交互式安装 / 更新 / 卸载 2.0", "官网路线图与更新日志", "使用教程与常见问题", "鹊楼桌面 HUD v8"]) {
    assert(!nowZh.includes(done), `ROADMAP Now 仍包含已完成项：${done}`);
  }
  const nowPhase = (releases.roadmap || []).find((p) => p.status === "now");
  assert(nowPhase && Array.isArray(nowPhase.items) && nowPhase.items.length === 1, `docs/releases.js 的 Now 应只保留 1 条进行中项，当前 ${nowPhase?.items?.length}`);
  assert(nowPhase.items[0].zh.includes("跨平台原生体验与签名离线分发"), "docs/releases.js 的 Now 首条与 ROADMAP 不一致");
  return "Now = 跨平台与签名离线分发 · 已完成项在 CHANGELOG";
});

check("官网提供全站检索（命令面板 + 首屏双入口，纯前端无外域依赖）", () => {
  const html = read("docs/index.html");
  for (const id of [
    "siteSearch",
    "siteSearchBox",
    "siteSearchResults",
    // 全局命令面板：滚到任意位置都能 Ctrl/⌘+K 或 / 唤起
    "searchToggle",
    "searchPalette",
    "searchPaletteInput",
    "searchPaletteResults",
    "searchPaletteClose",
  ]) {
    assert(html.includes(`id="${id}"`), `index.html 缺少检索节点 id="${id}"`);
  }
  const site = read("docs/site.js");
  for (const token of [
    "buildSearchIndex",
    "renderSearchResults",
    "openSearchHit",
    "searchSitePh",
    // 索引必须覆盖章节锚点与插件包，不能只搜文档标题
    "type: 'section'",
    "type: 'plugin'",
    // 快捷键与作用域
    "openSearchPalette",
    "closeSearchPalette",
    "isTypingTarget",
    "SEARCH_SCOPES",
  ]) {
    assert(site.includes(token), `site.js 缺少全站检索实现：${token}`);
  }
  assert(/Search the site|searchOpen/.test(html), "顶栏缺少搜索入口文案");
  const css = read("docs/site.css");
  for (const cls of [
    ".site-search",
    ".site-search-input",
    ".site-search-results",
    ".sr-item",
    ".sr-kind",
    ".search-palette",
    ".search-palette-backdrop",
    ".search-palette-results",
    ".sr-count",
  ]) {
    assert(css.includes(cls), `site.css 缺少检索样式 ${cls}`);
  }
  const externalScripts = (html.match(/<script[^>]+src="(https?:)?\/\//g) || []).length;
  assert(externalScripts === 0, "全站检索不得引入外域脚本");
  return "渠道 / FAQ / 更新日志 / 路线图 / 教程 / 文档 / 章节 / 插件 + Ctrl K 命令面板";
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
check("docs/docs-data.js 与仓库 Markdown 逐字同步", () => {
  const docs = loadDocsData();
  assert(String(docs.version) === String(pkg.version), `docs-data 版本 ${docs.version} 与 package.json ${pkg.version} 不一致，请运行 npm run docs:sync`);
  const meta = Array.isArray(docs.meta) ? docs.meta : [];
  assert(meta.length >= 12, `文档数量过少：${meta.length}`);
  for (const key of ["hud-readme", "nest-readme"]) {
    assert(meta.some((item) => item.key === key), `文档中心缺少插件 README：${key}`);
  }
  for (const item of meta) {
    assert(item.key && item.sourcePath, "文档元信息缺少 key / sourcePath");
    assert(typeof docs.files[item.key] === "string" && docs.files[item.key].length > 0, `docs-data 缺少 ${item.key} 正文`);
    const source = read(item.sourcePath).replace(/\r\n/g, "\n");
    assert(docs.files[item.key].replace(/\r\n/g, "\n") === source, `${item.key} 正文与 ${item.sourcePath} 不一致，请运行 npm run docs:sync`);
  }
  return `${meta.length} 篇文档逐字一致`;
});

check("docs/markdown.js 渲染器可安全渲染标题、表格、链接与图片", () => {
  const md = loadMarkdown();
  const html = md.render("# 标题\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n[FAQ](./FAQ.md) ![图](./docs/assets/hud-bar.png)\n\n<script>alert(1)</script>", {
    docResolver: (file) => (file === "faq.md" ? "#docs?doc=faq" : null),
  });
  assert(html.includes('<h1 class="md-h1">标题</h1>'), "标题渲染异常");
  assert(html.includes("<table class=\"md-table\">"), "表格渲染异常");
  assert(html.includes('href="#docs?doc=faq"'), "相对 .md 链接未映射到站内文档中心");
  assert(html.includes('src="./assets/hud-bar.png"'), "图片相对路径未重写到 ./assets/");
  assert(!html.includes("<script>"), "渲染器未转义原始 HTML 标签");
  return "标题 / 表格 / 链接 / 图片 / 转义";
});

check("官网包含 #docs 文档中心与阅读器并进入导航", () => {
  const html = read("docs/index.html");
  for (const id of ["docs", "docsGrid", "docReader", "docReaderBody", "docReaderTitle", "docReaderSource", "docReaderClose"]) {
    assert(html.includes(`id="${id}"`), `index.html 缺少 id="${id}"`);
  }
  assert(/href="#docs"/.test(html), "导航缺少 #docs 链接");
  assert(html.includes("docs-data.js") && html.includes("markdown.js"), "index.html 未加载 docs-data.js / markdown.js");
  return "#docs / #docsGrid / #docReader";
});

check("index.html 先加载 docs-data.js 与 markdown.js 再加载 site.js", () => {
  const html = read("docs/index.html");
  const data = html.indexOf("docs-data.js");
  const md = html.indexOf("markdown.js");
  const site = html.indexOf("site.js");
  assert(data !== -1, "index.html 未加载 docs-data.js");
  assert(md !== -1, "index.html 未加载 markdown.js");
  assert(site !== -1, "index.html 未加载 site.js");
  assert(data < site && md < site, "docs-data.js / markdown.js 必须在 site.js 之前加载");
  return "docs-data.js → markdown.js → site.js";
});

check("官网文档入口使用站内预览，不再直接跳 GitHub blob", () => {
  const html = read("docs/index.html");
  for (const doc of ["tutorial", "faq", "roadmap", "changelog", "license", "contributing"]) {
    assert(html.includes(`href="#docs?doc=${doc}"`), `index.html 缺少站内文档入口 #docs?doc=${doc}`);
  }
  const blob = (html.match(/github\.com\/hongmaple0820\/magpie-plugin-pack\/blob\/main\//g) || []).length;
  assert(blob === 0, `index.html 仍有 ${blob} 处 GitHub blob 主链接未改为站内预览`);
  const siteJs = read("docs/site.js");
  assert(!siteJs.includes("doc-card-source"), "文档卡片仍有 GitHub ↗ 次级链接，用户会误以为只能跳 GitHub 查看");
  assert(!siteJs.includes("/blob/main/plugins/"), "插件 README 仍直接跳 GitHub blob，未走站内预览");
  for (const key of ["hud-readme", "nest-readme"]) {
    assert(siteJs.includes(`'${key}'`), `site.js 缺少 ${key} 的站内映射`);
  }
  return "6 个站内文档入口 + 插件 README 站内阅读";
});

check("site.css 包含文档中心与 Markdown 正文样式", () => {
  const css = read("docs/site.css");
  for (const cls of [".docs-grid", ".doc-card", ".doc-reader", ".doc-reader-panel", ".md-body", ".md-pre", ".md-table", ".md-quote", ".guide-img"]) {
    assert(css.includes(cls), `docs/site.css 缺少 ${cls}`);
  }
  return "docs / reader / markdown 样式齐全";
});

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

check("index.html 先加载 releases.js / guides.js / stats-snapshot.js 再加载 site.js", () => {
  const html = read("docs/index.html");
  const rel = html.indexOf("releases.js");
  const guide = html.indexOf("guides.js");
  const snap = html.indexOf("stats-snapshot.js");
  const site = html.indexOf("site.js");
  assert(rel !== -1, "index.html 未加载 releases.js");
  assert(guide !== -1, "index.html 未加载 guides.js");
  assert(snap !== -1, "index.html 未加载 stats-snapshot.js（统计离线快照）");
  assert(site !== -1, "index.html 未加载 site.js");
  assert(rel < guide && guide < snap && snap < site, "加载顺序必须是 releases.js → guides.js → stats-snapshot.js → site.js");
  return "releases.js → guides.js → stats-snapshot.js → site.js";
});

check("官网提供站点图标（favicon），浏览器标签栏可见", () => {
  const html = read("docs/index.html");
  assert(/<link[^>]+rel="icon"[^>]+href="\.\/favicon\.svg"/.test(html), "index.html 未声明 favicon.svg");
  const icon = read("docs/favicon.svg");
  assert(/^<svg[\s\S]+<\/svg>$/.test(icon.trim()) && icon.includes("viewBox=\"0 0 128 128\""), "favicon.svg 不是有效的 SVG 图标");
  return "favicon.svg · SVG 128×128";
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

check("官网提供快速上到顶 / 快速下到底按钮（固定悬浮、键盘可达）", () => {
  const html = read("docs/index.html");
  for (const id of ["quickJump", "jumpTop", "jumpBottom"]) {
    assert(html.includes(`id="${id}"`), `index.html 缺少 id="${id}"`);
  }
  for (const key of ['data-i18n="jumpTop"', 'data-i18n="jumpBottom"']) {
    assert(html.includes(key), `index.html 缺少 ${key}`);
  }
  const site = read("docs/site.js");
  for (const token of ["jumpTopAria", "jumpBottomAria", "prefers-reduced-motion: reduce", "window.scrollTo"]) {
    assert(site.includes(token), `site.js 缺少快速跳转逻辑：${token}`);
  }
  assert(site.includes("scrollToEdge('top')") && site.includes("scrollToEdge('bottom')"), "site.js 未绑定顶部 / 底部按钮事件");
  const css = read("docs/site.css");
  for (const cls of [".quick-jump", ".quick-jump-btn", ".quick-jump-btn.is-at-edge"]) {
    assert(css.includes(cls), `docs/site.css 缺少 ${cls}`);
  }
  return "quickJump · jumpTop / jumpBottom · 固定悬浮 + 减动效兼容";
});

check("官网包含 #feedback 留言板与站点统计并进入导航", () => {
  const html = read("docs/index.html");
  for (const id of ["feedback", "guestbookList", "guestbookWrite", "guestbookAll", "statsGrid", "statStars", "statForks", "statWatchers", "statIssues", "statRelease", "statVisits", "statsUpdated"]) {
    assert(html.includes(`id="${id}"`), `index.html 缺少 id="${id}"`);
  }
  assert(/href="#feedback"/.test(html), "导航缺少 #feedback 链接");
  const site = read("docs/site.js");
  assert(site.includes("api.github.com/repos/hongmaple0820/magpie-plugin-pack"), "site.js 未通过 GitHub 公开 API 读取仓库统计");
  assert(site.includes("labels=guestbook"), "site.js 未以 guestbook 标签读取 / 提交留言");
  assert(site.includes("magpie.pack.site.cache.guestbook"), "site.js 缺少留言本地缓存（离线降级）");
  assert(site.includes("magpie.pack.site.visits"), "site.js 缺少本地访问计数");
  assert(site.includes("STATS_SNAPSHOT") && site.includes("{date}"), "site.js 缺少 GitHub API 限流时的统计快照降级");
  const snapshot = read("docs/stats-snapshot.js");
  for (const key of ["stars", "forks", "watchers", "issues", "updated"]) {
    assert(snapshot.includes(`"${key}"`), `stats-snapshot.js 缺少 ${key}`);
  }
  // 零后端 / 无第三方追踪：只允许 GitHub 公开 API，不引入统计 SDK 或外域脚本
  const externalScripts = (html.match(/<script[^>]+src="(https?:)?\/\//g) || []).length;
  assert(externalScripts === 0, `index.html 引入了 ${externalScripts} 个外域脚本（应为零依赖、无第三方追踪）`);
  const css = read("docs/site.css");
  for (const cls of [".feedback-grid", ".guestbook-list", ".guestbook-item", ".stats-grid", ".stat-cell"]) {
    assert(css.includes(cls), `docs/site.css 缺少 ${cls}`);
  }
  return "留言板 / 统计 12 个节点 + 本地缓存 + 无外域脚本";
});

check("官网包含 #receipt 3D 热敏小票在线体验，直接复用主项目模块", () => {
  const html = read("docs/index.html");
  assert(html.includes('id="receipt"') && html.includes('id="receiptHost"'), "index.html 缺少 #receipt / #receiptHost");
  assert(/href="#receipt"/.test(html), "导航缺少 #receipt 链接");
  assert(html.includes('href="./receipt.css"'), "index.html 未加载 receipt.css");
  assert(html.includes('src="./receipt-demo.mjs"') && /type="module"/.test(html), "index.html 未以 ES module 加载 receipt-demo.mjs");
  const demo = read("docs/receipt-demo.mjs");
  assert(demo.includes("./receipt/receipt-webgl.mjs"), "receipt-demo.mjs 未复用主项目 receipt-webgl.mjs");
  assert(demo.includes("mountOrUpdate3DReceipt"), "receipt-demo.mjs 未调用 mountOrUpdate3DReceipt");
  const css = read("docs/receipt.css");
  for (const cls of [".receipt-embed", ".rc-slot", ".rc-gl-canvas", ".mh-btn", ".mh-pill", ".seg button"]) {
    assert(css.includes(cls), `docs/receipt.css 缺少 ${cls}`);
  }
  const sync = read("scripts/sync-receipt.mjs");
  for (const file of ["receipt-webgl.mjs", "receipt3d.mjs", "components.mjs", "format.mjs", "icons.mjs", "api.mjs", "sound.mjs"]) {
    assert(sync.includes(`"${file}"`), `scripts/sync-receipt.mjs 未纳入 ${file}`);
  }
  return "#receipt · receipt-demo.mjs → docs/receipt/receipt-webgl.mjs";
});

check("docs:sync 产物与仓库文档 / 发版信息一致（防漂移）", () => {
  for (const script of ["scripts/sync-docs.mjs", "scripts/sync-receipt.mjs", "scripts/sync-releases.mjs"]) {
    const run = spawnSync(process.execPath, [join(root, script), "--check"], { cwd: root, encoding: "utf8" });
    assert(run.status === 0, `${script} --check 失败：${(run.stderr || run.stdout || "").trim()}`);
  }
  return "docs-data.js + docs/receipt/ + releases.js";
});

check("Pages 工作流在部署前同步文档与发版数据并跑门禁", () => {
  const yml = read(".github/workflows/pages.yml");
  assert(yml.includes("npm run docs:sync") || yml.includes("scripts/sync-docs.mjs"), "pages.yml 未同步文档数据");
  assert(yml.includes("sync-releases.mjs"), "pages.yml 未同步发版数据");
  assert(yml.includes("plugins/magpie-hud/webapp/shared") || yml.includes("sync-receipt.mjs"), "pages.yml 触发路径未覆盖主项目小票模块变更");
  assert(yml.includes("site-check.mjs"), "pages.yml 未运行 site-check 门禁");
  for (const trigger of ["CHANGELOG.md", "package.json", "TUTORIAL.md", "FAQ.md", "README.md"]) {
    assert(yml.includes(trigger), `pages.yml 触发路径缺少 ${trigger}`);
  }
  return "sync → check → deploy";
});

check("dual-deploy 契约（GitHub Pages + Cloudflare 自定义域名 + Secrets + CI-First）", () => {
  const issues = checkDualDeploy(root);
  assert(issues.length === 0, `dual-deploy 门禁失败：${issues.join("; ")}`);
  return "deploy-site.mjs / setup-secrets.mjs / deploy-cloudflare-pages.yml / release.mjs / package.json";
});

check("双托管入口统一（site-links.js 单一数据源 + 官网页脚双入口 + 文档一致）", () => {
  const issues = checkSiteLinks(root);
  assert(issues.length === 0, `site-links 门禁失败：${issues.join("; ")}`);
  return "docs/site-links.js / 4 份 README / docs/RELEASE.md / index.html footer";
});

check("顶部导航折叠（≤5 直链 + 「更多」下拉 + 窄屏抽屉，不再横向滚动藏入口）", () => {
  const issues = checkNavCollapse(root);
  assert(issues.length === 0, `nav 门禁失败：${issues.join("; ")}`);
  return "docs/index.html / site.css / site.js";
});

check("赞助与商业推荐披露（#sponsor 章节 + 可关闭横幅 + rel=sponsored + 四份 README 标注）", () => {
  const issues = checkSponsorSurface(root);
  assert(issues.length === 0, `sponsor 门禁失败：${issues.join("; ")}`);
  return "docs/index.html / site.css / site.js / 4 份 README / 规范 §14";
});

check("开源规范包含 §9 / §10 / §11 / §12 / §13 / §14 与 CLI 入口约定", () => {
  const doc = read("docs/OPEN_SOURCE_GUIDELINES.md");
  assert(/^## 9\. /m.test(doc), "缺少 §9 章节");
  assert(/^## 10\. /m.test(doc), "缺少 §10 章节");
  assert(/^## 11\. /m.test(doc), "缺少 §11 章节");
  assert(/^## 12\. /m.test(doc), "缺少 §12 章节");
  assert(/^## 13\. /m.test(doc), "缺少 §13 章节");
  assert(/^## 14\. /m.test(doc), "缺少 §14 章节");
  assert(doc.includes("docs/releases.js"), "§9 未约定 docs/releases.js 单一数据源");
  assert(doc.includes("docs/guides.js"), "§11 未约定 docs/guides.js 单一数据源");
  assert(doc.includes("docs/docs-data.js"), "§12 未约定 docs/docs-data.js 站内文档数据");
  assert(doc.includes("sync-releases.mjs"), "§12 未约定发版自动同步脚本");
  assert(doc.includes("sync-receipt.mjs"), "§12 未约定主项目小票模块同步脚本");
  assert(doc.includes("全站检索"), "§12 未约定官网全站检索");
  assert(doc.includes("快速上到顶") && doc.includes("快速下到底"), "§12 未约定官网快速上到顶 / 快速下到底导航");
  assert(doc.includes("deploy-site.mjs") && doc.includes("setup-secrets.mjs"), "§13 未约定双托管部署与 Secrets 脚本");
  assert(doc.includes("Cloudflare") && doc.includes("CLOUDFLARE_PAGES_DOMAIN"), "§13 未约定 Cloudflare 部署与域名变量");
  assert(doc.includes("v2.7"), "开源规范版本历史缺少 v2.7");
  assert(doc.includes("v2.9") && doc.includes("双入口统一"), "开源规范缺少 v2.9 双入口统一约定");
  assert(doc.includes("v2.10") && doc.includes("赞助与商业推荐披露"), "开源规范缺少 v2.10 赞助披露约定");
  assert(doc.includes("magpie-pack"), "§10 未约定统一 CLI");
  return "v2.10";
});

// ── 平台说明文档（各大 Agent 市场清单 + 双语 LISTING）门禁 ──
function readCatalogSource() {
  return JSON.parse(read("catalog/source.json"));
}

function walkFiles(dir, ext, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, ext, acc);
    else if (entry.name.endsWith(ext)) acc.push(full);
  }
  return acc;
}

// 递归键路径：校验 i18n 中英两侧键树完全一致（不是只比顶层键或数量）。
function keyTree(value, prefix = "") {
  if (value === null || typeof value !== "object") return [prefix];
  const keys = Array.isArray(value)
    ? [`${prefix}[]`]
    : Object.keys(value).sort().map((key) => `${prefix}.${key}`);
  if (Array.isArray(value)) {
    const child = value.length > 0 ? keyTree(value[0], `${prefix}[]`) : [];
    return [...new Set([...keys, ...child])];
  }
  return keys.flatMap((key) => {
    const name = key.slice(prefix.length + 1);
    return [key, ...keyTree(value[name], key)];
  });
}

function assertI18nKeys(label, i18n) {
  assert(i18n && i18n.zh && i18n.en, `${label} 缺少 i18n.zh / i18n.en`);
  const zhKeys = keyTree(i18n.zh).sort().join("|");
  const enKeys = keyTree(i18n.en).sort().join("|");
  assert(zhKeys === enKeys, `${label} 的 i18n 中英键树不一致`);
}

function assertLocalePair(label, pair, assert) {
  for (const locale of ["zh", "en"]) {
    assert(typeof pair?.[locale] === "string" && pair[locale].trim().length > 0, `${label}.${locale} 不能为空`);
  }
}

check("平台清单与双语展示文档与单一源一致（marketplace:check）", () => {
  const run = spawnSync(process.execPath, [join(root, "scripts/sync-marketplace.mjs"), "--check"], { cwd: root, encoding: "utf8" });
  assert(run.status === 0, `sync-marketplace.mjs --check 失败：${(run.stderr || run.stdout || "").trim()}`);
  return "4 个平台清单 + catalog/LISTING*.md";
});

check("平台文档内容质量（作者 / 社区 / Star / 截图 / 教程 / FAQ / 国际化）", () => {
  const src = readCatalogSource();
  const P = src.pack;
  assert(P.author?.name && P.author?.email && P.author?.website, "作者信息缺少 name / email / website");
  for (const key of ["wechat", "qq", "qqGroup", "wechatOfficial", "bilibili", "x"]) {
    assert(P.author?.[key], `作者社区信息缺少 ${key}`);
  }
  assert(P.star?.repo && P.star.message?.zh && P.star.message?.en, "缺少 Star 引导（repo 或双语 message）");
  assert(Array.isArray(P.screenshots) && P.screenshots.length >= 3, "平台文档至少需要 3 张界面截图");
  const allShots = [...P.screenshots, ...src.plugins.flatMap((p) => p.screenshots || [])];
  for (const s of allShots) {
    assert(existsSync(join(root, s.file)), `截图文件不存在：${s.file}`);
    assertLocalePair(`截图 ${s.file} alt`, s.alt, assert);
  }
  const requiredPlatforms = [
    "marketplace.json",
    ".claude-plugin/marketplace.json",
    ".claude-plugin/plugin.json",
    ".antigravity-plugin/marketplace.json",
  ];
  for (const rel of requiredPlatforms) assert(src.platforms?.includes(rel), `source.platforms 缺少 ${rel}`);

  assert(P.highlights.zh.length === P.highlights.en.length && P.highlights.zh.length >= 4, "亮点条目中英数量不一致或过少");
  assert(src.tutorials.zh.length === src.tutorials.en.length && src.tutorials.zh.length >= 5, "教程步骤中英数量不一致或少于 5 步");
  for (let i = 0; i < src.tutorials.zh.length; i += 1) {
    for (const locale of ["zh", "en"]) {
      const step = src.tutorials[locale][i];
      assert(step.title && step.body, `教程 ${locale}[${i}] 缺少标题或正文`);
      assert(Array.isArray(step.code) && step.code.length > 0, `教程 ${locale}[${i}] 缺少可复制命令`);
    }
  }
  assert(src.faq.zh.length === src.faq.en.length && src.faq.zh.length >= 8, "FAQ 中英数量不一致或少于 8 条");
  for (const locale of ["zh", "en"]) {
    for (const item of src.faq[locale]) assert(item.q && item.a, `FAQ ${locale} 存在空问答`);
  }

  const nest = src.plugins.find((p) => p.name === "magpie-nest");
  const hud = src.plugins.find((p) => p.name === "magpie-hud");
  assert(nest?.channels?.length === 27, `鹊巢渠道应为 27 家，实际 ${nest?.channels?.length ?? 0}`);
  for (const c of nest.channels) {
    assert(c.id.startsWith("nest-"), `渠道 id 应为 nest-* 命名空间：${c.id}`);
    assertLocalePair(`${c.id}.name`, c.name, assert);
    assertLocalePair(`${c.id}.login`, c.login, assert);
    assertLocalePair(`${c.id}.note`, c.note, assert);
  }
  assert(hud?.tools?.length === 10, `鹊楼 MCP 工具应为 10 个，实际 ${hud?.tools?.length ?? 0}`);
  assert(new Set(hud.tools.map((t) => t.name)).size === 10, "鹊楼 MCP 工具名重复");
  for (const tool of hud.tools) assertLocalePair(`tool ${tool.name}`, tool.desc, assert);
  for (const plugin of src.plugins) {
    assert(plugin.features.zh.length === plugin.features.en.length && plugin.features.zh.length >= 4, `${plugin.name} 能力条目不足或中英不一致`);
    assert(plugin.limits.zh.length === plugin.limits.en.length && plugin.limits.zh.length >= 3, `${plugin.name} 已知限制不足或中英不一致`);
    assert(plugin.screenshots?.length >= 1, `${plugin.name} 缺少插件级截图`);
    assert(plugin.install?.npm && plugin.install?.repo, `${plugin.name} 缺少安装命令`);
  }

  const zhDoc = read("catalog/LISTING.md");
  const enDoc = read("catalog/LISTING.en.md");
  for (const [label, doc] of [["LISTING.md", zhDoc], ["LISTING.en.md", enDoc]]) {
    assert(doc.includes(P.author.website), `${label} 缺少作者官网`);
    assert(doc.includes(P.links.repo), `${label} 缺少仓库链接`);
    assert(doc.includes(P.star.repo), `${label} 缺少 Star 链接`);
    assert(doc.includes("magpie plugin add magpie-nest") && doc.includes("magpie plugin add magpie-hud"), `${label} 缺少可复制安装命令`);
    assert(doc.includes("uninstall --dry-run") && doc.includes("update --check-only"), `${label} 缺少更新 / 卸载命令`);
    assert(doc.includes("catalog/source.json"), `${label} 缺少同步维护说明`);
    assert((doc.match(/<img /g) || []).length >= 4, `${label} 截图数量不足`);
  }
  assert(zhDoc.includes("## 社区 / Community"), "LISTING.md 缺少「社区 / Community」章节");
  assert(enDoc.includes("## Community"), "LISTING.en.md 缺少 Community 章节");
  const headingCount = (doc) => (doc.match(/^#{2,4} /gm) || []).length;
  const fenceCount = (doc) => (doc.match(/^```/gm) || []).length;
  const imageCount = (doc) => (doc.match(/<img /g) || []).length;
  assert(headingCount(zhDoc) === headingCount(enDoc), "中英 LISTING 章节数不一致");
  assert(fenceCount(zhDoc) === fenceCount(enDoc), "中英 LISTING 代码块数不一致");
  assert(imageCount(zhDoc) === imageCount(enDoc), "中英 LISTING 截图数不一致");
  for (const c of nest.channels) assert(zhDoc.includes(c.id) && enDoc.includes(c.id), `LISTING 缺少渠道 ${c.id}`);
  for (const tool of hud.tools) assert(zhDoc.includes(tool.name) && enDoc.includes(tool.name), `LISTING 缺少 MCP 工具 ${tool.name}`);

  // 英文版不得混入中文或全角标点（作者名 / 公众号名 / 语言切换的原生语言名除外）。
  let enStripped = enDoc;
  for (const token of [P.author.name, P.author.wechatOfficial, "鸿枫", "简体中文"].sort((a, b) => b.length - a.length)) {
    enStripped = enStripped.split(token).join("");
  }
  assert(!/[\u3400-\u9fff\uf900-\ufaff]/u.test(enStripped), "LISTING.en.md 混入中文");
  assert(!/[：，。；（）！？、」「【】]/u.test(enStripped), "LISTING.en.md 混入全角标点");

  // 平台清单：双语字段、截图、作者、Star、关键词去重、版本一致都要在 JSON 里。
  const pkg = JSON.parse(read("package.json"));
  const rawUrl = (file) => `https://raw.githubusercontent.com/hongmaple0820/magpie-plugin-pack/main/${file.replace(/^\.\//, "")}`;
  for (const rel of requiredPlatforms) {
    const manifest = JSON.parse(read(rel));
    assert(manifest.version === pkg.version, `${rel} 版本 ${manifest.version} != package.json ${pkg.version}`);
    assertI18nKeys(rel, manifest.i18n);
    assert(manifest.i18n.zh.description && manifest.i18n.en.description, `${rel} i18n 描述为空`);
    assert(Array.isArray(manifest.screenshots) && manifest.screenshots.length >= 3, `${rel} 缺少顶层截图`);
    for (const shot of manifest.screenshots) {
      assert(shot.url && shot.url.startsWith("https://"), `${rel} 截图 url 无效`);
      assert(shot.alt?.zh && shot.alt?.en, `${rel} 截图缺少双语 alt`);
    }
    assert(manifest.keywords?.length === new Set(manifest.keywords).size, `${rel} 关键词存在重复`);
    assert(manifest.star?.repo === P.star.repo, `${rel} 缺少 Star 信息`);
    assert(Array.isArray(manifest.plugins) && manifest.plugins.length === 2, `${rel} 应包含 2 个插件`);
    const authorLike = manifest.author || manifest.owner;
    assert(authorLike?.email && (authorLike?.url || authorLike?.website), `${rel} 缺少作者邮箱或官网`);
    for (const plugin of manifest.plugins) {
      assert(plugin.version === pkg.version, `${rel} 插件 ${plugin.name} 版本不一致`);
      assertI18nKeys(`${rel} ${plugin.name}`, plugin.i18n);
      assert(plugin.i18n.zh.features?.length === plugin.i18n.en.features?.length && plugin.i18n.zh.features.length > 0, `${rel} 插件 ${plugin.name} 缺少双语能力列表`);
      assert(plugin.screenshots?.length >= 1, `${rel} 插件 ${plugin.name} 缺少截图`);
      assert(plugin.keywords?.length === new Set(plugin.keywords).size, `${rel} 插件 ${plugin.name} 关键词重复`);
      for (const shot of plugin.screenshots) assert(shot.url?.startsWith("https://"), `${rel} 插件 ${plugin.name} 截图 url 无效`);
    }
  }
  // 截图必须指向仓库里真实存在的文件，防止改名后图片 404。
  const rootManifest = JSON.parse(read("marketplace.json"));
  const allManifestShots = [...rootManifest.screenshots, ...rootManifest.plugins.flatMap((p) => p.screenshots)];
  for (const shot of allManifestShots) assert(shot.url === rawUrl(shot.file), `截图 ${shot.file} 的 raw URL 与仓库路径不一致`);
  return `4 清单 · 2 插件 · ${nest.channels.length} 渠道 · ${hud.tools.length} 工具 · ${src.faq.zh.length} FAQ · ${allShots.length} 图`;
});

check("平台文档与源码事实一致（渠道导出 / MCP 工具 / 依赖 / 版本号）", () => {
  const src = readCatalogSource();
  const pkg = JSON.parse(read("package.json"));
  const nestIndex = read("plugins/magpie-nest/index.mjs");
  const exportsCount = (nestIndex.match(/^export\s+\{[^}]+\}\s+from\s+"/gm) || []).length;
  const nest = src.plugins.find((p) => p.name === "magpie-nest");
  assert(exportsCount === 28, `鹊巢入口导出 ${exportsCount} 个插件，应为 27 个渠道 + 1 个管理页插件`);
  const channelExports = exportsCount - 1;
  assert(nest.channels.length === channelExports, `source.json 渠道数 ${nest.channels.length} 与渠道导出 ${channelExports} 不一致`);
  const nestLib = walkFiles(join(root, "plugins/magpie-nest/lib"), ".mjs").map((f) => readFileSync(f, "utf8")).join("\n");
  for (const c of nest.channels) {
    assert(nestLib.includes(`"${c.id}"`) || nestLib.includes(`'${c.id}'`), `渠道 ${c.id} 在 plugins/magpie-nest/lib 源码中不存在`);
  }
  const toolsSrc = read("plugins/magpie-hud/lib/tools.mjs");
  const toolKeys = [...toolsSrc.matchAll(/^ {2}([a-z][a-z0-9_]*): \{\n {4}description:/gm)].map((m) => m[1]);
  const hud = src.plugins.find((p) => p.name === "magpie-hud");
  assert(toolKeys.length === 10, `鹊楼 MCP 工具数 ${toolKeys.length}，应为 10`);
  assert(hud.tools.length === toolKeys.length, `source.json 工具数 ${hud.tools.length} 与源码 ${toolKeys.length} 不一致`);
  for (const tool of hud.tools) assert(toolKeys.includes(tool.name), `工具 ${tool.name} 在 lib/tools.mjs 中不存在`);
  for (const plugin of src.plugins) {
    const pluginPkg = JSON.parse(read(`plugins/${plugin.name}/package.json`));
    assert(pluginPkg.version === pkg.version, `${plugin.name} package.json 版本 ${pluginPkg.version} != 根 ${pkg.version}`);
  }
  const hudPkg = JSON.parse(read("plugins/magpie-hud/package.json"));
  if (hudPkg.dependencies?.fzstd) {
    const docs = read("catalog/LISTING.md") + read("catalog/LISTING.en.md");
    assert(docs.includes("fzstd"), "鹊楼依赖 fzstd，但平台文档未如实说明");
  }
  return `${exportsCount} 渠道导出 · ${toolKeys.length} MCP 工具 · v${pkg.version}`;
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
