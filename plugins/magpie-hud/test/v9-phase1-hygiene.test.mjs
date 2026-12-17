// v9 Phase 1 专项回归测试：
//   1. 废弃 orb/dock 样式清理与 hud-morph-in / hd-draft-bar 保留契约；
//   2. 10 个 MCP 工具清单与 package.json / opacity (>=0.25) / draft Schema 对齐；
//   3. diagnoseSettingsPatch 字段类型、越界、未知键与旧形态别名 misreadings 诊断；
//   4. update_hud_settings 内存草案预览（不覆写磁盘）、TTL 过期、/api/settings/draft 采纳与还原；
//   5. bar/notch 双形态渲染草案预览条（采纳 / 还原按钮回调）；
//   6. tools/check/packaging.mjs 零 DEP0190 弃用警告验证。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

const {
  DEFAULTS,
  diagnoseSettingsPatch,
  discardSettingsDraft,
  getSettingsDraft,
  proposeSettingsDraft,
  readSettings,
  resetSettingsCache,
  writeSettings,
} = await import("../lib/settings.mjs");
const { AGENTS_TOOLS } = await import("../lib/tools.mjs");
const { createPageService } = await import("../lib/pageservice.mjs");
const { buildDraftBanner, renderBarMode } = await import("../webapp/hud/mode-bar.mjs");
const { renderNotchMode } = await import("../webapp/hud/mode-notch.mjs");
const { computeAdaptiveBudget } = await import("../webapp/hud/adaptive.mjs");

function withIsolatedSettings(fn) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), "magpie-hud-v9p1-"));
    const settingsFile = join(dir, "hud-settings.json");
    const prevEnv = process.env.MAGPIE_HUD_SETTINGS;
    process.env.MAGPIE_HUD_SETTINGS = settingsFile;
    resetSettingsCache();
    discardSettingsDraft("test-setup");
    try {
      await fn({ dir, settingsFile });
    } finally {
      discardSettingsDraft("test-teardown");
      if (prevEnv === undefined) delete process.env.MAGPIE_HUD_SETTINGS;
      else process.env.MAGPIE_HUD_SETTINGS = prevEnv;
      resetSettingsCache();
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

function withMiniDom(fn) {
  return async () => {
    const saved = {
      document: globalThis.document,
      window: globalThis.window,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      getComputedStyle: globalThis.getComputedStyle,
    };

    const makeNode = (tag) => {
      const listeners = new Map();
      const attrs = new Map();
      const classes = new Set();
      const node = {
        tagName: String(tag).toUpperCase(),
        children: [],
        childNodes: [],
        dataset: {},
        style: { setProperty(k, v) { this[k] = v; } },
        parentNode: null,
        hidden: false,
        disabled: false,
        value: "",
        _text: "",
        get className() { return [...classes].join(" "); },
        set className(v) {
          classes.clear();
          for (const c of String(v || "").split(/\s+/).filter(Boolean)) classes.add(c);
        },
        classList: {
          add: (...cs) => cs.forEach((c) => classes.add(c)),
          remove: (...cs) => cs.forEach((c) => classes.delete(c)),
          toggle: (c, f) => (f === undefined ? (classes.has(c) ? (classes.delete(c), false) : (classes.add(c), true)) : (f ? classes.add(c) : classes.delete(c), f)),
          contains: (c) => classes.has(c),
        },
        get textContent() { return node._text; },
        set textContent(v) { node._text = String(v ?? ""); },
        setAttribute(k, v) {
          attrs.set(k, String(v));
          if (k === "class") node.className = v;
        },
        getAttribute(k) { return attrs.get(k) ?? null; },
        append(...items) {
          for (const it of items) {
            if (it == null || it === false) continue;
            const child = typeof it === "string" ? { tagName: "#TEXT", textContent: it, children: [], childNodes: [] } : it;
            child.parentNode = node;
            node.childNodes.push(child);
            if (child.tagName && child.tagName !== "#TEXT") node.children.push(child);
          }
        },
        replaceChildren(...items) {
          node.children = [];
          node.childNodes = [];
          node.append(...items);
        },
        addEventListener(type, handler) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(handler);
        },
        dispatchEvent(ev) {
          const list = listeners.get(ev.type) ?? [];
          for (const h of list) h(ev);
          return true;
        },
        click() {
          node.dispatchEvent({ type: "click", target: node, stopPropagation() {}, preventDefault() {} });
        },
        closest(sel) {
          let cur = node;
          while (cur) {
            if (sel.startsWith(".") && cur.classList?.contains(sel.slice(1))) return cur;
            cur = cur.parentNode;
          }
          return null;
        },
        querySelectorAll(sel) {
          const out = [];
          const match = (n) => {
            if (sel.startsWith(".")) return n.classList?.contains(sel.slice(1));
            return n.tagName === sel.toUpperCase();
          };
          const walk = (n) => {
            for (const c of n.children ?? []) {
              if (match(c)) out.push(c);
              walk(c);
            }
          };
          walk(node);
          return out;
        },
        querySelector(sel) {
          return node.querySelectorAll(sel)[0] ?? null;
        },
      };
      return node;
    };

    const docEl = makeNode("html");
    const body = makeNode("body");
    globalThis.document = {
      documentElement: docEl,
      body,
      createElement: (tag) => makeNode(tag),
      createElementNS: (_ns, tag) => makeNode(tag),
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.window = {
      innerWidth: 1440,
      innerHeight: 900,
      screen: { availWidth: 1440, availHeight: 900 },
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.requestAnimationFrame = (cb) => { cb(); return 1; };
    globalThis.getComputedStyle = () => ({});

    try {
      await fn({ makeNode });
    } finally {
      globalThis.document = saved.document;
      globalThis.window = saved.window;
      globalThis.requestAnimationFrame = saved.requestAnimationFrame;
      globalThis.getComputedStyle = saved.getComputedStyle;
    }
  };
}

test("v9 Phase 1: hud.css and app.css remove obsolete orb/dock dead styles while preserving morph & draft banner", () => {
  const hudCss = readFileSync(join(ROOT, "webapp", "hud.css"), "utf8");
  const appCss = readFileSync(join(ROOT, "webapp", "app.css"), "utf8");

  const bannedHudSelectors = [
    ".orb-stage",
    ".orb-disc",
    ".orb-node",
    ".orb-bubble",
    ".dock-shell",
    ".dock-strip",
    ".dock-quota",
    ".dock-grip",
    ".dock-eng-scroll",
    ".dock-exp-head",
  ];
  for (const sel of bannedHudSelectors) {
    assert.equal(hudCss.includes(sel), false, `hud.css 不应再残留废弃样式 ${sel}`);
  }
  assert.equal(hudCss.includes("@keyframes hud-morph-in"), true, "hud.css 应保留形态切换过渡动画 hud-morph-in");
  assert.equal(hudCss.includes(".hud-glass.is-morphing"), true, "hud.css 应保留 .hud-glass.is-morphing");
  assert.equal(hudCss.includes(".hd-draft-bar"), true, "hud.css 应包含 MCP 草案预览条样式 .hd-draft-bar");

  const bannedAppSelectors = [
    ".hp-pill.mode-dock",
    ".hp-pill.mode-orb",
    ".hp-eng.orbit",
    ".hp-orb-ring",
    ".hp-orb-core",
  ];
  for (const sel of bannedAppSelectors) {
    assert.equal(appCss.includes(sel), false, `app.css 不应再残留废弃预览样式 ${sel}`);
  }
});

test("v9 Phase 1: package.json and AGENTS_TOOLS align on 10 MCP tools, opacity>=0.25 and draft schema", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const toolNames = Object.keys(AGENTS_TOOLS);
  assert.equal(toolNames.length, 10, "AGENTS_TOOLS 应精确导出 10 个 MCP 工具");

  assert.match(pkg.description, /ten MCP tools/i);
  assert.match(pkg.magpie.summary.en, /ten MCP tools/i);
  assert.match(pkg.magpie.summary.zh, /十个 MCP 工具/);
  for (const name of toolNames) {
    assert.equal(pkg.magpie.summary.en.includes(name), true, `summary.en 缺少工具名 ${name}`);
    assert.equal(pkg.magpie.summary.zh.includes(name), true, `summary.zh 缺少工具名 ${name}`);
  }

  const schema = AGENTS_TOOLS.update_hud_settings.args.properties;
  assert.equal(schema.opacity.minimum, 0.25, "update_hud_settings.opacity 下限应对齐 lib/settings.mjs (0.25)");
  assert.equal(schema.opacity.maximum, 1);
  assert.equal(schema.draft.type, "boolean", "update_hud_settings 应暴露 draft 预览参数");
});

test("v9 Phase 1: diagnoseSettingsPatch produces precise misreadings and clamps out-of-range opacity", () => {
  const okDiag = diagnoseSettingsPatch({ opacity: 0.25, hudMode: "notch", theme: "light", privacyMode: true });
  assert.deepEqual(okDiag.misreadings, []);
  assert.deepEqual(okDiag.validPatch, { opacity: 0.25, hudMode: "notch", theme: "light", privacyMode: true });

  const mixed = diagnoseSettingsPatch(
    {
      hudMode: "orb",
      opacity: 0.1,
      theme: "neon",
      privacyMode: "yes",
      unknownKey: 123,
    },
    { allowedKeys: ["hudMode", "opacity", "theme", "privacyMode"] },
  );
  assert.equal(mixed.validPatch.hudMode, "bar", "旧别名 orb 应兼容映射为 bar");
  assert.equal(mixed.validPatch.opacity, 0.25, "过低 opacity 应钳制到 0.25");
  assert.equal("theme" in mixed.validPatch, false, "非法 theme 不应写入 validPatch");
  assert.equal("privacyMode" in mixed.validPatch, false, "非布尔 privacyMode 不应写入 validPatch");
  assert.equal("unknownKey" in mixed.validPatch, false, "未知字段不应写入 validPatch");
  assert.equal(mixed.misreadings.length, 5, "所有 5 个异常/弃用字段均应返回人类可读 misreadings");
  assert.ok(mixed.misreadings.some((m) => m.includes("deprecated") && m.includes("bar")));
  assert.ok(mixed.misreadings.some((m) => m.includes("opacity") && m.includes("0.25")));
  assert.ok(mixed.misreadings.some((m) => m.includes("theme")));
  assert.ok(mixed.misreadings.some((m) => m.includes("privacyMode")));
  assert.ok(mixed.misreadings.some((m) => m.includes("unknownKey")));
});

test(
  "v9 Phase 1: update_hud_settings supports draft preview isolation, TTL expiry, and misreadings reporting",
  withIsolatedSettings(async ({ settingsFile }) => {
    writeSettings({ hudMode: "bar", theme: "dark", opacity: 0.9 });
    const beforeDisk = readFileSync(settingsFile, "utf8");

    // 1. draft=true 仅写内存草案，绝不改磁盘文件
    const draftRes = JSON.parse(
      await AGENTS_TOOLS.update_hud_settings.execute({
        draft: true,
        hudMode: "notch",
        opacity: 0.3,
        theme: "invalid-theme",
      }),
    );
    assert.equal(draftRes.updated, false);
    assert.equal(draftRes.draft, true);
    assert.ok(draftRes.draftId);
    assert.equal(draftRes.preview.hudMode, "notch");
    assert.equal(draftRes.preview.opacity, 0.3);
    assert.equal(draftRes.settings.hudMode, "bar", "磁盘设置应仍保持 bar");
    assert.equal(readFileSync(settingsFile, "utf8"), beforeDisk, "draft=true 不应改写 hud-settings.json");
    assert.equal(draftRes.misreadings.length, 1);
    assert.match(draftRes.misreadings[0], /theme/);

    // 2. 过期检查：超过 expiresAt 自动失效
    const future = draftRes.expiresAt + 1;
    assert.equal(getSettingsDraft(future), null, "超时后草案应自动过期清空");

    // 3. 全非法字段调用不应覆盖磁盘
    const badRes = JSON.parse(
      await AGENTS_TOOLS.update_hud_settings.execute({
        theme: "purple",
        bogus: true,
      }),
    );
    assert.equal(badRes.updated, false);
    assert.equal(badRes.draft, false);
    assert.equal(badRes.misreadings.length, 2);
    assert.equal(readFileSync(settingsFile, "utf8"), beforeDisk);

    // 4. 正常写模式支持 opacity=0.25（校准后下限）
    const savedRes = JSON.parse(await AGENTS_TOOLS.update_hud_settings.execute({ opacity: 0.25 }));
    assert.equal(savedRes.updated, true);
    assert.equal(savedRes.settings.opacity, 0.25);
    assert.deepEqual(savedRes.misreadings, []);
  }),
);

test(
  "v9 Phase 1: /api/settings/draft supports propose, snapshot exposure, apply, discard and overwrite cleanup",
  withIsolatedSettings(async () => {
    writeSettings({ hudMode: "bar", opacity: 0.92, theme: "dark" });
    const svc = createPageService({ port: 0, engine: null });
    await svc.start();
    const base = `http://127.0.0.1:${svc.port}`;
    try {
      // 1. propose via HTTP
      const propRes = await fetch(`${base}/api/settings/draft`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "propose", patch: { hudMode: "notch", opacity: 0.35 } }),
      });
      assert.equal(propRes.status, 200);
      const propBody = await propRes.json();
      assert.equal(propBody.ok, true);
      assert.equal(propBody.draft.preview.hudMode, "notch");
      assert.equal(propBody.draft.preview.opacity, 0.35);
      assert.equal(readSettings().hudMode, "bar");

      // 2. hud-snapshot exposes active settingsDraft
      const snapRes = await fetch(`${base}/api/hud-snapshot?force=1`);
      assert.equal(snapRes.status, 200);
      const snap = await snapRes.json();
      assert.equal(snap.settings.hudMode, "bar");
      assert.equal(snap.settingsDraft.id, propBody.draft.id);
      assert.equal(snap.settingsDraft.preview.hudMode, "notch");

      // 3. apply persists to disk and clears draft
      const applyRes = await fetch(`${base}/api/settings/draft`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "apply" }),
      });
      const applyBody = await applyRes.json();
      assert.equal(applyBody.ok, true);
      assert.equal(applyBody.applied, true);
      assert.equal(applyBody.settings.hudMode, "notch");
      assert.equal(applyBody.settings.opacity, 0.35);
      assert.equal(readSettings().hudMode, "notch");
      assert.equal(getSettingsDraft(), null);

      // 4. propose + discard keeps saved settings untouched
      proposeSettingsDraft({ theme: "light" }, { source: "mcp" });
      assert.ok(getSettingsDraft());
      const discRes = await fetch(`${base}/api/settings/draft`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "discard" }),
      });
      const discBody = await discRes.json();
      assert.equal(discBody.ok, true);
      assert.equal(discBody.discarded, true);
      assert.equal(readSettings().theme, "dark");
      assert.equal(getSettingsDraft(), null);

      // 5. direct POST /api/settings clears any stale draft
      proposeSettingsDraft({ opacity: 0.5 }, { source: "mcp" });
      assert.ok(getSettingsDraft());
      const saveRes = await fetch(`${base}/api/settings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ opacity: 0.88 }),
      });
      assert.equal(saveRes.status, 200);
      assert.equal(getSettingsDraft(), null);
      assert.equal(readSettings().opacity, 0.88);
    } finally {
      await svc.stop();
    }
  }),
);

test(
  "v9 Phase 1: bar and notch HUD render settings draft preview banner with accept/discard actions",
  withMiniDom(async ({ makeNode }) => {
    let applied = 0;
    let discarded = 0;
    const baseCtx = {
      state: { sessions: [] },
      channel: { asks: [] },
      settings: { ...DEFAULTS, hudMode: "bar" },
      settingsDraft: {
        id: "draft_test01",
        changedKeys: ["theme", "opacity"],
        preview: { ...DEFAULTS, theme: "light", opacity: 0.4 },
      },
      engines: { shown: [], all: [] },
      providers: [],
      tokens: { totals: { total: 0 } },
      budget: computeAdaptiveBudget(1440, 900),
      expanded: false,
      selectedEngine: null,
      contextMenu: null,
      onToggleExpand() {},
      onSelectEngine() {},
      onLaunchEngine() {},
      onDrag() {},
      onSwitchMode() {},
      onApplySettingsDraft() { applied += 1; },
      onDiscardSettingsDraft() { discarded += 1; },
    };

    const banner = buildDraftBanner(baseCtx);
    assert.ok(banner, "存在 settingsDraft 时应构建草案条");
    const btns = banner.querySelectorAll(".hd-draft-btn");
    assert.equal(btns.length, 2);
    btns[0].click();
    btns[1].click();
    assert.equal(applied, 1);
    assert.equal(discarded, 1);

    const barRoot = makeNode("div");
    renderBarMode(barRoot, baseCtx);
    assert.ok(barRoot.querySelector(".hd-draft-bar"), "bar 模式应渲染 .hd-draft-bar");

    const notchRoot = makeNode("div");
    renderNotchMode(notchRoot, { ...baseCtx, settings: { ...DEFAULTS, hudMode: "notch" } });
    assert.ok(notchRoot.querySelector(".hd-draft-bar"), "notch 模式应渲染 .hd-draft-bar");
  }),
);

test("v9 Phase 1: tools/check/packaging.mjs passes with zero DEP0190 deprecation warnings", () => {
  const script = join(ROOT, "tools", "check", "packaging.mjs");
  assert.equal(existsSync(script), true);
  const res = spawnSync(process.execPath, [script], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.equal(res.status, 0, `packaging.mjs 失败: ${res.stderr || res.stdout}`);
  assert.equal(/DEP0190/i.test(res.stderr || ""), false, `packaging.mjs 不应再触发 DEP0190 警告:\n${res.stderr}`);
  assert.match(res.stdout, /发布包检查通过/);
});
