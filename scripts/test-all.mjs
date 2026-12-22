/**
 * 跨平台遍历 plugins/* 跑每个插件的 npm test，并执行仓库级门禁：
 *   - scripts/site-check.mjs       官网与开源规范一致性（§9）
 *   - scripts/magpie-pack.test.mjs 交互式 CLI 体验门禁（§10）
 * 用法: node scripts/test-all.mjs   （Windows / macOS / Linux 均可）
 * 不依赖任何 npm 包；插件目录只需有 package.json 且声明了 test 脚本。
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pluginsDir = join(root, "plugins");

let failed = 0;

// ── 仓库级门禁 ──
const rootChecks = [
  { label: "site-check (releases/guides · i18n · DOM · 平台文档 · 规范 §9/§11)", cmd: "node scripts/site-check.mjs" },
  { label: "marketplace docs (平台清单 · 双语 LISTING · 截图 · 版本同步)", cmd: "node --test scripts/marketplace.test.mjs" },
  { label: "release + dual-deploy (CI-First · 双托管部署 · Secrets)", cmd: "node --test --test-reporter=spec scripts/release.test.mjs scripts/deploy-site.test.mjs scripts/setup-secrets.test.mjs scripts/dual-deploy-gate.test.mjs" },
  { label: "sponsorship disclosure (§14 · 赞助章节 · 可关闭横幅 · rel=sponsored)", cmd: "node --test --test-reporter=spec scripts/sponsor-gate.test.mjs" },
  { label: "header nav collapse (≤5 直链 · 「更多」下拉 · 窄屏抽屉 · 禁止横向滚动藏菜单)", cmd: "node --test --test-reporter=spec scripts/nav-gate.test.mjs" },
  { label: "magpie-pack CLI (品牌横幅 · 非 TTY JSON · 卸载确认 · §10)", cmd: "node --test scripts/magpie-pack.test.mjs" },
  { label: "standalone PC installer builder (Windows/macOS/Linux)", cmd: "node --test scripts/build-standalone.test.mjs" },
];
for (const item of rootChecks) {
  console.log(`\n==> ${item.label}`);
  const run = spawnSync(item.cmd, { cwd: root, stdio: "inherit", shell: true });
  if (run.status !== 0) failed += 1;
}

// ── 插件测试 ──
const dirs = readdirSync(pluginsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => join(pluginsDir, entry.name))
  .filter((dir) => existsSync(join(dir, "package.json")));

if (dirs.length === 0) {
  console.error("plugins/ 下没有含 package.json 的插件目录");
  process.exit(1);
}

for (const dir of dirs) {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const name = pkg.name || dir.split(/[\\/]/).pop();
  if (!pkg.scripts || !pkg.scripts.test) {
    console.log(`==> ${name}: 跳过（没有 test 脚本）`);
    continue;
  }
  console.log(`\n==> ${name}`);
  // shell:true 让 Windows 下也能解析 npm.cmd；命令是固定字符串，无注入风险。
  const run = spawnSync("npm test", { cwd: dir, stdio: "inherit", shell: true });
  if (run.status !== 0) failed += 1;
}

if (failed > 0) {
  console.error(`\n${failed} 个测试组失败`);
  process.exit(1);
}
console.log("\n全部测试通过");
