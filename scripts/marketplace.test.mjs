// 平台说明文档（Agent 市场清单 + 双语 LISTING）门禁，零第三方依赖，node --test。
// 覆盖：
//   - 四个平台清单 / 双语 LISTING 与 catalog/source.json 逐字一致
//   - 清单包含版本、双语字段、截图、作者信息、Star、去重关键词
//   - 中英 LISTING 结构一致，英文版无中文与全角标点
//   - 版本升级后未重新生成会被 --check 拦下；重新 sync 后通过（防止清单过期漂移）
//   - 中英条目数不等、英文混入中文时失败（负向）
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(ROOT, "scripts/sync-marketplace.mjs");
const MANIFESTS = [
  "marketplace.json",
  ".claude-plugin/marketplace.json",
  ".claude-plugin/plugin.json",
  ".antigravity-plugin/marketplace.json",
];
const read = (rel, base = ROOT) => readFileSync(join(base, rel), "utf8");
const readJson = (rel, base = ROOT) => JSON.parse(read(rel, base));

function run(script, args, { root = ROOT } = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, MAGPIE_MARKETPLACE_ROOT: root },
  });
}

function makeTempRoot() {
  const dir = mkdtempSync(join(tmpdir(), "magpie-marketplace-"));
  const files = [
    "package.json",
    "plugins/magpie-nest/package.json",
    "plugins/magpie-hud/package.json",
    "catalog/source.json",
    "catalog/LISTING.md",
    "catalog/LISTING.en.md",
    ...MANIFESTS,
  ];
  for (const rel of files) {
    const dst = join(dir, rel);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(join(ROOT, rel), dst);
  }
  return dir;
}

test("平台清单与双语展示文档与单一源一致（marketplace:check）", () => {
  const res = run(SCRIPT, ["--check"]);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /6 个产物/);
});

test("四个平台清单都包含版本、双语、截图、作者、Star 与去重关键词", () => {
  const pkg = readJson("package.json");
  const source = readJson("catalog/source.json");
  for (const rel of MANIFESTS) {
    const manifest = readJson(rel);
    assert.equal(manifest.version, pkg.version, `${rel} 版本应等于 package.json`);
    assert.ok(manifest.i18n.zh.description && manifest.i18n.en.description, `${rel} 缺少双语描述`);
    assert.ok(manifest.screenshots.length >= 3, `${rel} 缺少截图`);
    for (const shot of manifest.screenshots) {
      assert.match(shot.url, /^https:\/\/raw\.githubusercontent\.com\//);
      assert.ok(shot.alt.zh && shot.alt.en, `${rel} 截图缺少双语 alt`);
    }
    assert.equal(manifest.keywords.length, new Set(manifest.keywords).size, `${rel} 关键词重复`);
    assert.equal(manifest.star.repo, source.pack.star.repo, `${rel} 缺少 Star 引导`);
    const author = manifest.author || manifest.owner;
    assert.ok(author.email && (author.url || author.website), `${rel} 缺少作者邮箱或官网`);
    assert.equal(manifest.plugins.length, 2, `${rel} 应含两个插件`);
    for (const plugin of manifest.plugins) {
      assert.equal(plugin.version, pkg.version, `${rel} 插件版本应等于 package.json`);
      assert.equal(plugin.keywords.length, new Set(plugin.keywords).size, `${rel} 插件关键词重复`);
      assert.ok(plugin.screenshots.length >= 1, `${rel} 插件缺少截图`);
      assert.equal(plugin.i18n.zh.features.length, plugin.i18n.en.features.length, `${rel} 插件能力中英数量不一致`);
      assert.ok(plugin.i18n.zh.features.length >= 4, `${rel} 插件能力过少`);
    }
  }
});

test("中文 / 英文 LISTING 结构一致且英文版不混入中文与全角标点", () => {
  const zhDoc = read("catalog/LISTING.md");
  const enDoc = read("catalog/LISTING.en.md");
  const source = readJson("catalog/source.json");
  const nest = source.plugins.find((p) => p.name === "magpie-nest");
  const hud = source.plugins.find((p) => p.name === "magpie-hud");
  assert.ok(zhDoc.includes("## 社区 / Community"));
  assert.ok(enDoc.includes("## Community"));
  for (const doc of [zhDoc, enDoc]) {
    assert.ok(doc.includes(source.pack.author.website), "缺少作者官网");
    assert.ok(doc.includes(source.pack.star.repo), "缺少 Star 链接");
    assert.ok(doc.includes("magpie plugin add magpie-nest") && doc.includes("magpie plugin add magpie-hud"));
    assert.ok(doc.includes("node scripts/magpie-pack.mjs update --check-only"));
    assert.ok(doc.includes("node scripts/magpie-pack.mjs uninstall --dry-run"));
    assert.ok(doc.includes("catalog/source.json"), "缺少同步维护说明");
    for (const c of nest.channels) assert.ok(doc.includes(c.id), `缺少渠道 ${c.id}`);
    for (const tool of hud.tools) assert.ok(doc.includes(tool.name), `缺少 MCP 工具 ${tool.name}`);
  }
  const counts = (doc) => ({
    headings: (doc.match(/^#{2,4} /gm) || []).length,
    fences: (doc.match(/^```/gm) || []).length,
    images: (doc.match(/<img /g) || []).length,
    faq: source.faq.zh.length,
  });
  assert.deepEqual(counts(zhDoc), counts(enDoc), "中英 LISTING 结构数量不一致");
  let stripped = enDoc;
  for (const token of [source.pack.author.name, source.pack.author.wechatOfficial, "鸿枫", "简体中文"].sort((a, b) => b.length - a.length)) {
    stripped = stripped.split(token).join("");
  }
  assert.equal(/[\u3400-\u9fff\uf900-\ufaff]/u.test(stripped), false, "英文版混入中文");
  assert.equal(/[：，。；（）！？、」「【】]/u.test(stripped), false, "英文版混入全角标点");
});

test("版本升级未同步 / 同步后可过；中英条目不等或英文混入中文会失败（负向）", () => {
  const dir = makeTempRoot();
  try {
    assert.equal(run(SCRIPT, ["--check"], { root: dir }).status, 0, "初始临时副本应通过");

    // 1) 只改版本号不重新生成：--check 必须失败（防漂移）。
    for (const rel of ["package.json", "plugins/magpie-nest/package.json", "plugins/magpie-hud/package.json"]) {
      const pkg = readJson(rel, dir);
      pkg.version = "9.9.9";
      writeFileSync(join(dir, rel), `${JSON.stringify(pkg, null, 2)}\n`);
    }
    const stale = run(SCRIPT, ["--check"], { root: dir });
    assert.notEqual(stale.status, 0, "版本已升级但清单未更新时 --check 应失败");

    // 重新 sync 后通过，且产物版本同步到 9.9.9。
    const synced = run(SCRIPT, [], { root: dir });
    assert.equal(synced.status, 0, synced.stderr);
    assert.equal(run(SCRIPT, ["--check"], { root: dir }).status, 0);
    const manifest = readJson("marketplace.json", dir);
    assert.equal(manifest.version, "9.9.9");
    assert.ok(read("catalog/LISTING.en.md", dir).includes("v9.9.9"));

    // 2) 英文 LISTING 混入中文：--check 必须失败。
    writeFileSync(join(dir, "catalog/LISTING.en.md"), `${read("catalog/LISTING.en.md", dir)}\n中文泄漏\n`);
    const leaked = run(SCRIPT, ["--check"], { root: dir });
    assert.notEqual(leaked.status, 0, "英文文档混入中文应失败");
    cpSync(join(ROOT, "catalog/LISTING.en.md"), join(dir, "catalog/LISTING.en.md"));

    // 3) 中英 FAQ 条目数不等：生成器必须拒绝。
    const src = readJson("catalog/source.json", dir);
    src.faq.zh.pop();
    writeFileSync(join(dir, "catalog/source.json"), `${JSON.stringify(src, null, 2)}\n`);
    const mismatch = run(SCRIPT, ["--check"], { root: dir });
    assert.notEqual(mismatch.status, 0, "中英 FAQ 条目数不等应失败");
    assert.match(mismatch.stderr, /条目数/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
