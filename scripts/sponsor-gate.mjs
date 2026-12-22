/**
 * §14 sponsorship gate（零依赖）：校验官网赞助章节、顶部赞助横幅与四份 README
 * 的「商业推荐必须披露」契约（赞助链接标注 / rel=sponsored / 可关闭 / 公开入选标准）。
 * 供 scripts/site-check.mjs 调用，并由 scripts/sponsor-gate.test.mjs 做负向验证。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** 当前赞助商链接特征串（只用于识别，不做可达性探测，门禁必须离线可跑）。 */
export const SPONSOR_LINK_MARKER = "go.open-design.ai";

/** 披露关键词：中文文档用「赞助链接」，英文文档用「sponsored link」。 */
export const DISCLOSURE_ZH = "赞助链接";
export const DISCLOSURE_EN = "sponsored link";

export const REQUIRED_README_FILES = Object.freeze([
  "README.md",
  "README.en.md",
  ".github/README.md",
  ".github/README.zh-CN.md",
]);

/**
 * 纯函数校验，便于负向测试任意删改片段。
 * @param {{ html:string, siteCss:string, siteJs:string, readmes:Record<string,string>, guidelines:string }} texts
 * @returns {string[]} 问题列表（空数组表示通过）
 */
export function validateSponsorTexts(texts) {
  const issues = [];
  const { html = "", siteCss = "", siteJs = "", readmes = {}, guidelines = "" } = texts;

  // ── 官网章节与导航 ──
  if (!/id="sponsor"/.test(html)) issues.push('index.html 缺少赞助章节锚点 id="sponsor"');
  if (!/href="#sponsor"/.test(html)) issues.push('index.html 导航/页脚缺少 href="#sponsor" 入口');
  if (!/class="[^"]*sponsor-section/.test(html)) issues.push("index.html 赞助章节缺少 .sponsor-section 样式钩子");
  if (!/data-i18n="sponsorTitle"/.test(html)) issues.push("index.html 赞助章节标题未接入 i18n（sponsorTitle）");
  if (!/data-i18n="sponsorDisclosure"/.test(html)) issues.push("index.html 缺少赞助披露段落（sponsorDisclosure）");

  // ── 商业推荐披露：链接特征 + rel + target ──
  if (!html.includes(SPONSOR_LINK_MARKER)) {
    issues.push(`index.html 未出现赞助商链接（${SPONSOR_LINK_MARKER}）`);
  } else {
    const anchorRe = new RegExp(`<a[^>]*${SPONSOR_LINK_MARKER.replace(/\./g, "\\.")}[^>]*>`, "i");
    const anchor = html.match(anchorRe)?.[0] || "";
    if (!anchor) issues.push("index.html 赞助商链接必须写成 <a> 标签");
    if (!/rel="[^"]*sponsored/.test(anchor)) issues.push('赞助商链接缺少 rel="sponsored"（搜索引擎与读者都必须知道这是商业链接）');
    if (!/noopener/.test(anchor) || !/noreferrer/.test(anchor)) {
      issues.push("赞助商链接缺少 noopener / noreferrer（外链必须隔离 window.opener 与 referrer）");
    }
    if (!/target="_blank"/.test(anchor)) issues.push('赞助商链接缺少 target="_blank"');
  }

  // ── 入选标准必须公开（三条原则） ──
  for (const key of ["sponsorWhy1", "sponsorWhy2", "sponsorWhy3"]) {
    if (!html.includes(`data-i18n="${key}"`)) issues.push(`index.html 缺少入选标准 ${key}（我们怎么选伙伴必须公开）`);
  }

  // ── 顶部横幅：身份标签 + 可关闭 + 可轮播 ──
  if (!/id="sponsorRibbon"/.test(html)) issues.push('index.html 缺少顶部赞助横幅 id="sponsorRibbon"');
  if (!/id="sponsorDismiss"/.test(html)) issues.push("顶部赞助横幅缺少关闭按钮 #sponsorDismiss");
  if (!/id="sponsorPrev"/.test(html) || !/id="sponsorNext"/.test(html)) {
    issues.push("顶部赞助横幅缺少上一条 / 下一条按钮（#sponsorPrev / #sponsorNext）");
  }
  if ((html.match(/data-sponsor-slide/g) || []).length < 2) {
    issues.push("顶部赞助横幅至少需要 2 条轮播内容（赞助商推荐 + 成为赞助商）");
  }
  if (!/data-i18n="sponsorRibbonTag"/.test(html)) issues.push("顶部赞助横幅缺少 PARTNER 身份标签（sponsorRibbonTag）");
  if (!/class="sr-only"[^>]*data-i18n="sponsorRibbonDismiss"|data-i18n="sponsorRibbonDismiss"[^>]*class="sr-only"|data-i18n="sponsorRibbonDismiss"/.test(html)) {
    issues.push("关闭按钮缺少可读文案（sponsorRibbonDismiss，sr-only）");
  }

  // ── 样式：横幅不遮挡、可换行、暗色/亮色都用主题令牌 ──
  for (const selector of [".sponsor-ribbon", ".sponsor-ribbon[hidden]", ".sponsor-slide[hidden]", ".sponsor-ribbon-btn", ".sponsor-grid", ".sponsor-disclosure"]) {
    if (!siteCss.includes(selector)) issues.push(`site.css 缺少 ${selector} 样式`);
  }
  // 移动端必须换行，避免横幅把导航挤爆（按空行分块，找含 .sponsor-ribbon-inner 且有 flex-wrap 的块）
  const ribbonBlocks = siteCss.split(/\r?\n\s*\r?\n/).filter((block) => block.includes(".sponsor-ribbon-inner"));
  if (!ribbonBlocks.some((block) => /flex-wrap/.test(block))) {
    issues.push("site.css 顶部横幅缺少移动端换行处理（.sponsor-ribbon-inner 的 flex-wrap）");
  }

  // ── 脚本：关闭状态记忆 + 尊重减动效 ──
  if (!/sponsorDismiss/.test(siteJs)) issues.push("site.js 未绑定 #sponsorDismiss 关闭逻辑");
  if (!/localStorage/.test(siteJs) || !/STORAGE_KEY/.test(siteJs)) {
    issues.push("site.js 未把横幅关闭状态写入 localStorage（关掉就不要再弹）");
  }
  if (!/prefers-reduced-motion/.test(siteJs)) {
    issues.push("site.js 未尊重 prefers-reduced-motion（减动效时不得自动轮播）");
  }

  // ── 四份 README 只放一条克制推荐，且必须标注 ──
  for (const file of REQUIRED_README_FILES) {
    const body = String(readmes[file] || "");
    if (!body) {
      issues.push(`缺少 ${file}`);
      continue;
    }
    if (!body.includes(SPONSOR_LINK_MARKER)) issues.push(`${file} 未包含赞助商推荐链接`);
    const isEnglish = /README\.en\.md$|\.github\/README\.md$/.test(file);
    const keyword = isEnglish ? DISCLOSURE_EN : DISCLOSURE_ZH;
    if (!body.toLowerCase().includes(keyword)) {
      issues.push(`${file} 未标注「${keyword}」（商业推荐必须披露）`);
    }
  }

  // ── 规范 §14 与版本 ──
  if (!/^## 14\. /m.test(guidelines)) issues.push("OPEN_SOURCE_GUIDELINES.md 缺少 §14 赞助与商业推荐披露");
  if (!guidelines.includes('rel="sponsored"')) issues.push('§14 未约定 rel="sponsored"');
  if (!guidelines.includes("v2.10")) issues.push("开源规范版本历史缺少 v2.10");

  return issues;
}

/** 读取仓库真实文件并校验。 */
export function checkSponsorSurface(root) {
  const read = (rel) => {
    const file = join(root, rel);
    if (!existsSync(file)) return "";
    return readFileSync(file, "utf8");
  };
  const readmes = {};
  for (const file of REQUIRED_README_FILES) readmes[file] = read(file);
  return validateSponsorTexts({
    html: read("docs/index.html"),
    siteCss: read("docs/site.css"),
    siteJs: read("docs/site.js"),
    readmes,
    guidelines: read("docs/OPEN_SOURCE_GUIDELINES.md"),
  });
}
