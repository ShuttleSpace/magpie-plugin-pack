#!/usr/bin/env node
/**
 * 刷新 docs/stats-snapshot.js（仓库统计的离线快照）。
 * 有 GITHUB_TOKEN 时用已授权请求；无 token 时走 GitHub 公开 API，受 60 次/小时限流。
 * 请求失败或限流时保留现有快照并正常退出，绝不阻塞发版与站点部署。
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TARGET = join(ROOT, "docs", "stats-snapshot.js");
const API = "https://api.github.com/repos/hongmaple0820/magpie-plugin-pack";

const headers = {
  Accept: "application/vnd.github+json",
  "User-Agent": "magpie-plugin-pack-docs",
};
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

try {
  const res = await fetch(API, { headers });
  if (!res.ok) {
    console.log(`GitHub API 返回 ${res.status}，保留现有统计快照`);
    process.exit(0);
  }
  const repo = await res.json();
  const snapshot = {
    updated: new Date().toISOString().slice(0, 10),
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    watchers: repo.subscribers_count,
    issues: repo.open_issues_count,
  };
  const out = `// 仓库统计的离线快照：GitHub 公开 API 限流 / 离线时用于展示，仍保留 GitHub 静态入口。\n// 更新：GITHUB_TOKEN=<token> npm run stats:sync（无 token 时受 60 次/小时限流约束）。\nwindow.MAGPIE_STATS_SNAPSHOT = ${JSON.stringify(snapshot, null, 2)};\n`;
  if (existsSync(TARGET) && readFileSync(TARGET, "utf8") === out) {
    console.log("统计快照已是最新");
  } else {
    writeFileSync(TARGET, out, "utf8");
    console.log(`统计快照已更新：${snapshot.updated} · ${snapshot.stars} stars / ${snapshot.forks} forks`);
  }
} catch (err) {
  console.log(`统计快照更新跳过（${err && err.message ? err.message : err}），保留现有快照`);
}
