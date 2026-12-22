import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkNavCollapse, validateNavCollapse } from "./nav-gate.mjs";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

function baseTexts() {
  return {
    html: read("docs/index.html"),
    siteCss: read("docs/site.css"),
    siteJs: read("docs/site.js"),
  };
}

const has = (issues, needle) => issues.some((i) => i.includes(needle));

test("nav collapse gate passes on current worktree", () => {
  assert.deepEqual(checkNavCollapse(ROOT), []);
});

test("nav gate rejects more than five flat links in the header", () => {
  const base = baseTexts();
  assert.deepEqual(validateNavCollapse(base), []);
  // 把一个「更多」里的入口提到顶栏直链，顶栏就变成 6 个
  const extra =
    '<a href="#roadmap"><span class="nav-num">07</span><span data-i18n="navRoadmap">Roadmap</span></a>';
  const patched = base.html.replace(
    '<span class="nav-more" id="navMore">',
    `${extra}<span class="nav-more" id="navMore">`,
  );
  const issues = validateNavCollapse({ ...base, html: patched });
  assert.ok(has(issues, "超过上限"), `顶栏第 6 个直链必须被拒绝，实际：${issues.join(" | ")}`);
});

test("nav gate rejects a header without the overflow panel", () => {
  const base = baseTexts();
  // 拆掉「更多」下拉面板后，9 个章节入口就无处安放
  const patched = base.html.replace(/<div class="nav-more-panel" id="navMorePanel"[\s\S]*?<\/div>/, "");
  const issues = validateNavCollapse({ ...base, html: patched });
  assert.ok(has(issues, "navMorePanel"), `缺少下拉面板必须被拒绝，实际：${issues.join(" | ")}`);
});

test("nav gate rejects horizontal scrolling as a hiding mechanism", () => {
  const base = baseTexts();
  const issues = validateNavCollapse({
    ...base,
    siteCss: `${base.siteCss}\n.nav-links {\n  overflow-x: auto;\n}\n`,
  });
  assert.ok(has(issues, "overflow-x"), `横向滚动藏菜单必须被拒绝，实际：${issues.join(" | ")}`);
});

test("nav gate rejects a breakpoint that keeps the flat nav visible", () => {
  const base = baseTexts();
  const issues = validateNavCollapse({
    ...base,
    siteCss: base.siteCss.replace(
      /@media \(max-width: 1120px\) \{[\s\S]*?\n\}/,
      "@media (max-width: 1120px) {\n  .nav-links {\n    display: flex;\n  }\n}",
    ),
  });
  assert.ok(has(issues, "未隐藏 .nav-links"), `窄屏仍显示平铺菜单必须被拒绝，实际：${issues.join(" | ")}`);
});

test("nav gate rejects a drawer that is not cloned from #siteNav", () => {
  const base = baseTexts();
  const issues = validateNavCollapse({
    ...base,
    siteJs: base.siteJs.replace("querySelectorAll('#siteNav a')", "querySelectorAll('#navMirror a')"),
  });
  assert.ok(has(issues, "#siteNav 克隆抽屉内容"), `抽屉脱离单一数据源必须被拒绝，实际：${issues.join(" | ")}`);
});

test("nav gate rejects a hamburger that does not control the drawer", () => {
  const base = baseTexts();
  const issues = validateNavCollapse({
    ...base,
    html: base.html.replace('aria-controls="navDrawer"', 'aria-controls="navElsewhere"'),
  });
  assert.ok(has(issues, "aria-controls"), `汉堡按钮未指向抽屉必须被拒绝，实际：${issues.join(" | ")}`);
});
