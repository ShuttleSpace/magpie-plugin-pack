import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { ledgerRows, resetLedgerCache } = await import("../lib/usage/ledger.mjs");
const { tokenUsage, resetTokenCache } = await import("../lib/usage/tokens.mjs");
const { addTodo, clearDoneTodos, deleteTodo, listTodos, resetTodosCache, toggleTodo } = await import("../lib/todos.mjs");
const { healSystem, invalidateLifecycleCache, runDoctor } = await import("../lib/lifecycle.mjs");
const { createPageService } = await import("../lib/pageservice.mjs");
const { readSettings, resetSettingsCache, sanitize } = await import("../lib/settings.mjs");

function withTempEnv(fn) {
  return async () => {
    const home = mkdtempSync(join(tmpdir(), "mh-v5-"));
    const keys = [
      "MAGPIE_AGENTS_HOME",
      "MAGPIE_HUD_SETTINGS",
      "MAGPIE_HUD_CHANNEL",
      "MAGPIE_HUD_TODOS",
      "MAGPIE_USAGE_LEDGER",
      "MAGPIE_MODELS_JSON",
      "MAGPIE_PRICING_JSON",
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
    delete process.env.MAGPIE_HUD_CHANNEL;
    delete process.env.MAGPIE_HUD_TODOS;
    delete process.env.MAGPIE_USAGE_LEDGER;
    delete process.env.MAGPIE_MODELS_JSON;
    delete process.env.MAGPIE_PRICING_JSON;
    resetLedgerCache();
    resetTokenCache();
    resetTodosCache();
    resetSettingsCache();
    invalidateLifecycleCache();
    try {
      await fn(home);
    } finally {
      resetLedgerCache();
      resetTokenCache();
      resetTodosCache();
      resetSettingsCache();
      invalidateLifecycleCache();
      for (const k of keys) {
        if (saved[k] == null) delete process.env[k];
        else process.env[k] = saved[k];
      }
      rmSync(home, { recursive: true, force: true });
    }
  };
}

test("incremental ledger tail-read caches unchanged reads and appends new lines cleanly", withTempEnv(async (home) => {
  const cfgDir = join(home, ".config", "magpie");
  const cacheDir = join(home, ".cache", "magpie");
  mkdirSync(cfgDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });

  writeFileSync(join(cacheDir, "models.json"), JSON.stringify({
    openai: { models: { "gpt-5": { id: "gpt-5", cost: { input: 2, output: 8 } } } },
  }));

  const ledgerFile = join(cfgDir, "usage.jsonl");
  const now = Date.now();
  const makeLine = (idx, inTok) =>
    JSON.stringify({
      t: new Date(now - (10 - idx) * 1000).toISOString(),
      agent: "codex",
      provider: "openai",
      model: "gpt-5",
      served: "gpt-5",
      in: inTok,
      out: 500,
      cache_read: 0,
      status: 200,
    }) + "\n";

  writeFileSync(ledgerFile, makeLine(1, 1000) + makeLine(2, 2000));
  const first = ledgerRows(now - 60_000);
  assert.equal(first.rows.length, 2);
  assert.equal(first.priced, 2);

  // 再次读取未变更文件（命中零 I/O 内存索引）
  const second = ledgerRows(now - 60_000);
  assert.equal(second.rows.length, 2);
  assert.equal(second.rows[1].in, 2000);

  // 尾部追加第 3 行（增量读取字节区间）
  appendFileSync(ledgerFile, makeLine(3, 3000));
  const third = ledgerRows(now - 60_000);
  assert.equal(third.rows.length, 3);
  assert.equal(third.rows[2].in, 3000);

  const usage = tokenUsage("24h", { scope: "gateway" });
  assert.equal(usage.totals.in, 6000);
  assert.equal(usage.totals.out, 1500);
}));

test("todos store and /api/todos endpoints support add, priority sorting, toggle, delete and clear-done", withTempEnv(async () => {
  const added1 = addTodo({ text: "普通任务", priority: "normal" });
  assert.equal(added1.ok, true);
  assert.equal(added1.openCount, 1);

  const added2 = addTodo({ text: "高优紧急审批", priority: "high" });
  assert.equal(added2.ok, true);
  assert.equal(added2.openCount, 2);
  // 高优自动排在前面
  assert.equal(added2.items[0].text, "高优紧急审批");

  const toggled = toggleTodo(added2.item.id);
  assert.equal(toggled.ok, true);
  assert.equal(toggled.openCount, 1);
  // 已完成自动沉底
  assert.equal(toggled.items[toggled.items.length - 1].done, true);

  const svc = createPageService({ port: 0, engine: null });
  const port = await svc.start();
  try {
    const base = `http://127.0.0.1:${port}`;
    const listRes = await (await fetch(`${base}/api/todos`)).json();
    assert.equal(listRes.ok, true);
    assert.equal(listRes.total, 2);

    const postAdd = await (await fetch(`${base}/api/todos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "add", text: "通过 API 添加", priority: "high" }),
    })).json();
    assert.equal(postAdd.ok, true);
    assert.equal(postAdd.openCount, 2);

    const cleared = await (await fetch(`${base}/api/todos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "clear-done" }),
    })).json();
    assert.equal(cleared.ok, true);
    assert.equal(cleared.cleared, 1);

    const delOut = deleteTodo(postAdd.item.id);
    assert.equal(delOut.ok, true);
    assert.equal(listTodos().openCount, 1);
  } finally {
    await svc.stop();
  }
}));

test("/api/hud-snapshot and static assets return ETag and 304 Not Modified when unchanged", withTempEnv(async () => {
  const svc = createPageService({ port: 0, engine: null });
  const port = await svc.start();
  try {
    const base = `http://127.0.0.1:${port}`;

    // 1. 静态文件 ETag + 304
    const css1 = await fetch(`${base}/hud.css`);
    assert.equal(css1.status, 200);
    const cssTag = css1.headers.get("etag");
    assert.ok(cssTag, "hud.css 应返回 ETag");
    const css2 = await fetch(`${base}/hud.css`, { headers: { "If-None-Match": cssTag } });
    assert.equal(css2.status, 304);

    // 2. 快照接口 ETag + 304
    const snap1 = await fetch(`${base}/api/hud-snapshot?period=24h&scope=all`);
    assert.equal(snap1.status, 200);
    const snapTag = snap1.headers.get("etag");
    assert.ok(snapTag, "hud-snapshot 应返回 ETag");
    const body1 = await snap1.json();
    assert.ok(body1.todos && typeof body1.todos.openCount === "number");

    const snap2 = await fetch(`${base}/api/hud-snapshot?period=24h&scope=all`, {
      headers: { "If-None-Match": snapTag },
    });
    assert.equal(snap2.status, 304);

    // 3. 数据变化后 ETag 失效并重新返回 200
    await fetch(`${base}/api/todos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "add", text: "触发快照指纹更新" }),
    });
    const snap3 = await fetch(`${base}/api/hud-snapshot?period=24h&scope=all`, {
      headers: { "If-None-Match": snapTag },
    });
    assert.equal(snap3.status, 200);
    const body3 = await snap3.json();
    assert.equal(body3.todos.openCount, 1);
  } finally {
    await svc.stop();
  }
}));

test("runDoctor and healSystem detect and repair corrupt settings, caches, old bins and todos", withTempEnv(async (home) => {
  const agentsDir = join(home, ".magpie-agents");
  const hudDir = join(home, ".magpie-hud");
  const oldBinDir = join(agentsDir, "bin", "v0.0.1-old");
  mkdirSync(agentsDir, { recursive: true });
  mkdirSync(hudDir, { recursive: true });
  mkdirSync(oldBinDir, { recursive: true });

  // 制造 4 项可自愈故障
  writeFileSync(join(agentsDir, "hud-settings.json"), "{corrupt-json!!!");
  writeFileSync(join(agentsDir, "todos.json"), "not-valid-json");
  writeFileSync(join(hudDir, "sessions-cache.json"), "{broken");
  writeFileSync(join(oldBinDir, "dummy.bin"), "123");

  const docBefore = runDoctor({ env: process.env });
  assert.equal(docBefore.ok, false);
  assert.ok(docBefore.summary.healable >= 4, `期望至少 4 项可自愈，实际 ${docBefore.summary.healable}`);

  const healed = healSystem({ env: process.env, restartDesktop: false });
  assert.equal(healed.ok, true);
  assert.ok(healed.healedCount >= 4);
  assert.equal(existsSync(oldBinDir), false, "旧版本二进制缓存目录应被回收");
  assert.equal(readSettings().pet.skin, "cyber", "损坏设置已重置为默认值");
  assert.equal(listTodos().openCount, 0, "损坏待办文件已自愈重建");
}));

test("settings sanitize supports mecha skin and pet sleep/workChatter flags", () => {
  const clean = sanitize({
    pet: {
      skin: "mecha",
      sleep: true,
      workChatter: false,
    },
  });
  assert.equal(clean.pet.skin, "mecha");
  assert.equal(clean.pet.sleep, true);
  assert.equal(clean.pet.workChatter, false);
});
