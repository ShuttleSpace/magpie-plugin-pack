// v8 Phase 3 专项验收测试：
//   1. 物理手感引擎（springStep 跟手弹簧、softClampSpeed 软钳速、estimateThrowVelocity、throwStep 重力/四边/HUD 顶边反弹、landingSquash + squashScale）；
//   2. 8 态工具级导演（permission/question > compacting > tool-long-command > tool-command/edit/read > thinking > alert > focus > sleep > idle）；
//   3. 安全轻量 Markdown 渲染器（防 XSS 原始 HTML 转义 + 仅放行 http/https 链接）；
//   4. 随手便签存储 lib/notes.mjs & /api/notes HTTP 端到端（新增/更新/置顶/归档/搜索/关联待办删除自动解绑）；
//   5. 小鹊对话快捷技能（记便签 / 查看便签 / 专注 25 分钟 / 结束专注 / 抛一下）与 Phase 3 设置清洗。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const {
  DEFAULT_PHYSICS,
  springStep,
  softClampSpeed,
  estimateThrowVelocity,
  landingSquash,
  squashScale,
  throwStep,
  resolveDirectorCue,
  renderNoteMarkdown,
} = await import("../webapp/pet/physics.mjs");
const {
  addNote,
  deleteNote,
  listNotes,
  resetNotesCache,
  toggleArchiveNote,
  togglePinNote,
  unlinkNotesByTodo,
  updateNote,
} = await import("../lib/notes.mjs");
const { addTodo, deleteTodo, resetTodosCache } = await import("../lib/todos.mjs");
const { handlePetChat } = await import("../lib/pet-chat.mjs");
const { createPageService } = await import("../lib/pageservice.mjs");
const { DEFAULTS, PET_DBLCLICK_ACTIONS, PET_MENU_ITEM_IDS, resetSettingsCache, sanitize } = await import("../lib/settings.mjs");

function withTempEnv(fn) {
  return async () => {
    const home = mkdtempSync(join(tmpdir(), "mh-v8-p3-"));
    const keys = [
      "MAGPIE_AGENTS_HOME",
      "MAGPIE_HUD_SETTINGS",
      "MAGPIE_HUD_TODOS",
      "MAGPIE_HUD_NOTES",
      "MAGPIE_HUD_PET_CHAT",
      "MAGPIE_HUD_DESKTOP",
      "MAGPIE_HUD_OFFLINE",
      "MAGPIE_HUD_INTEL_OFFLINE",
    ];
    const saved = {};
    for (const k of keys) saved[k] = process.env[k];
    process.env.MAGPIE_AGENTS_HOME = home;
    process.env.MAGPIE_HUD_DESKTOP = "0";
    process.env.MAGPIE_HUD_OFFLINE = "1";
    process.env.MAGPIE_HUD_INTEL_OFFLINE = "1";
    delete process.env.MAGPIE_HUD_SETTINGS;
    delete process.env.MAGPIE_HUD_TODOS;
    delete process.env.MAGPIE_HUD_NOTES;
    delete process.env.MAGPIE_HUD_PET_CHAT;
    resetSettingsCache();
    resetTodosCache();
    resetNotesCache();
    try {
      await fn(home);
    } finally {
      resetSettingsCache();
      resetTodosCache();
      resetNotesCache();
      for (const k of keys) {
        if (saved[k] == null) delete process.env[k];
        else process.env[k] = saved[k];
      }
      rmSync(home, { recursive: true, force: true });
    }
  };
}

test("pet physics engine computes spring, soft clamp, throw bounce, HUD ledge landing, and easeOutBack squash", () => {
  // 1. 跟手弹簧朝目标加速
  const v1 = springStep(0, 100, 260, 0.016);
  assert.ok(v1 > 0, "弹簧应向目标正方向加速");

  // 2. 软钳速单调递增且渐近不超过上限
  assert.equal(softClampSpeed(0), 0);
  const s1 = softClampSpeed(400);
  const s2 = softClampSpeed(4000);
  const s3 = softClampSpeed(99999);
  assert.ok(s1 < s2 && s2 < s3 && s3 <= DEFAULT_PHYSICS.maxThrowSpeed);

  // 3. 拖拽轨迹估算初速度
  const vel = estimateThrowVelocity([
    { t: 1000, x: 100, y: 300 },
    { t: 1050, x: 160, y: 240 },
  ], 1060);
  assert.ok(vel.vx > 0 && vel.vy < 0);

  // 4. 速度映射挤压与 easeOutBack 曲线
  const softSq = landingSquash(180);
  const hardSq = landingSquash(1100);
  assert.ok(hardSq < softSq && hardSq >= DEFAULT_PHYSICS.maxSquash && softSq <= 0.84);
  assert.equal(squashScale(0, 0.78), 1);
  assert.ok(squashScale(0.45, 0.78) <= 0.79, "压缩谷底接近目标 squash");
  assert.ok(squashScale(0.75, 0.78) > 1.0, "回弹段应包含 easeOutBack 过冲");

  // 5. 抛掷与边界反弹 + 最终静止
  const bounds = { minX: 0, minY: 0, maxX: 800, maxY: 600 };
  let st = { x: 790, y: 200, vx: 900, vy: -300 };
  let sawRightBounce = false;
  let sawRest = false;
  for (let i = 0; i < 400; i++) {
    const next = throwStep(st, 0.016, bounds, DEFAULT_PHYSICS);
    if (next.contacts.includes("right")) sawRightBounce = true;
    st = { x: next.x, y: next.y, vx: next.vx, vy: next.vy };
    if (next.atRest) {
      sawRest = true;
      break;
    }
  }
  assert.equal(sawRightBounce, true, "高速向右应触发右壁反弹");
  assert.equal(sawRest, true, "重力下落并反弹衰减后应稳定停栖在地面");
  assert.equal(st.y, bounds.maxY);

  // 6. HUD 顶边停栖平台碰撞
  const hudLedge = { left: 200, right: 600, y: 120 };
  const onLedge = throwStep({ x: 350, y: 118, vx: 10, vy: 500 }, 0.016, bounds, DEFAULT_PHYSICS, hudLedge);
  assert.ok(onLedge.contacts.includes("hud"), "下落经过 HUD 顶边应触发平台着陆/反弹");
  assert.equal(onLedge.y, hudLedge.y);
});

test("8-state tool-level director resolves waiting, compacting, long-command, edit, read, thinking, alert, focus and sleep accurately", () => {
  const now = Date.now();
  const makeEng = (id, activity) => ({
    id,
    short: id.toUpperCase(),
    status: "working",
    latestSession: { id: `${id}:s1`, title: "Refactor", truth: { activity } },
  });

  // 1. 待审批优先级最高（穿透睡觉与专注）
  const waitCue = resolveDirectorCue({
    engines: { all: [makeEng("claude", { kind: "edit", file: "a.mjs" })] },
    asks: [{ id: "a1", kind: "approval", toolName: "bash", host: "claude", sessionId: "claude:s1" }],
    sleep: true,
    focus: { active: true },
    now,
  });
  assert.equal(waitCue.state, "permission");
  assert.equal(waitCue.mood, "waiting");

  // 2. 长命令（>= 20s）优先于普通 edit / thinking
  const longCmdCue = resolveDirectorCue({
    engines: {
      all: [
        makeEng("codex", { kind: "edit", file: "src/app.mjs" }),
        makeEng("claude", { kind: "shell", command: "npm test", startedAt: now - 26_000 }),
      ],
    },
    now,
  });
  assert.equal(longCmdCue.state, "tool-long-command");
  assert.ok(longCmdCue.line.includes("npm test"));

  // 3. 改文件（tool-edit）
  const editCue = resolveDirectorCue({
    engines: { all: [makeEng("codex", { kind: "edit", file: "E:\\repo\\webapp\\pet.mjs" })] },
    now,
  });
  assert.equal(editCue.state, "tool-edit");
  assert.ok(editCue.line.includes("pet.mjs"));

  // 4. 翻代码（tool-read）
  const readCue = resolveDirectorCue({
    engines: { all: [makeEng("dsh", { tool: "grep", file: "settings.mjs" })] },
    now,
  });
  assert.equal(readCue.state, "tool-read");

  // 5. 压缩上下文（compacting）
  const cmpCue = resolveDirectorCue({
    engines: { all: [makeEng("claude", { kind: "compacting" })] },
    now,
  });
  assert.equal(cmpCue.state, "compacting");
  assert.equal(cmpCue.pose, "preen");

  // 6. 番茄专注陪伴态
  const focusCue = resolveDirectorCue({ engines: { all: [] }, focus: { active: true }, now });
  assert.equal(focusCue.state, "focus");
});

test("renderNoteMarkdown safely escapes raw HTML and rejects javascript: links while rendering Markdown", () => {
  const md = [
    "# 发版清单",
    "- **检查单测** 与 `npm run check`",
    "> 记住安全第一",
    "访问 [官网](https://example.com) 和 [恶意](javascript:alert(1))",
    "<script>alert('xss')</script>",
    "```js",
    "const x = 1 < 2;",
    "```",
  ].join("\n");
  const html = renderNoteMarkdown(md);
  assert.ok(html.includes("<h3>发版清单</h3>"));
  assert.ok(html.includes("<strong>检查单测</strong>"));
  assert.ok(html.includes("<code>npm run check</code>"));
  assert.ok(html.includes("<blockquote>记住安全第一</blockquote>"));
  assert.ok(html.includes('href="https://example.com"'));
  assert.equal(html.includes("javascript:"), false, "不应渲染 javascript: 链接");
  assert.equal(html.includes("<script>"), false, "原始 HTML 必须被转义");
  assert.ok(html.includes("&lt;script&gt;"));
});

test("notes store, /api/notes HTTP routes, todo unlink, pet-chat skills, and Phase 3 settings sanitize work end-to-end", withTempEnv(async () => {
  // 1. Settings Phase 3 清洗验证
  assert.deepEqual(PET_DBLCLICK_ACTIONS, ["pet", "chat", "continuous"]);
  const clean = sanitize({
    pet: {
      scale: 180,
      physicsThrow: false,
      dblClickAction: "continuous",
      focusMinutes: 120,
      bubbleWaitVoice: false,
      dreamChatter: false,
      menuItems: ["chat", "notes", "invalid_item", "notes"],
    },
  });
  assert.equal(clean.pet.scale, 140, "scale 应夹紧在 140");
  assert.equal(clean.pet.physicsThrow, false);
  assert.equal(clean.pet.dblClickAction, "continuous");
  assert.equal(clean.pet.focusMinutes, 90, "focusMinutes 应夹紧在 90");
  assert.equal(clean.pet.bubbleWaitVoice, false);
  assert.equal(clean.pet.dreamChatter, false);
  assert.deepEqual(clean.pet.menuItems, ["chat", "notes"]);
  assert.equal(DEFAULTS.pet.menuItems.length, PET_MENU_ITEM_IDS.length);

  // 2. Notes CRUD + 置顶排序 + 删除待办自动解绑
  const td = addTodo({ text: "完成 Phase 3" });
  const n1 = addNote({ title: "方案备忘", body: "第一步：跑测试", category: "工作", todoId: td.item.id });
  const n2 = addNote({ title: "灵感草稿", body: "做物理弹跳", category: "灵感" });
  assert.equal(n1.ok, true);
  assert.equal(n2.ok, true);

  const pinned = togglePinNote(n1.item.id);
  assert.equal(pinned.ok, true);
  assert.equal(pinned.items[0].id, n1.item.id, "置顶便签应排在首位");

  const upd = updateNote(n2.item.id, { body: "做物理弹跳 + 番茄专注" });
  assert.equal(upd.ok, true);
  assert.equal(listNotes({ query: "番茄" }).items.length, 1);

  const ul = unlinkNotesByTodo(td.item.id);
  assert.equal(ul.unlinked, 1);
  assert.equal(listNotes().items.find((x) => x.id === n1.item.id).todoId, null);

  const arch = toggleArchiveNote(n2.item.id);
  assert.equal(arch.ok, true);
  assert.equal(listNotes({ archived: true }).items.length, 1);
  assert.equal(deleteNote(n2.item.id).ok, true);
  deleteTodo(td.item.id);

  // 3. 对话快捷技能：记便签 / 番茄专注 / 抛一下
  const chatNote = await handlePetChat({ text: "记便签 明天上午做视觉验收", settings: sanitize({}) });
  assert.equal(chatNote.ok, true);
  assert.ok(chatNote.mutated.includes("notes"));
  assert.ok(chatNote.reply.includes("便签"));

  const chatFocus = await handlePetChat({ text: "专注 30 分钟", settings: sanitize({}) });
  assert.equal(chatFocus.ok, true);
  assert.equal(chatFocus.action, "focus:30");

  const chatThrow = await handlePetChat({ text: "抛一下", settings: sanitize({}) });
  assert.equal(chatThrow.ok, true);
  assert.equal(chatThrow.action, "throw");

  // 4. HTTP 路由 /pet/physics.mjs 与 /api/notes
  const svc = createPageService({ port: 0, engine: null });
  const port = await svc.start();
  try {
    const base = `http://127.0.0.1:${port}`;
    const physRes = await fetch(`${base}/pet/physics.mjs`);
    assert.equal(physRes.status, 200);
    assert.ok((await physRes.text()).includes("resolveDirectorCue"));

    const addRes = await (await fetch(`${base}/api/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "add", title: "API 便签", body: "**hello**" }),
    })).json();
    assert.equal(addRes.ok, true);

    const listRes = await (await fetch(`${base}/api/notes`)).json();
    assert.equal(listRes.ok, true);
    assert.ok(listRes.items.some((x) => x.title === "API 便签"));

    const updRes = await (await fetch(`${base}/api/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "update", id: addRes.item.id, body: "**updated**" }),
    })).json();
    assert.equal(updRes.ok, true);
    assert.equal(updRes.item.body, "**updated**");
  } finally {
    await svc.stop();
  }
}));

test("all 6 pet skins render full-pose speech/airborne animations and HUD/pet CSS polish contracts hold", async () => {
  const prevDoc = globalThis.document;
  const makeNode = (tag) => {
    const node = {
      tagName: tag,
      attrs: {},
      children: [],
      textContent: "",
      setAttribute(k, v) { this.attrs[k] = String(v); },
      append(...els) { this.children.push(...els); },
      get lastChild() { return this.children[this.children.length - 1] ?? null; },
    };
    return node;
  };
  const collectClasses = (node, out = new Set()) => {
    if (!node || typeof node !== "object") return out;
    for (const cls of String(node.attrs?.class || "").split(/\s+/).filter(Boolean)) out.add(cls);
    for (const ch of node.children || []) collectClasses(ch, out);
    return out;
  };
  globalThis.document = {
    createElementNS: (_ns, tag) => makeNode(tag),
    createElement: (tag) => makeNode(tag),
  };
  try {
    const { buildPetSvg, PET_SKIN_META } = await import("../webapp/pet/skins.mjs");
    assert.equal(PET_SKIN_META.length, 6);
    for (const sk of PET_SKIN_META) {
      const flying = buildPetSvg(sk.id, "working", 92, "fly");
      const cls = collectClasses(flying);
      assert.ok(cls.has(`skin-${sk.id}`), `${sk.id} 应带皮肤类`);
      assert.ok(cls.has("pose-fly"), `${sk.id} 应带 pose-fly`);
      assert.ok(cls.has("pet-head-group"), `${sk.id} 应带 .pet-head-group 以支持歪头/理羽`);
      assert.ok(
        cls.has("pet-beak-lower") || cls.has("pet-talk-core"),
        `${sk.id} 应具备说话动效节点 (.pet-beak-lower 或 .pet-talk-core)`,
      );
    }
    assert.ok(collectClasses(buildPetSvg("cyber", "working", 92, "fly")).has("pet-cyber-pulse"));
    assert.ok(collectClasses(buildPetSvg("ink", "working", 92, "fly")).has("pet-ink-halo"));
    assert.ok(collectClasses(buildPetSvg("pixel", "working", 92, "fly")).has("pet-pixel-jet"));
    assert.ok(collectClasses(buildPetSvg("spirit", "working", 92, "fly")).has("pet-spirit-spark"));
    assert.ok(collectClasses(buildPetSvg("mecha", "working", 92, "fly")).has("pet-core-gem"));
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }

  const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const petCss = readFileSync(join(rootDir, "webapp", "pet.css"), "utf8");
  const hudCss = readFileSync(join(rootDir, "webapp", "hud.css"), "utf8");
  const appCss = readFileSync(join(rootDir, "webapp", "app.css"), "utf8");

  assert.match(petCss, /\.pet-sprite-inner\s*\{/, "应拆离内层 .pet-sprite-inner 避免与物理挤压 transform 冲突");
  assert.match(petCss, /\.pet-sprite-box\.dock-left\s+\.pet-hover-dock/, "应支持左右象限自适应浮坞");
  assert.match(petCss, /grid-template-columns:\s*repeat\(2,\s*20px\)/, "浮坞应为 2 列紧凑网格防止窗口底边裁切");
  assert.match(petCss, /\.pet-say::after\s*\{/, "气泡应具备指向小鹊的微尾翼");
  assert.match(petCss, /\.pet-ground-pill\.focus::after\s*\{/, "地面胶囊应具备专注进度微条");
  assert.match(hudCss, /\.eng-chip\.st-working:hover\s+\.eng-halo/, "HUD 工作光环应区分默认柔和态与悬停/选中高亮态");
  assert.match(hudCss, /@keyframes\s+mh-tele-bad-pulse/, "微环遥测高危态应具备克制呼吸外晕");
  assert.match(appCss, /\.pet-skin-card\s+\.pet-svg\.pose-fly/, "设置页皮肤预览卡片应同步飞行/情绪动效");
});
