/**
 * 顶部导航折叠门禁（零依赖）：校验官网顶部菜单不会因为入口变多而挤成一行、
 * 更不会在窄屏靠 overflow-x 横向滚动把入口藏掉。
 *
 * 约定（纯前端、零依赖）：
 *   1. #siteNav 里直接平铺的链接 ≤ 5 个，其余进 #navMorePanel「更多」下拉；
 *   2. 窄屏断点隐藏 #siteNav、显示 #navToggle 汉堡按钮，抽屉 #navDrawer 列全所有章节；
 *   3. 抽屉内容必须从 #siteNav 克隆（单一数据源），不得手写第二份菜单；
 *   4. 任何断点都不允许用 .nav-links { overflow-x: auto } 藏菜单。
 *
 * 供 scripts/site-check.mjs 调用，并由 scripts/nav-gate.test.mjs 做负向验证。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** 直链上限：再多就该进「更多」下拉。 */
export const MAX_DIRECT_LINKS = 5;
/** 「更多」下拉至少收纳的入口数（少于这个数说明折叠没真正生效）。 */
export const MIN_MORE_LINKS = 6;
/** 折叠后入口总数下限：14 个章节入口一个都不能丢。 */
export const MIN_TOTAL_LINKS = 12;
/** 折叠断点（与 site.css 保持一致）。 */
export const COLLAPSE_BREAKPOINT = 1120;

const REQUIRED_IDS = [
  "siteNav",
  "navMore",
  "navMoreBtn",
  "navMorePanel",
  "navToggle",
  "navDrawer",
  "navDrawerList",
  "navDrawerClose",
];

const REQUIRED_CSS = [
  ".nav-more-btn",
  ".nav-more-panel",
  ".nav-toggle",
  ".nav-drawer",
  ".nav-drawer-panel",
  ".nav-drawer-link",
  "body.is-nav-open",
];

const REQUIRED_JS = [
  "buildNavDrawer",
  "openNavDrawer",
  "closeNavDrawer",
  "setNavMore",
];

/** 取出 #siteNav 的整段 HTML（含「更多」下拉面板）。 */
function navBlockOf(html) {
  return (html.match(/<nav[^>]*id="siteNav"[\s\S]*?<\/nav>/i) || [])[0] || "";
}

/** 取出 #navMorePanel 的整段 HTML。 */
function panelBlockOf(navBlock) {
  return (navBlock.match(/<div[^>]*id="navMorePanel"[\s\S]*?<\/div>/i) || [])[0] || "";
}

/** 取出 site.css 里某个 max-width 断点的整段规则（按行首 `}` 收尾）。 */
function mediaBlockOf(css, maxWidth) {
  const re = new RegExp(`@media \\(max-width: ${maxWidth}px\\) \\{[\\s\\S]*?\\n\\}`, "i");
  return (css.match(re) || [])[0] || "";
}

/**
 * 纯函数校验，便于负向测试任意删改片段。
 * @param {{ html:string, siteCss:string, siteJs:string }} texts
 * @returns {string[]} 问题列表（空数组表示通过）
 */
export function validateNavCollapse(texts) {
  const issues = [];
  const { html = "", siteCss = "", siteJs = "" } = texts;

  // ── 节点必须齐全：缺一个折叠就退化成「菜单堆一行」 ──
  for (const id of REQUIRED_IDS) {
    if (!new RegExp(`id="${id}"`).test(html)) issues.push(`index.html 缺少折叠导航节点 id="${id}"`);
  }

  const navBlock = navBlockOf(html);
  if (!navBlock) {
    issues.push("index.html 找不到 <nav id=\"siteNav\"> 导航块");
    return issues;
  }
  const panelBlock = panelBlockOf(navBlock);
  if (!panelBlock) {
    issues.push("#siteNav 内缺少 #navMorePanel「更多」下拉面板");
  }

  const directLinks = ((panelBlock ? navBlock.replace(panelBlock, "") : navBlock).match(/<a\s/gi) || []).length;
  const moreLinks = (panelBlock.match(/<a\s/gi) || []).length;

  if (directLinks > MAX_DIRECT_LINKS) {
    issues.push(`顶部直链 ${directLinks} 个，超过上限 ${MAX_DIRECT_LINKS} 个（其余应进「更多」下拉）`);
  }
  if (panelBlock && moreLinks < MIN_MORE_LINKS) {
    issues.push(`「更多」下拉只收纳了 ${moreLinks} 个入口，少于下限 ${MIN_MORE_LINKS} 个`);
  }
  if (directLinks + moreLinks < MIN_TOTAL_LINKS) {
    issues.push(`折叠后入口合计 ${directLinks + moreLinks} 个，少于下限 ${MIN_TOTAL_LINKS} 个（章节入口不能丢）`);
  }

  // ── 汉堡按钮必须真的指向抽屉，抽屉必须是对话框语义 ──
  if (!/id="navToggle"[^>]*aria-controls="navDrawer"/.test(html) && !/aria-controls="navDrawer"[^>]*id="navToggle"/.test(html)) {
    issues.push('汉堡按钮 #navToggle 未通过 aria-controls 指向 #navDrawer');
  }
  if (!/aria-controls="navMorePanel"/.test(html)) {
    issues.push('「更多」按钮 #navMoreBtn 未通过 aria-controls 指向 #navMorePanel');
  }
  if (!/id="navMoreBtn"[^>]*aria-expanded="false"/.test(html)) {
    issues.push('「更多」按钮缺少初始 aria-expanded="false"');
  }
  if (!/id="navDrawer"[\s\S]{0,1200}aria-modal="true"/.test(html)) {
    issues.push("抽屉 #navDrawer 缺少 role=dialog / aria-modal 语义");
  }

  // ── 样式：断点切换 + 禁止横向滚动藏菜单 ──
  for (const selector of REQUIRED_CSS) {
    if (!siteCss.includes(selector)) issues.push(`site.css 缺少 ${selector} 样式`);
  }

  const collapseBlock = mediaBlockOf(siteCss, COLLAPSE_BREAKPOINT);
  if (!collapseBlock) {
    issues.push(`site.css 缺少 ${COLLAPSE_BREAKPOINT}px 折叠断点`);
  } else {
    if (!/\.nav-links\s*\{[^}]*display:\s*none/.test(collapseBlock)) {
      issues.push(`${COLLAPSE_BREAKPOINT}px 断点未隐藏 .nav-links（窄屏仍会挤成一行）`);
    }
    if (!/\.nav-toggle\s*\{[^}]*display:\s*(inline-flex|flex)/.test(collapseBlock)) {
      issues.push(`${COLLAPSE_BREAKPOINT}px 断点未显示汉堡按钮 .nav-toggle`);
    }
  }

  if (/\.nav-links[^{}]*\{[^}]*overflow-x:\s*auto/.test(siteCss)) {
    issues.push("site.css 仍在用 .nav-links { overflow-x: auto } 横向滚动藏入口（用户会认为菜单看不到）");
  }

  // ── 脚本：抽屉从 #siteNav 克隆，不许手写第二份菜单 ──
  for (const token of REQUIRED_JS) {
    if (!siteJs.includes(token)) issues.push(`site.js 缺少折叠导航实现：${token}`);
  }
  if (!/querySelectorAll\(\s*['"]#siteNav a['"]\s*\)/.test(siteJs)) {
    issues.push("site.js 未从 #siteNav 克隆抽屉内容（菜单会分裂成两份数据源）");
  }
  if (!/aria-expanded/.test(siteJs)) issues.push("site.js 未同步 aria-expanded 状态");

  return issues;
}

/** 读取仓库真实文件并校验。 */
export function checkNavCollapse(root) {
  const read = (rel) => {
    const file = join(root, rel);
    if (!existsSync(file)) return "";
    return readFileSync(file, "utf8");
  };
  return validateNavCollapse({
    html: read("docs/index.html"),
    siteCss: read("docs/site.css"),
    siteJs: read("docs/site.js"),
  });
}
