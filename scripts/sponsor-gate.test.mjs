import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkSponsorSurface, validateSponsorTexts } from "./sponsor-gate.mjs";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

function baseTexts() {
  return {
    html: read("docs/index.html"),
    siteCss: read("docs/site.css"),
    siteJs: read("docs/site.js"),
    readmes: {
      "README.md": read("README.md"),
      "README.en.md": read("README.en.md"),
      ".github/README.md": read(".github/README.md"),
      ".github/README.zh-CN.md": read(".github/README.zh-CN.md"),
    },
    guidelines: read("docs/OPEN_SOURCE_GUIDELINES.md"),
  };
}

test("sponsor gate passes on current worktree", () => {
  assert.deepEqual(checkSponsorSurface(ROOT), []);
});

test("sponsor gate rejects a link that is not disclosed as sponsored", () => {
  const base = baseTexts();
  assert.deepEqual(validateSponsorTexts(base), []);
  const stripped = base.html.replace('rel="sponsored noopener noreferrer"', 'rel="noopener noreferrer"');
  assert.ok(
    validateSponsorTexts({ ...base, html: stripped }).some((i) => i.includes('rel="sponsored"')),
    "去掉 sponsored 属性后门禁必须失败",
  );
});

test("sponsor gate rejects a banner without dismiss control", () => {
  const base = baseTexts();
  const html = base.html.replace('id="sponsorDismiss"', 'id="sponsorClose"');
  const issues = validateSponsorTexts({ ...base, html });
  assert.ok(issues.some((i) => i.includes("sponsorDismiss")), "关闭按钮缺失必须失败");
});

test("sponsor gate rejects a banner that forgets the dismiss state", () => {
  const base = baseTexts();
  const siteJs = base.siteJs.replace(/localStorage/g, "sessionMemory");
  assert.ok(
    validateSponsorTexts({ ...base, siteJs }).some((i) => i.includes("localStorage")),
    "关闭状态未持久化必须失败",
  );
});

test("sponsor gate rejects auto-rotating banners for reduced-motion users", () => {
  const base = baseTexts();
  const siteJs = base.siteJs.replaceAll("prefers-reduced-motion", "prefers-color-scheme");
  assert.ok(
    validateSponsorTexts({ ...base, siteJs }).some((i) => i.includes("prefers-reduced-motion")),
    "未尊重减动效必须失败",
  );
});

test("sponsor gate rejects README recommendations without disclosure", () => {
  const base = baseTexts();
  const readmes = {
    ...base.readmes,
    "README.md": base.readmes["README.md"].replaceAll("（赞助链接）", ""),
  };
  assert.ok(
    validateSponsorTexts({ ...base, readmes }).some((i) => i.includes("README.md") && i.includes("赞助链接")),
    "中文 README 未标注赞助链接必须失败",
  );
  const enReadmes = {
    ...base.readmes,
    "README.en.md": base.readmes["README.en.md"].replaceAll("*(sponsored link)*", ""),
  };
  assert.ok(
    validateSponsorTexts({ ...base, readmes: enReadmes }).some((i) => i.includes("README.en.md")),
    "英文 README 未标注 sponsored link 必须失败",
  );
});

test("sponsor gate rejects a missing guidelines section", () => {
  const base = baseTexts();
  const guidelines = base.guidelines.replace(/^## 14\. [^\n]*$/m, "## 15. removed");
  assert.ok(
    validateSponsorTexts({ ...base, guidelines }).some((i) => i.includes("§14")),
    "规范删除 §14 必须失败",
  );
});
