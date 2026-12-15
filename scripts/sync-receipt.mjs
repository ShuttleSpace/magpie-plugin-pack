#!/usr/bin/env node
/**
 * 把主项目（plugins/magpie-hud/webapp/shared）里的 3D 热敏小票模块逐字同步到官网 docs/receipt/。
 * 官网直接复用主项目的 receipt-webgl.mjs + receipt3d.mjs 及依赖闭包，
 * 保证官网上的小票外观、物理手感、交互与主项目完全一致；本脚本只做复制，不改一行代码。
 *
 * 用法:
 *   node scripts/sync-receipt.mjs           同步写入 docs/receipt/
 *   node scripts/sync-receipt.mjs --check   只校验是否与主项目一致（漂移则退出码 1）
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");

// receipt-webgl.mjs 的完整依赖闭包（含 components → icons / format / api、sound）
const FILES = [
  "receipt-webgl.mjs",
  "receipt3d.mjs",
  "components.mjs",
  "format.mjs",
  "icons.mjs",
  "api.mjs",
  "sound.mjs",
];

const srcDir = join(ROOT, "plugins", "magpie-hud", "webapp", "shared");
const dstDir = join(ROOT, "docs", "receipt");

let changed = 0;
for (const name of FILES) {
  const src = join(srcDir, name);
  const dst = join(dstDir, name);
  if (!existsSync(src)) {
    console.error(`缺少主项目模块：plugins/magpie-hud/webapp/shared/${name}`);
    process.exit(1);
  }
  const content = readFileSync(src);
  if (checkOnly) {
    if (!existsSync(dst) || !readFileSync(dst).equals(content)) {
      console.error(`docs/receipt/${name} 与主项目不一致，请运行 npm run docs:sync`);
      process.exit(1);
    }
  } else {
    if (!existsSync(dstDir)) mkdirSync(dstDir, { recursive: true });
    if (!existsSync(dst) || !readFileSync(dst).equals(content)) {
      writeFileSync(dst, content);
      changed += 1;
    }
  }
}

if (checkOnly) {
  console.log(`docs/receipt/ 与主项目逐字一致：${FILES.length} 个模块`);
} else {
  console.log(changed ? `docs/receipt/ 已同步：${changed}/${FILES.length} 个模块更新` : `docs/receipt/ 已是最新：${FILES.length} 个模块`);
}
