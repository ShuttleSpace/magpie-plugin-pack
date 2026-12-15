#!/usr/bin/env node
/**
 * 把 package.json 版本与 CHANGELOG.md 同步进官网数据 docs/releases.js。
 * 零依赖：只在发版 / 文档变更时运行（npm run docs:sync），产物提交进仓库；
 * GitHub Pages 部署前也会运行一次，确保线上官网永远跟仓库发版一致。
 *
 * 用法:
 *   node scripts/sync-releases.mjs           同步写入 docs/releases.js
 *   node scripts/sync-releases.mjs --check   只检查是否需要同步（不写文件，漂移则退出码 1）
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const version = String(pkg.version || "").trim();
if (!version) {
  console.error("package.json 缺少 version");
  process.exit(1);
}

const changelogPath = join(ROOT, "CHANGELOG.md");
if (!existsSync(changelogPath)) {
  console.error("缺少 CHANGELOG.md");
  process.exit(1);
}

/** 解析 Keep a Changelog 风格的 CHANGELOG.md，忽略 [Unreleased]。 */
function parseChangelog(text) {
  const lines = String(text).replace(/\r\n?/g, "\n").split("\n");
  const entries = [];
  let current = null;
  let lang = null;

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const heading = line.match(/^##\s+\[([^\]]+)\](?:\s*[—-]\s*(\d{4}-\d{2}-\d{2}))?/);
    if (heading) {
      const ver = heading[1].trim();
      if (/^unreleased$/i.test(ver)) {
        current = null;
        lang = null;
        continue;
      }
      current = { version: ver, date: heading[2] || "", zh: [], en: [] };
      entries.push(current);
      lang = null;
      continue;
    }
    if (!current) continue;
    if (/^###\s+中文/.test(line)) { lang = "zh"; continue; }
    if (/^###\s+English/i.test(line)) { lang = "en"; continue; }
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet && lang) current[lang].push(bullet[1].trim());
  }
  return entries.filter((entry) => entry.zh.length || entry.en.length);
}

const entries = parseChangelog(readFileSync(changelogPath, "utf8"));
if (!entries.length) {
  console.error("CHANGELOG.md 未解析到任何已发布版本条目");
  process.exit(1);
}
if (!entries.some((entry) => entry.version === version)) {
  console.error(`CHANGELOG.md 缺少当前版本 ${version} 的条目，请先补充再同步官网`);
  process.exit(1);
}

const single = (value) => `'${String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const itemLines = (items) => items.map((item) => `        ${single(item)}`).join(",\n");
const latestDate = entries.find((entry) => entry.version === version)?.date || entries[0].date || "";

const changelogBlock = `changelog: [
${entries.map((entry) => `    {
      version: ${single(entry.version)},
      date: ${single(entry.date)},
${entry.version === version ? "      current: true,\n" : ""}      itemsZh: [
${itemLines(entry.zh)}
      ],
      itemsEn: [
${itemLines(entry.en)}
      ]
    }`).join(",\n")}
  ]`;

const releasesPath = join(ROOT, "docs", "releases.js");
if (!existsSync(releasesPath)) {
  console.error("缺少 docs/releases.js");
  process.exit(1);
}
let source = readFileSync(releasesPath, "utf8");

// 版本与更新日期
source = source.replace(/^(\s*version:\s*)'[^']*'/m, `$1${single(version)}`);
if (latestDate) source = source.replace(/^(\s*updated:\s*)'[^']*'/m, `$1${single(latestDate)}`);

// 更新日志区块（保留路线图 roadmap 原样）
const start = source.indexOf("  changelog: [");
if (start === -1) {
  console.error("docs/releases.js 未找到 changelog 区块");
  process.exit(1);
}
const end = source.indexOf("\n  ]", start);
if (end === -1) {
  console.error("docs/releases.js 的 changelog 区块未正确闭合");
  process.exit(1);
}
const next = `${source.slice(0, start)}  ${changelogBlock}${source.slice(end + 4)}`;

if (next === readFileSync(releasesPath, "utf8")) {
  console.log(`docs/releases.js 已是最新：v${version}，${entries.length} 个版本`);
  process.exit(0);
}
if (checkOnly) {
  console.error("docs/releases.js 与 package.json / CHANGELOG.md 不一致，请运行 npm run docs:sync");
  process.exit(1);
}
writeFileSync(releasesPath, next, "utf8");
console.log(`docs/releases.js 已同步：v${version}，${entries.length} 个版本（更新于 ${latestDate || "未标注"}）`);
