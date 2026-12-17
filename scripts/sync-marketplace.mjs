#!/usr/bin/env node
/**
 * 单一源 → 多 agent 平台清单 + 双语展示文档生成器（零第三方依赖，Node >= 22 ESM）。
 *
 * 源头：catalog/source.json —— 作者、社区、截图、教程、FAQ、双语描述只在这里维护；
 *       插件版本号直接取自 plugins/<name>/package.json，并与根 package.json 对齐，避免手工漂移。
 * 产物：由 source.platforms 决定，可含
 *   - marketplace.json                 （根 / ZCode 通用清单）
 *   - .claude-plugin/marketplace.json  （Claude Code 市场）
 *   - .claude-plugin/plugin.json       （Claude Code 插件元数据）
 *   - .antigravity-plugin/marketplace.json（Antigravity 市场）
 *   - 以及始终生成的两份展示文档 catalog/LISTING.md / catalog/LISTING.en.md
 *     （面向商店 / 社区帖：插件阐述 + 图文 + 教程 + FAQ + 作者与 Star 引导）
 *
 * `npm run marketplace:sync` 写盘；`npm run marketplace:check` 逐字校验产物与源一致，
 * 中英章节 / 步骤 / 截图数量不等、版本号漂移、英文版混入中文或全角标点都会失败。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// 允许测试把仓库根指到临时目录，做负向校验。
const ROOT = process.env.MAGPIE_MARKETPLACE_ROOT
  ? resolve(process.env.MAGPIE_MARKETPLACE_ROOT)
  : join(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");
const LOCALES = ["zh", "en"];

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function readJson(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) fail(`缺少文件 ${rel}`);
  return JSON.parse(readFileSync(abs, "utf8"));
}

function loadSource() {
  const src = readJson("catalog/source.json");
  const rootPkg = readJson("package.json");
  if (!src.pack || !Array.isArray(src.plugins) || src.plugins.length === 0) {
    fail("catalog/source.json 缺少 pack 或 plugins");
  }
  if (!rootPkg.version) fail("package.json 缺少 version");
  // 版本号从各插件 package.json 派生，并要求与根 package.json 一致；不一致直接失败，不静默取其一。
  const plugins = src.plugins.map((p) => {
    const pkgRel = `plugins/${p.name}/package.json`;
    const pkg = readJson(pkgRel);
    if (!pkg.version) fail(`${pkgRel} 缺少 version`);
    if (pkg.version !== rootPkg.version) {
      fail(`版本漂移：${pkgRel} 为 ${pkg.version}，package.json 为 ${rootPkg.version}`);
    }
    return { ...p, version: pkg.version };
  });
  return { src, rootPkg, plugins };
}

const { src, rootPkg, plugins } = loadSource();
const P = src.pack;
const repoUrl = P.links.repo;
const homepage = P.links.homepage;
const rootVersion = rootPkg.version;

// ── 双语结构与资源校验：中英条目数不等、关键字段缺失时直接失败 ──
function assertPair(label, pair) {
  for (const locale of LOCALES) {
    if (typeof pair?.[locale] !== "string" || !pair[locale].trim()) fail(`${label}.${locale} 不能为空`);
  }
}
function assertPairList(label, pair, expected) {
  const lens = LOCALES.map((locale) => (Array.isArray(pair?.[locale]) ? pair[locale].length : -1));
  if (lens[0] !== lens[1] || lens[0] === 0) fail(`${label} 的中英条目数必须相等且非空（zh=${lens[0]}, en=${lens[1]}）`);
  if (expected !== undefined && lens[0] !== expected) fail(`${label} 条目数应为 ${expected}，实际 ${lens[0]}`);
}

function validateSource() {
  assertPair("pack.name", P.name);
  assertPair("pack.tagline", P.tagline);
  assertPair("pack.description", P.description);
  assertPair("pack.audience", P.audience);
  assertPair("pack.license.binding", P.license.binding);
  assertPair("pack.star.message", P.star.message);
  assertPairList("pack.highlights", P.highlights);
  if (!Array.isArray(P.requirements) || P.requirements.length === 0) fail("pack.requirements 不能为空");
  for (const [i, r] of P.requirements.entries()) assertPair(`pack.requirements[${i}]`, r);
  if (!P.screenshots?.length) fail("pack.screenshots 不能为空：平台文档必须带界面截图");
  for (const [i, s] of P.screenshots.entries()) assertPair(`pack.screenshots[${i}].alt`, s.alt);
  for (const key of ["repo", "homepage", "docs", "tutorials", "faq", "changelog", "roadmap", "issues", "license"]) {
    if (!P.links?.[key]) fail(`pack.links.${key} 缺失`);
  }
  for (const key of ["name", "email", "website", "wechat", "qq", "qqGroup", "wechatOfficial", "bilibili", "x"]) {
    if (!P.author?.[key]) fail(`pack.author.${key} 缺失：平台文档必须展示完整作者与社区信息`);
  }
  assertPair("pack.license.name", P.license.name);

  for (const p of plugins) {
    assertPair(`${p.name}.displayName`, p.displayName);
    assertPair(`${p.name}.tagline`, p.tagline);
    assertPair(`${p.name}.description`, p.description);
    assertPair(`${p.name}.stats`, p.stats);
    assertPair(`${p.name}.category`, p.category);
    assertPairList(`${p.name}.features`, p.features);
    assertPairList(`${p.name}.limits`, p.limits);
    if (!p.screenshots?.length) fail(`${p.name}.screenshots 不能为空`);
    for (const [i, s] of p.screenshots.entries()) assertPair(`${p.name}.screenshots[${i}].alt`, s.alt);
    if (!p.install?.npm || !p.install?.repo) fail(`${p.name}.install 需要 npm 与 repo 两条命令`);
    if (!p.links?.readme || !p.links?.npm) fail(`${p.name}.links 缺少 readme 或 npm`);
    for (const c of p.channels || []) {
      assertPair(`${p.name}.channels[${c.id}].name`, c.name);
      assertPair(`${p.name}.channels[${c.id}].login`, c.login);
      assertPair(`${p.name}.channels[${c.id}].note`, c.note);
    }
    for (const tool of p.tools || []) assertPair(`${p.name}.tools[${tool.name}]`, tool.desc);
    for (const row of p.platformSupport || []) {
      assertPair(`${p.name}.platformSupport[${row.name}].hud`, row.hud);
      assertPair(`${p.name}.platformSupport[${row.name}].note`, row.note);
    }
  }

  assertPairList("tutorials", src.tutorials);
  for (const [i, step] of src.tutorials.zh.entries()) {
    if (typeof step.title !== "string" || typeof step.body !== "string") fail(`tutorials.zh[${i}] 结构不完整`);
    if (!Array.isArray(step.code) || step.code.length === 0) fail(`tutorials.zh[${i}] 缺少可复制命令`);
    const other = src.tutorials.en[i];
    if (typeof other.title !== "string" || typeof other.body !== "string") fail(`tutorials.en[${i}] 结构不完整`);
    if (!Array.isArray(other.code) || other.code.length === 0) fail(`tutorials.en[${i}] 缺少可复制命令`);
  }
  assertPairList("faq", src.faq);
  for (const locale of LOCALES) {
    for (const [i, item] of src.faq[locale].entries()) {
      if (typeof item.q !== "string" || !item.q.trim()) fail(`faq.${locale}[${i}].q 不能为空`);
      if (typeof item.a !== "string" || !item.a.trim()) fail(`faq.${locale}[${i}].a 不能为空`);
    }
  }
  if (!Array.isArray(src.platforms) || src.platforms.length === 0) fail("source.platforms 不能为空");
}

validateSource();

function rawUrl(file) {
  if (/^https?:\/\//.test(file)) return file;
  const m = repoUrl.match(/github\.com\/([^/]+)\/([^/]+)/);
  if (!m) return file;
  return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/main/${file.replace(/^\.\//, "")}`;
}

function repoTree(name) {
  return `${repoUrl}/tree/main/plugins/${name}`;
}

const screenshotsOf = (list) =>
  (list || []).map((s) => ({ file: s.file, url: rawUrl(s.file), alt: { zh: s.alt.zh, en: s.alt.en } }));

const packScreenshots = screenshotsOf(P.screenshots);

function packI18n() {
  return {
    zh: {
      name: P.name.zh,
      tagline: P.tagline.zh,
      description: P.description.zh,
      audience: P.audience.zh,
      highlights: [...P.highlights.zh],
      requirements: P.requirements.map((r) => r.zh),
      licenseName: P.license.name.zh,
      licenseBoundary: P.license.binding.zh,
      starMessage: P.star.message.zh,
    },
    en: {
      name: P.name.en,
      tagline: P.tagline.en,
      description: P.description.en,
      audience: P.audience.en,
      highlights: [...P.highlights.en],
      requirements: P.requirements.map((r) => r.en),
      licenseName: P.license.name.en,
      licenseBoundary: P.license.binding.en,
      starMessage: P.star.message.en,
    },
  };
}

function pluginI18n(p) {
  return {
    zh: {
      displayName: p.displayName.zh,
      tagline: p.tagline.zh,
      description: p.description.zh,
      category: p.category.zh,
      features: [...p.features.zh],
      stats: p.stats.zh,
      limits: [...p.limits.zh],
    },
    en: {
      displayName: p.displayName.en,
      tagline: p.tagline.en,
      description: p.description.en,
      category: p.category.en,
      features: [...p.features.en],
      stats: p.stats.en,
      limits: [...p.limits.en],
    },
  };
}

const channelEntries = (p) =>
  (p.channels || []).map((c) => ({
    id: c.id,
    name: { zh: c.name.zh, en: c.name.en },
    login: { zh: c.login.zh, en: c.login.en },
    note: { zh: c.note.zh, en: c.note.en },
  }));

const toolEntries = (p) =>
  (p.tools || []).map((t) => ({ name: t.name, description: { zh: t.desc.zh, en: t.desc.en } }));

const platformEntries = (p) =>
  (p.platformSupport || []).map((r) => ({
    name: r.name,
    hud: { zh: r.hud.zh, en: r.hud.en },
    note: { zh: r.note.zh, en: r.note.en },
  }));

const uniqueKeywords = (list) => [...new Set(list.filter(Boolean))];
const pluginKeywords = (p) => uniqueKeywords([p.category.id, ...(p.tags || []), p.name]);
const rootKeywords = () => uniqueKeywords(P.keywords);

function authorObject() {
  return {
    name: P.author.name,
    email: P.author.email,
    url: P.author.website,
    wechat: P.author.wechat,
    qq: P.author.qq,
    qqGroup: P.author.qqGroup,
    wechatOfficial: P.author.wechatOfficial,
    bilibili: P.author.bilibili,
    x: P.author.x,
  };
}

function ownerObject() {
  return { name: "hongmaple", displayName: P.author.name, email: P.author.email, url: P.author.website };
}

function packMeta() {
  return {
    version: rootVersion,
    homepage,
    repository: repoUrl,
    bugs: P.links.issues,
    license: P.license.label,
    licenseName: { zh: P.license.name.zh, en: P.license.name.en },
    keywords: rootKeywords(),
    i18n: packI18n(),
    screenshots: packScreenshots,
    star: { repo: P.star.repo, message: { zh: P.star.message.zh, en: P.star.message.en } },
  };
}

function pluginExtras(p) {
  const extras = {};
  if (p.channels) extras.channels = channelEntries(p);
  if (p.tools) extras.tools = toolEntries(p);
  if (p.platformSupport) extras.platformSupport = platformEntries(p);
  return extras;
}

function rootMarketplace() {
  return {
    name: P.id,
    displayName: P.name.en,
    description: P.tagline.en,
    ...packMeta(),
    author: authorObject(),
    plugins: plugins.map((p) => ({
      name: p.name,
      displayName: p.displayName.en,
      version: p.version,
      description: p.tagline.en,
      category: p.category.id,
      categoryLabel: { zh: p.category.zh, en: p.category.en },
      author: authorObject(),
      homepage,
      repository: repoTree(p.name),
      license: P.license.label,
      keywords: pluginKeywords(p),
      source: { source: "directory", path: `./plugins/${p.name}` },
      install: { ...p.install },
      i18n: pluginI18n(p),
      screenshots: screenshotsOf(p.screenshots),
      ...pluginExtras(p),
    })),
  };
}

function claudeMarketplace() {
  return {
    name: P.id,
    owner: ownerObject(),
    metadata: { description: P.tagline.en, version: rootVersion },
    description: P.tagline.en,
    ...packMeta(),
    plugins: plugins.map((p) => ({
      name: p.name,
      displayName: p.displayName.en,
      source: `./plugins/${p.name}`,
      description: p.tagline.en,
      version: p.version,
      category: p.category.id,
      categoryLabel: { zh: p.category.zh, en: p.category.en },
      author: ownerObject(),
      homepage,
      repository: repoTree(p.name),
      license: P.license.label,
      keywords: pluginKeywords(p),
      install: { ...p.install },
      i18n: pluginI18n(p),
      screenshots: screenshotsOf(p.screenshots),
      ...pluginExtras(p),
    })),
  };
}

function claudePlugin() {
  const meta = src.pluginMeta || {};
  const manifest = {
    name: P.id,
    displayName: P.name.en,
    version: rootVersion,
    description: P.tagline.en,
    author: { name: P.author.name, email: P.author.email, url: P.author.website },
    ...packMeta(),
    plugins: plugins.map((p) => ({
      name: p.name,
      displayName: p.displayName.en,
      version: p.version,
      description: p.tagline.en,
      category: p.category.id,
      source: `./plugins/${p.name}`,
      author: { name: P.author.name, email: P.author.email, url: P.author.website },
      keywords: pluginKeywords(p),
      install: { ...p.install },
      i18n: pluginI18n(p),
      screenshots: screenshotsOf(p.screenshots),
      ...pluginExtras(p),
    })),
  };
  // 可选平台专有字段沿用旧的 pluginMeta 覆盖机制，未提供时不输出空占位。
  if (meta.entrypoints) manifest.entrypoints = meta.entrypoints;
  if (meta.provides) manifest.provides = meta.provides;
  if (meta.compatibleWith) manifest.compatibleWith = meta.compatibleWith;
  return manifest;
}

function antigravityMarketplace() {
  return {
    name: P.id,
    displayName: P.name.en,
    description: P.tagline.en,
    ...packMeta(),
    owner: ownerObject(),
    author: authorObject(),
    plugins: plugins.map((p) => ({
      name: p.name,
      displayName: p.displayName.en,
      version: p.version,
      description: p.tagline.en,
      category: p.category.en,
      categoryId: p.category.id,
      source: `./plugins/${p.name}`,
      keywords: pluginKeywords(p),
      install: { ...p.install },
      i18n: pluginI18n(p),
      screenshots: screenshotsOf(p.screenshots),
      ...pluginExtras(p),
    })),
  };
}

const BUILDERS = {
  "marketplace.json": rootMarketplace,
  ".claude-plugin/marketplace.json": claudeMarketplace,
  ".claude-plugin/plugin.json": claudePlugin,
  ".antigravity-plugin/marketplace.json": antigravityMarketplace,
};

// ── 展示文档渲染 ──

function badge(label, message, color) {
  const enc = (s) => encodeURIComponent(String(s).replace(/-/g, "--").replace(/_/g, "__").replace(/ /g, "_"));
  return `https://img.shields.io/badge/${enc(label)}-${enc(message)}-${color}.svg`;
}

// LISTING 位于 catalog/ 下：仓库内相对链接需加 ../ 前缀，绝对 URL 原样保留。
function docLink(ref) {
  if (/^(https?:|mailto:|#)/i.test(ref)) return ref;
  return `../${ref.replace(/^\.\//, "")}`;
}

function escapeHtml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function gallery(images, locale) {
  if (!images.length) return [];
  const lines = ["<table>"];
  for (let i = 0; i < images.length; i += 2) {
    lines.push("  <tr>");
    for (const s of [images[i], images[i + 1]]) {
      if (!s) {
        lines.push("    <td></td>");
        continue;
      }
      const alt = s.alt[locale];
      lines.push(
        `    <td width="50%"><img src="${s.url}" alt="${escapeHtml(alt)}" width="100%"/><br/><sub>${escapeHtml(alt)}</sub></td>`
      );
    }
    lines.push("  </tr>");
  }
  lines.push("</table>", "");
  return lines;
}

const LOCALE_TEXT = {
  zh: {
    secWhat: "这是什么",
    secWhy: "为什么选它",
    secShots: "界面预览",
    secPlugins: "插件一览",
    secFacts: "关键信息",
    secTutorial: "5 分钟上手",
    secFaq: "常见问题（FAQ）",
    secCommunity: "社区 / Community",
    whoFor: "**适合谁：**",
    capabilities: "核心能力",
    scale: "规模与事实",
    install: "安装与上手命令",
    docs: "文档",
    limits: "已知限制",
    channelsTitle: "27 家渠道一览",
    toolsTitle: "10 个 MCP 工具",
    platformTitle: "平台支持",
    tableChannelId: "渠道 ID",
    tableChannel: "渠道",
    tableSignIn: "登录方式",
    tableNote: "备注",
    tableTool: "工具",
    tableEffect: "作用",
    tablePlatform: "平台",
    tableHud: "桌面 HUD",
    tableNoteShort: "说明",
    tableFact: "项目",
    tableValue: "内容",
    installNpm: "通过 magpie CLI 安装",
    installRepo: "克隆仓库后按需安装（可只装一个）",
    tutorialMore: "更完整的步骤、排障与开发者验证见",
    tutorialMoreLink: "完整使用教程",
    faqMore: "还有疑问？看 [FAQ]({faq}) 或直接提 [Issue]({issues})。",
    factPackage: "包名 / 版本",
    factPlugins: "插件",
    factLicense: "开源协议",
    factReq: "环境要求",
    factLang: "文档语言",
    factRepo: "源码仓库",
    factDocs: "在线文档",
    factTutorial: "使用教程",
    factChangelog: "更新日志",
    factRoadmap: "路线图",
    factIssues: "问题反馈",
    authorLabel: "作者",
    websiteLabel: "作者官网",
    emailLabel: "商业授权 / 联系邮箱",
    wechatOfficialLabel: "微信公众号",
    wechatLabel: "微信",
    qqLabel: "QQ",
    qqGroupLabel: "QQ 群（仅限技术交流）",
    bilibiliLabel: "B 站",
    xLabel: "X (Twitter)",
    licenseLabel: "开源协议",
    docsLabel: "文档与官网",
    issuesLabel: "问题反馈",
    changelogLabel: "更新日志",
    roadmapLabel: "路线图",
    badgeLicense: "许可",
    badgePlugins: "插件",
    badgeChannels: "AI 渠道",
    badgeNode: "Node.js",
    kv: "：",
    sp: " ",
    sep: " · ",
  },
  en: {
    secWhat: "What is this",
    secWhy: "Why pick it",
    secShots: "Screenshots",
    secPlugins: "Plugins",
    secFacts: "Key facts",
    secTutorial: "Quick start in 5 minutes",
    secFaq: "FAQ",
    secCommunity: "Community",
    whoFor: "**Who it is for:**",
    capabilities: "Core capabilities",
    scale: "Scale and facts",
    install: "Install commands",
    docs: "Docs",
    limits: "Known limitations",
    channelsTitle: "All 27 channels",
    toolsTitle: "All 10 MCP tools",
    platformTitle: "Platform support",
    tableChannelId: "Channel ID",
    tableChannel: "Channel",
    tableSignIn: "Sign-in",
    tableNote: "Notes",
    tableTool: "Tool",
    tableEffect: "What it does",
    tablePlatform: "Platform",
    tableHud: "Desktop HUD",
    tableNoteShort: "Notes",
    tableFact: "Item",
    tableValue: "Details",
    installNpm: "Install through the magpie CLI",
    installRepo: "Or clone the repo and install either plugin",
    tutorialMore: "Full steps, troubleshooting and developer checks:",
    tutorialMoreLink: "full tutorial",
    faqMore: "Still stuck? Read the [FAQ]({faq}) or open an [Issue]({issues}).",
    factPackage: "Package / version",
    factPlugins: "Plugins",
    factLicense: "License",
    factReq: "Requirements",
    factLang: "Doc languages",
    factRepo: "Source repository",
    factDocs: "Documentation site",
    factTutorial: "Tutorial",
    factChangelog: "Changelog",
    factRoadmap: "Roadmap",
    factIssues: "Issues",
    authorLabel: "Author",
    websiteLabel: "Author website",
    emailLabel: "Commercial licensing / contact email",
    wechatOfficialLabel: "WeChat Official Account",
    wechatLabel: "WeChat",
    qqLabel: "QQ",
    qqGroupLabel: "QQ group (technical discussion only)",
    bilibiliLabel: "Bilibili",
    xLabel: "X (Twitter)",
    licenseLabel: "License",
    docsLabel: "Docs and website",
    issuesLabel: "Issues",
    changelogLabel: "Changelog",
    roadmapLabel: "Roadmap",
    badgeLicense: "License",
    badgePlugins: "Plugins",
    badgeChannels: "AI Channels",
    badgeNode: "Node.js",
    kv: ":",
    sp: " ",
    sep: " · ",
  },
};

function listingDoc(locale) {
  const T = LOCALE_TEXT[locale];
  const t = (pair) => pair[locale];
  const out = [];
  const line = (...xs) => out.push(...xs);

  // ── 头部：标题、一句话价值、作者行、导航、徽章 ──
  line(`# ${t(P.name)}`, "");
  line(`> ${t(P.tagline)}`, "");
  if (locale === "zh") {
    line(
      `**作者：** ${P.author.name} · [作者官网](${P.author.website}) · 邮箱 ${P.author.email} · 微信 ${P.author.wechat} · 微信公众号「${P.author.wechatOfficial}」`,
      ""
    );
  } else {
    line(
      `**Author:** ${P.author.name} · [Website](${P.author.website}) · Email ${P.author.email} · WeChat ${P.author.wechat} · WeChat Official Account: ${P.author.wechatOfficial} (Hongfeng Tech Stack)`,
      ""
    );
  }
  const nav = locale === "zh"
    ? [
        "[English](LISTING.en.md)",
        `[在线文档](${P.links.docs})`,
        `[使用教程](${P.links.tutorials})`,
        `[常见问题](${P.links.faq})`,
        `[更新日志](${P.links.changelog})`,
        `[GitHub](${repoUrl})`,
        `[问题反馈](${P.links.issues})`,
      ]
    : [
        "[简体中文](LISTING.md)",
        `[Docs](${P.links.docs})`,
        `[Tutorials](${P.links.tutorials})`,
        `[FAQ](${P.links.faq})`,
        `[Changelog](${P.links.changelog})`,
        `[GitHub](${repoUrl})`,
        `[Issues](${P.links.issues})`,
      ];
  line(nav.join(" · "), "");
  line(`[![${T.badgeLicense}](${badge(T.badgeLicense, "Community v2.0", "10b981")})](${P.license.url})`);
  line(`[![Node.js](${badge(T.badgeNode, ">= 22", "339933")})](https://nodejs.org/)`);
  line(`[![i18n](${badge("i18n", "zh | en", "0ea5e9")})](${P.links.docs})`);
  line(`[![${T.badgePlugins}](${badge(T.badgePlugins, "2", "6366f1")})](${P.links.docs})`);
  line(`[![${T.badgeChannels}](${badge(T.badgeChannels, "27", "0ea5e9")})](${P.links.docs})`);
  line(`[![MCP Tools](${badge("MCP Tools", "10", "8b5cf6")})](${P.links.docs})`);
  line(`[![GitHub Star](${badge("GitHub Star", P.id, "f59e0b")})](${P.star.repo})`, "");

  // ── 这是什么 ──
  line(`## ${T.secWhat}`, "", t(P.description), "");
  line(`${T.whoFor} ${t(P.audience)}`, "");

  // ── 为什么选它 ──
  line(`## ${T.secWhy}`, "");
  for (const h of P.highlights[locale]) line(`- ${h}`);
  line("");

  // ── 界面预览 ──
  line(`## ${T.secShots}`, "");
  for (const x of gallery(packScreenshots, locale)) line(x);

  // ── 关键信息 ──
  line(`## ${T.secFacts}`, "");
  line(`| ${T.tableFact} | ${T.tableValue} |`, "| --- | --- |");
  line(`| ${T.factPackage} | \`${P.id}\` · v${rootVersion} |`);
  line(`| ${T.factPlugins} | ${plugins.map((p) => `\`${p.name}\` (v${p.version})`).join(" · ")} |`);
  line(`| ${T.factLicense} | [${t(P.license.name)}](${P.license.url}) — ${t(P.license.binding)} |`);
  line(`| ${T.factReq} | ${P.requirements.map((r) => t(r)).join("<br/>")} |`);
  line(`| ${T.factLang} | 简体中文 · English |`);
  line(`| ${T.factRepo} | [${repoUrl.replace(/^https?:\/\//, "")}](${repoUrl}) |`);
  line(`| ${T.factDocs} | [${homepage.replace(/^https?:\/\//, "")}](${homepage}) |`);
  line(`| ${T.factTutorial} | [TUTORIAL.md](${P.links.tutorials}) |`);
  line(`| ${T.factChangelog} | [CHANGELOG.md](${P.links.changelog}) · [ROADMAP.md](${P.links.roadmap}) |`);
  line(`| ${T.factIssues} | [${P.links.issues.replace(/^https?:\/\//, "")}](${P.links.issues}) |`, "");

  // ── 插件一览 ──
  line(`## ${T.secPlugins}`, "");
  for (const p of plugins) {
    line(`### ${t(p.displayName)} · \`${p.name}\` v${p.version}`, "");
    line(`> ${t(p.tagline)}`, "");
    line(t(p.description), "");
    line(`**${T.capabilities}**`, "");
    for (const f of p.features[locale]) line(`- ${f}`);
    line("");
    line(`**${T.scale}${T.kv}**${T.sp}${t(p.stats)}`, "");
    line(`**${T.install}${T.kv}**`, "");
    line("```bash");
    if (locale === "zh") {
      line(`# ${T.installNpm}`);
      line(p.install.npm);
      line(`# ${T.installRepo}`);
      line(p.install.repo);
    } else {
      line(`# ${T.installNpm}`);
      line(p.install.npm);
      line(`# ${T.installRepo}`);
      line(p.install.repo);
    }
    line("```", "");
    line(`**${T.docs}${T.kv}**${T.sp}[README](${docLink(p.links.readme)}) · [npm](${p.links.npm})`, "");

    if (p.channels?.length) {
      line(`#### ${T.channelsTitle}`, "");
      line(`| ${T.tableChannelId} | ${T.tableChannel} | ${T.tableSignIn} | ${T.tableNote} |`, "| --- | --- | --- | --- |");
      for (const c of p.channels) {
        line(`| \`${c.id}\` | ${t(c.name)} | ${t(c.login)} | ${t(c.note)} |`);
      }
      line("");
    }
    if (p.tools?.length) {
      line(`#### ${T.toolsTitle}`, "");
      line(`| ${T.tableTool} | ${T.tableEffect} |`, "| --- | --- |");
      for (const tool of p.tools) {
        line(`| \`${tool.name}\` | ${t(tool.desc)} |`);
      }
      line("");
    }
    if (p.platformSupport?.length) {
      line(`#### ${T.platformTitle}`, "");
      line(`| ${T.tablePlatform} | ${T.tableHud} | ${T.tableNoteShort} |`, "| --- | --- | --- |");
      for (const row of p.platformSupport) {
        line(`| ${row.name} | ${t(row.hud)} | ${t(row.note)} |`);
      }
      line("");
    }
    line(`**${T.limits}${T.kv}**`, "");
    for (const lim of p.limits[locale]) line(`- ${lim}`);
    line("");
    for (const x of gallery(screenshotsOf(p.screenshots), locale)) line(x);
  }

  // ── 教程 ──
  line(`## ${T.secTutorial}`, "");
  for (const step of src.tutorials[locale]) {
    line(`### ${step.title}`, "", step.body, "", "```bash");
    for (const cmd of step.code) line(cmd);
    line("```", "");
  }
  line(`${T.tutorialMore} [${T.tutorialMoreLink}](${P.links.tutorials})`, "");

  // ── FAQ ──
  line(`## ${T.secFaq}`, "");
  for (const item of src.faq[locale]) {
    line(`### ${item.q}`, "", item.a, "");
  }
  line(T.faqMore.replace("{faq}", P.links.faq).replace("{issues}", P.links.issues), "");

  // ── 社区 / Community ──
  line(`## ${T.secCommunity}`, "");
  line(`- **${T.licenseLabel}${T.kv}**${T.sp}[${t(P.license.name)}](${P.license.url}) — ${t(P.license.binding)}`);
  line(`- **${T.docsLabel}${T.kv}**${T.sp}[${homepage.replace(/^https?:\/\//, "")}](${homepage}) · [${T.factTutorial}](${P.links.tutorials})`);
  line(`- **${T.issuesLabel}${T.kv}**${T.sp}[${P.links.issues.replace(/^https?:\/\//, "")}](${P.links.issues})`);
  line(`- **${T.authorLabel}${T.kv}**${T.sp}${P.author.name} · [${T.websiteLabel}](${P.author.website}) · ${T.emailLabel}: ${P.author.email}`);
  line(`- **${T.wechatOfficialLabel}${T.kv}**${T.sp}${P.author.wechatOfficial} · **${T.wechatLabel}${T.kv}**${T.sp}${P.author.wechat} · **${T.qqLabel}${T.kv}**${T.sp}${P.author.qq} · **${T.qqGroupLabel}${T.kv}**${T.sp}${P.author.qqGroup}`);
  line(`- **${T.bilibiliLabel}${T.kv}**${T.sp}${P.author.bilibili} · **${T.xLabel}${T.kv}**${T.sp}${P.author.x}`);
  line(`- **${T.changelogLabel}${T.kv}**${T.sp}[CHANGELOG.md](${P.links.changelog}) · **${T.roadmapLabel}${T.kv}**${T.sp}[ROADMAP.md](${P.links.roadmap})`, "");
  line(`> ⭐ **${t(P.star.message)}**`, "");
  line(`[⭐ Star ${P.id} on GitHub](${P.star.repo})`, "");

  return out.join("\n");
}

const all = {};
for (const rel of src.platforms) {
  const build = BUILDERS[rel];
  if (!build) fail(`未知平台载体：${rel}（位于 source.platforms）`);
  all[rel] = `${JSON.stringify(build(), null, 2)}\n`;
}
all["catalog/LISTING.md"] = listingDoc("zh");
all["catalog/LISTING.en.md"] = listingDoc("en");

// ── 自检：英文展示文档不得混入中文或全角标点（作者名与微信公众号名是合法专有名词） ──
function checkEnglishListing(content) {
  // 作者名、微信公众号名与语言切换的原生语言名（简体中文）是合法专有名词，其余不得出现中文。
  const whitelist = [P.author.name, P.author.wechatOfficial, "鸿枫", "简体中文"].sort((a, b) => b.length - a.length);
  let stripped = content;
  for (const token of whitelist) stripped = stripped.split(token).join("");
  const cjk = stripped.match(/[\u3400-\u9fff\uf900-\ufaff]/u);
  if (cjk) fail(`catalog/LISTING.en.md 混入中文：${cjk[0]}`);
  const fullWidth = stripped.match(/[：，。；（）！？、」「【】]/u);
  if (fullWidth) fail(`catalog/LISTING.en.md 混入全角标点：${fullWidth[0]}`);
  const zhLength = all["catalog/LISTING.md"].split("\n").filter((l) => /^#{2,4} /.test(l)).length;
  const enLength = content.split("\n").filter((l) => /^#{2,4} /.test(l)).length;
  if (zhLength !== enLength) fail(`中英展示文档章节数不一致（zh=${zhLength}, en=${enLength}）`);
}
checkEnglishListing(all["catalog/LISTING.en.md"]);

let failed = false;
for (const [rel, content] of Object.entries(all)) {
  const abs = join(ROOT, rel);
  if (checkOnly) {
    const current = existsSync(abs) ? readFileSync(abs, "utf8") : "";
    if (current !== content) {
      console.error(`✗ ${rel} 与 catalog/source.json 不一致，请运行 npm run marketplace:sync`);
      failed = true;
    } else {
      console.log(`✓ ${rel}`);
    }
  } else {
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
    console.log(`→ ${rel}`);
  }
}

if (checkOnly) {
  if (failed) process.exit(1);
  console.log(`平台清单与双语展示文档均与源一致（${Object.keys(all).length} 个产物）`);
} else {
  console.log(`已生成 ${Object.keys(all).length} 个产物（源：catalog/source.json）`);
}
