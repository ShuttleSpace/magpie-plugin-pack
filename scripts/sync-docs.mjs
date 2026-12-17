#!/usr/bin/env node
/**
 * 把仓库根目录的 Markdown 文档同步为官网可离线预览的数据文件 docs/docs-data.js。
 * 零依赖、无构建步骤：只在文档内容变更时手动运行 `npm run docs:sync`，产物提交进仓库。
 * scripts/site-check.mjs 会校验产物与源文件逐字一致，防止官网与仓库文档漂移。
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");

const DOCS = [
  { key: "tutorial", titleZh: "使用教程", titleEn: "Tutorial", file: "TUTORIAL.md", tag: "GUIDE" },
  { key: "faq", titleZh: "常见问题", titleEn: "FAQ", file: "FAQ.md", tag: "HELP" },
  { key: "readme", titleZh: "README · 中文", titleEn: "README · 中文", file: "README.md", tag: "README" },
  { key: "readme-en", titleZh: "README · English", titleEn: "README · English", file: "README.en.md", tag: "README" },
  { key: "roadmap", titleZh: "更新路线图", titleEn: "Roadmap", file: "ROADMAP.md", tag: "PLAN" },
  { key: "changelog", titleZh: "版本更新说明", titleEn: "Changelog", file: "CHANGELOG.md", tag: "LOG" },
  { key: "contributing", titleZh: "贡献指南 · 中文", titleEn: "Contributing · 中文", file: "CONTRIBUTING.zh-CN.md", tag: "GUIDE" },
  { key: "contributing-en", titleZh: "Contributing · English", titleEn: "Contributing · English", file: "CONTRIBUTING.md", tag: "GUIDE" },
  { key: "guidelines", titleZh: "开源规范", titleEn: "Open Source Guidelines", file: "docs/OPEN_SOURCE_GUIDELINES.md", tag: "SPEC" },
  { key: "license", titleZh: "开源协议", titleEn: "License", file: "LICENSE", tag: "LEGAL" },
  { key: "hud-readme", titleZh: "magpie-hud · 插件说明", titleEn: "magpie-hud · Plugin README", file: "plugins/magpie-hud/README.md", tag: "PLUGIN" },
  { key: "nest-readme", titleZh: "magpie-nest · 插件说明", titleEn: "magpie-nest · Plugin README", file: "plugins/magpie-nest/README.md", tag: "PLUGIN" },
];

const REPO = "https://github.com/hongmaple0820/magpie-plugin-pack/blob/main/";

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const files = {};
const meta = DOCS.map((doc) => {
  files[doc.key] = readFileSync(join(ROOT, doc.file), "utf8").replace(/\r\n/g, "\n");
  return {
    key: doc.key,
    titleZh: doc.titleZh,
    titleEn: doc.titleEn,
    tag: doc.tag,
    source: `${REPO}${doc.file}`,
    sourcePath: doc.file,
  };
});

// updated 取 CHANGELOG.md 最新已发布版本日期（而非运行当天），保证产物可复现、门禁不会因跨天误报。
function latestReleaseDate() {
  const changelogPath = join(ROOT, "CHANGELOG.md");
  if (!existsSync(changelogPath)) return "";
  const text = readFileSync(changelogPath, "utf8");
  const match = text.match(/^##\s+\[(?!Unreleased)([^\]]+)\]\s*[—-]\s*(\d{4}-\d{2}-\d{2})/m);
  return match ? match[2] : "";
}

const payload = {
  version: pkg.version,
  updated: latestReleaseDate(),
  meta,
  files,
};

// JSON.stringify 不转义 '<'，而生成物是 <script> 内联脚本：把 '<' 转成 \u003c 防止 </script> 提前闭合。
const json = JSON.stringify(payload, null, 2).replace(/</g, "\\u003c");
const out = `// 由 scripts/sync-docs.mjs 从仓库 Markdown 生成，请勿手工编辑。\n// 运行 npm run docs:sync 同步；site-check 会逐字校验源文件一致性。\nwindow.MAGPIE_DOCS = ${json};\n`;
const target = join(ROOT, "docs", "docs-data.js");
if (checkOnly) {
  const current = existsSync(target) ? readFileSync(target, "utf8").replace(/\r\n/g, "\n") : "";
  if (current !== out) {
    console.error("docs/docs-data.js 与仓库 Markdown 不一致，请运行 npm run docs:sync");
    process.exit(1);
  }
  console.log(`docs/docs-data.js 已是最新：${meta.length} 篇文档，版本 ${pkg.version}`);
  process.exit(0);
}
writeFileSync(target, out, "utf8");
console.log(`docs/docs-data.js 已同步：${meta.length} 篇文档，版本 ${pkg.version}`);
