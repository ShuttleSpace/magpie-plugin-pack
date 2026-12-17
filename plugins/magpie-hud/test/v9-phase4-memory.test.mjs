import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MEMORY_MAX_CHARS,
  MEMORY_MAX_ITEMS,
  buildBm25Index,
  recallLocalMemory,
  searchBm25,
  searchNotesBm25,
  tokenize,
} from "../lib/memory/bm25.mjs";
import { DEFAULT_BUDGET_BUCKETS, createBudgetGovernor } from "../lib/budget-governor.mjs";
import { addNote, listNotes, resetNotesCache } from "../lib/notes.mjs";
import { addTodo, resetTodosCache } from "../lib/todos.mjs";
import { handlePetChat } from "../lib/pet-chat.mjs";
import { getCachedResetRadar, getIntelSnapshot, resetIntelCache } from "../lib/intel/index.mjs";
import { DEFAULTS, mergeSettingsPatch, sanitize } from "../lib/settings.mjs";
import { createPageService } from "../lib/pageservice.mjs";
import { dispatchAlert, isAgentEventMuted } from "../webapp/shared/notify-center.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

function makeIsoEnv() {
  const dir = mkdtempSync(join(tmpdir(), "magpie-v9-p4-"));
  const env = {
    ...process.env,
    HOME: dir,
    USERPROFILE: dir,
    MAGPIE_HUD_NOTES: join(dir, "pet-notes.json"),
    MAGPIE_HUD_TODOS: join(dir, "todos.json"),
    MAGPIE_HUD_PET_CHAT: join(dir, "pet-chat.json"),
    MAGPIE_HUD_OFFLINE: "1",
  };
  return {
    dir,
    env,
    cleanup() {
      resetNotesCache();
      resetTodosCache();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("v9 Phase 4: tokenize handles Han bigrams, code/English identifiers, and stop words", () => {
  const zh = tokenize("如何排查 WebView2 鼠标穿透租约与休眠恢复？");
  assert.ok(zh.includes("webview2"));
  assert.ok(zh.includes("鼠标"));
  assert.ok(zh.includes("穿透"));
  assert.ok(zh.includes("租约"));
  assert.ok(zh.includes("休眠"));
  assert.ok(!zh.includes("的"));

  const code = tokenize("budget_governor.mjs handlePetChat the and");
  assert.ok(code.includes("budget"));
  assert.ok(code.includes("governor"));
  assert.ok(code.includes("handle"));
  assert.ok(code.includes("pet"));
  assert.ok(code.includes("chat"));
  assert.ok(!code.includes("the"));
  assert.ok(!code.includes("and"));
});

test("v9 Phase 4: 1,000 mixed CJK+EN notes BM25 recall meets P95 < 10ms with WeakMap cache", () => {
  const topics = [
    ["Rust 鼠标穿透租约", "MouseLease 1500ms TTL 与 Alt+Shift 逃生机制"],
    ["Ed25519 升级验签", "node:crypto stableStringify manifest signature rollback"],
    ["审批命令安全围栏", "normalizeForDeny 还原 IFS 续行与引号拼字混淆"],
    ["多源重置雷达", "AIHOT 与 Si Reset 交叉核验 Claude Codex 额度重置"],
    ["桌面便签自动保存", "Markdown 渲染与 600ms debounce 原子落盘"],
  ];
  const notes = [];
  for (let i = 0; i < 1000; i++) {
    const [t, b] = topics[i % topics.length];
    notes.push({
      id: `nt_${i}`,
      title: i === 777 ? "核心发布：BM25 中英混合记忆召回基准" : `${t} 归档记录 #${i}`,
      category: i % 3 === 0 ? "架构" : "日常",
      body: i === 777
        ? "专门用于验证 WeakMap 倒排索引与 Han bigram 在 1000 篇混合便签下的 P95 召回耗时。"
        : `${b}；附带批次编号 batch_${i} 与上下文摘要。`,
      pinned: i === 777,
      archived: false,
      updatedAt: Date.now() - i * 1000,
    });
  }

  // 预热一次构建 WeakMap 缓存后测量 25 次查询 P95
  const warm = searchNotesBm25(notes, "BM25 记忆召回 WeakMap", { limit: 10 });
  assert.equal(warm[0]?.item?.id, "nt_777");

  const queries = [
    "BM25 记忆召回 WeakMap",
    "MouseLease 穿透租约",
    "Ed25519 signature rollback",
    "normalizeForDeny 混淆",
    "Claude Codex 重置雷达",
  ];
  const latencies = [];
  for (let i = 0; i < 25; i++) {
    const q = queries[i % queries.length];
    const t0 = performance.now();
    const res = searchNotesBm25(notes, q, { limit: 5 });
    latencies.push(performance.now() - t0);
    assert.ok(res.length > 0);
  }
  latencies.sort((a, b) => a - b);
  const p95 = latencies[Math.floor(latencies.length * 0.95)];
  assert.ok(p95 < 10, `expected 1000-note BM25 recall P95 < 10ms, got ${p95.toFixed(2)}ms`);
});

test("v9 Phase 4: recallLocalMemory unifies notes, todos, chat, sessions under MAX_ITEMS=5 & MAX_CHARS=1600", () => {
  const notes = [
    { id: "n1", title: "发版检查清单", body: "执行 npm test 和 cargo test --release", pinned: true, archived: false },
    { id: "n2", title: "普通发版记录", body: "执行发版检查清单，包含超长补充说明：" + "详细内容".repeat(200), pinned: false, archived: false },
  ];
  const todos = [
    { id: "t1", text: "完成 v9 发版检查与烟测", priority: "high", done: false },
    { id: "t2", text: "完成旧版发版归档", priority: "normal", done: true },
  ];
  const chatHistory = [
    { id: "u1", role: "user", content: "上次发版检查有哪些步骤？", ts: 1000 },
  ];
  const sessions = [
    { id: "s1", client: "codex", state: "running", title: "magpie-hud v9 发版流水线修复", folder: "magpie-hud" },
  ];

  const out = recallLocalMemory({
    query: "发版检查",
    notes,
    todos,
    chatHistory,
    sessions,
    maxItems: MEMORY_MAX_ITEMS,
    maxChars: MEMORY_MAX_CHARS,
  });

  assert.ok(out.items.length >= 3 && out.items.length <= MEMORY_MAX_ITEMS);
  assert.ok(out.totalChars <= MEMORY_MAX_CHARS);
  assert.ok(out.promptContext.length <= MEMORY_MAX_CHARS);
  const kinds = new Set(out.items.map((x) => x.kind));
  assert.ok(kinds.has("note"));
  assert.ok(kinds.has("todo"));
  // 置顶且标题命中的 n1 得分应高于普通未置顶 n2
  const n1 = out.items.find((x) => x.id === "n1");
  const n2 = out.items.find((x) => x.id === "n2");
  assert.ok(n1 && n2 && n1.score > n2.score);
  // 未完成高优待办 t1 得分应高于已完成待办 t2
  const t1 = out.items.find((x) => x.id === "t1");
  const t2 = out.items.find((x) => x.id === "t2");
  if (t1 && t2) assert.ok(t1.score > t2.score);

  // 空语料库与空查询安全返回
  assert.deepEqual(searchBm25(buildBm25Index([]), "test"), []);
  assert.equal(recallLocalMemory({ query: "   " }).items.length, 0);
});

test("v9 Phase 4: pet-chat attaches Turn Memory Receipt, injects recalled memory into LLM, and honors budget", async () => {
  const iso = makeIsoEnv();
  try {
    // 1. 写入便签与待办，验证 committed 回执
    const addNoteRes = await handlePetChat({
      text: "记便签 生产网关灰度必须先核对 Ed25519 公钥指纹",
      env: iso.env,
      settings: sanitize({ network: { offlineMode: true } }),
    });
    assert.equal(addNoteRes.ok, true);
    assert.equal(addNoteRes.receipt.committed.length, 1);
    assert.equal(addNoteRes.receipt.committed[0].kind, "note");
    assert.equal(addNoteRes.receipt.committed[0].action, "created");

    const addTodoRes = await handlePetChat({
      text: "记待办 高优：回归核对 Ed25519 公钥指纹脚本",
      env: iso.env,
      settings: sanitize({ network: { offlineMode: true } }),
    });
    assert.equal(addTodoRes.ok, true);
    assert.equal(addTodoRes.receipt.committed[0].kind, "todo");

    // 2. 离线回忆检索命中刚才写入的便签与待办
    const recallRes = await handlePetChat({
      text: "帮我找 Ed25519 公钥指纹",
      env: iso.env,
      settings: sanitize({ network: { offlineMode: true } }),
    });
    assert.equal(recallRes.ok, true);
    assert.equal(recallRes.source, "memory");
    assert.ok(recallRes.receipt.recalled.length >= 2);
    assert.ok(recallRes.receipt.recalled.some((r) => r.kind === "note"));
    assert.ok(recallRes.receipt.recalled.some((r) => r.kind === "todo"));

    // 3. 注入本地 LLM 时携带召回上下文并遵守 pet-llm-chat 预算器
    let capturedPrompt = "";
    const fakeFetch = async (_url, init) => {
      const payload = JSON.parse(init.body);
      capturedPrompt = payload.messages[0]?.content || "";
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: "已经根据便签帮你确认公钥指纹流程啦！[动作:hop]" } }] };
        },
      };
    };
    const tightGov = createBudgetGovernor({
      buckets: { "pet-llm-chat": { maxConcurrent: 1, maxPerHour: 1, maxPerDay: 2 } },
      now: () => 1_700_000_000_000,
    });
    const llmSettings = sanitize({
      network: { offlineMode: false },
      pet: { chatEndpoint: "http://127.0.0.1:9999/v1/chat/completions", chatModel: "test-local" },
    });

    const llmOk = await handlePetChat({
      text: "公钥指纹灰度怎么核对？",
      env: iso.env,
      settings: llmSettings,
      fetchImpl: fakeFetch,
      governor: tightGov,
    });
    assert.equal(llmOk.source, "openai");
    assert.equal(llmOk.action, "hop");
    assert.match(capturedPrompt, /本轮召回的本地记忆/);
    assert.match(capturedPrompt, /Ed25519/);
    assert.ok(llmOk.receipt.recalled.length >= 1);

    // 预算用尽后诚实返回 deferred 与 nextAvailableAt
    const llmDeferred = await handlePetChat({
      text: "再解释一下公钥指纹？",
      env: iso.env,
      settings: llmSettings,
      fetchImpl: fakeFetch,
      governor: tightGov,
    });
    assert.equal(llmDeferred.ok, true);
    assert.equal(llmDeferred.deferred, true);
    assert.equal(llmDeferred.budgetDeferred.reason, "hour-limit");
    assert.equal(llmDeferred.budgetDeferred.nextAvailableAt, 1_700_000_000_000 + 3_600_000);
  } finally {
    iso.cleanup();
  }
});

test("v9 Phase 4: listNotes ranks BM25 results accurately", () => {
  const iso = makeIsoEnv();
  try {
    addNote({ title: "无关杂记", body: "今天天气不错，记录一下日常" }, iso.env);
    addNote({ title: "Rust 看门狗架构", body: "休眠恢复 SuspendReceipt 与指数退避重建", pinned: true }, iso.env);
    addNote({ title: "随记", body: "顺便提了一句看门狗" }, iso.env);
    const out = listNotes({ query: "看门狗 休眠" }, iso.env);
    assert.ok(out.items.length >= 2);
    assert.equal(out.items[0].title, "Rust 看门狗架构");
  } finally {
    iso.cleanup();
  }
});

test("v9 Phase 4: createBudgetGovernor enforces concurrent, hourly, daily limits & exact nextAvailableAt", async () => {
  assert.deepEqual(DEFAULT_BUDGET_BUCKETS["intel-refresh"], { maxConcurrent: 1, maxPerHour: 12, maxPerDay: 120 });
  assert.deepEqual(DEFAULT_BUDGET_BUCKETS["pet-proactive"], { maxConcurrent: 1, maxPerHour: 18, maxPerDay: 180 });
  assert.deepEqual(DEFAULT_BUDGET_BUCKETS["pet-llm-chat"], { maxConcurrent: 2, maxPerHour: 60, maxPerDay: 500 });

  let clock = 10_000_000;
  const gov = createBudgetGovernor({
    buckets: {
      sample: { maxConcurrent: 1, maxPerHour: 2, maxPerDay: 3 },
    },
    now: () => clock,
  });

  // 1. 并发上限检查
  const l1 = gov.tryAcquire("sample");
  assert.equal(l1.allowed, true);
  const blockedConc = gov.tryAcquire("sample");
  assert.equal(blockedConc.allowed, false);
  assert.equal(blockedConc.deferred, true);
  assert.equal(blockedConc.reason, "concurrency-limit");
  assert.equal(blockedConc.nextAvailableAt, clock + 1000);
  l1.release();
  l1.release(); // 幂等释放不扣成负数

  // 2. 小时限额检查
  clock += 60_000; // t = 10_060_000
  const l2 = gov.tryAcquire("sample");
  assert.equal(l2.allowed, true);
  l2.release();

  const blockedHour = gov.tryAcquire("sample");
  assert.equal(blockedHour.allowed, false);
  assert.equal(blockedHour.deferred, true);
  assert.equal(blockedHour.reason, "hour-limit");
  assert.equal(blockedHour.nextAvailableAt, 10_000_000 + 3_600_000);

  // 3. 跨过 1 小时后释放第 1 条，进入日限额检查
  clock = 10_000_000 + 3_600_000 + 1;
  const runOk = await gov.run("sample", async () => "done");
  assert.equal(runOk.ok, true);
  assert.equal(runOk.value, "done");

  // 此时 24h 内已用 3 次，再跨 1 小时清空小时窗但日窗仍满
  clock += 3_600_000 + 1;
  const blockedDay = gov.tryAcquire("sample");
  assert.equal(blockedDay.allowed, false);
  assert.equal(blockedDay.deferred, true);
  assert.equal(blockedDay.reason, "day-limit");
  assert.equal(blockedDay.nextAvailableAt, 10_000_000 + 86_400_000);

  // 4. 未知桶与跨 24h 窗口滑动恢复
  const unk = gov.tryAcquire("nonexistent");
  assert.equal(unk.deferred, true);
  assert.equal(unk.reason, "unknown-bucket");

  clock = 10_000_000 + 86_400_000 + 1;
  const snap = gov.snapshot();
  assert.equal(snap.buckets.sample.usedInDay, 2);
  const afterDay = gov.tryAcquire("sample");
  assert.equal(afterDay.allowed, true);
  afterDay.release();

  gov.reset("sample");
  assert.equal(gov.peek("sample").usedInDay, 0);
});

test("v9 Phase 4: intel background refresh and /api/budget honor intel-refresh governor", async () => {
  resetIntelCache();
  const prevOff = process.env.MAGPIE_HUD_OFFLINE;
  const prevIntelOff = process.env.MAGPIE_HUD_INTEL_OFFLINE;
  delete process.env.MAGPIE_HUD_OFFLINE;
  delete process.env.MAGPIE_HUD_INTEL_OFFLINE;
  try {
    let clock = 50_000_000;
    const tightGov = createBudgetGovernor({
      buckets: { "intel-refresh": { maxConcurrent: 1, maxPerHour: 1, maxPerDay: 2 } },
      now: () => clock,
    });
    const busy = tightGov.tryAcquire("intel-refresh");
    assert.equal(busy.allowed, true);

    const radar = getCachedResetRadar(sanitize({ intel: { enabled: true }, network: { offlineMode: false } }), {
      governor: tightGov,
    });
    assert.equal(radar.deferred, true);
    assert.equal(radar.budgetDeferred.reason, "concurrency-limit");

    const snap = await getIntelSnapshot({
      settings: sanitize({ intel: { enabled: true }, network: { offlineMode: false } }),
      section: "resets",
      force: false,
      governor: tightGov,
    });
    assert.equal(snap.deferred, true);
    assert.equal(snap.budgetDeferred.reason, "concurrency-limit");
    busy.release();

    // 验证 /api/budget HTTP 路由
    const svc = createPageService({ port: 0, engine: null });
    const port = await svc.start();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/budget`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.ok(data.buckets["intel-refresh"]);
      assert.ok(data.buckets["pet-proactive"]);
      assert.ok(data.buckets["pet-llm-chat"]);
    } finally {
      await svc.stop();
    }
  } finally {
    if (prevOff !== undefined) process.env.MAGPIE_HUD_OFFLINE = prevOff;
    if (prevIntelOff !== undefined) process.env.MAGPIE_HUD_INTEL_OFFLINE = prevIntelOff;
    resetIntelCache();
  }
});

test("v9 Phase 4: notifications.byAgent 3-tier muting works in settings, notify-center, and HUD UI", async () => {
  assert.deepEqual(DEFAULTS.notifications.byAgent, {});
  const s1 = sanitize({
    notifications: {
      byAgent: {
        Codex: { taskComplete: false, needsPermission: true, couldNotFinish: true },
        "bad agent!": { taskComplete: false },
        claude: { couldNotFinish: false },
      },
    },
  });
  assert.deepEqual(s1.notifications.byAgent, {
    codex: { taskComplete: false, needsPermission: true, couldNotFinish: true },
    claude: { couldNotFinish: false },
  });

  // mergeSettingsPatch 深合并保留其它 Agent 规则
  const merged = mergeSettingsPatch(s1, {
    notifications: { byAgent: { gemini: { needsPermission: false } } },
  });
  assert.equal(merged.notifications.byAgent.codex.taskComplete, false);
  assert.equal(merged.notifications.byAgent.claude.couldNotFinish, false);
  assert.equal(merged.notifications.byAgent.gemini.needsPermission, false);

  // isAgentEventMuted 三档判定
  assert.equal(isAgentEventMuted(merged.notifications, "codex", "complete"), true);
  assert.equal(isAgentEventMuted(merged.notifications, "codex", "approval"), false);
  assert.equal(isAgentEventMuted(merged.notifications, "codex", "failed"), false);
  assert.equal(isAgentEventMuted(merged.notifications, "claude", "could_not_finish"), true);
  assert.equal(isAgentEventMuted(merged.notifications, "gemini", "approval"), true);
  assert.equal(isAgentEventMuted(merged.notifications, "gemini", "question"), true);

  // dispatchAlert 被按 Agent 静默拦截
  const skipped = await dispatchAlert({
    event: "complete",
    agentId: "codex",
    title: "Codex 完成",
    settings: merged,
  });
  assert.equal(skipped.skipped, "agent-muted");

  // HUD 右键 Agent 菜单与小鹊气泡回执接线静态校验
  const interSrc = readFileSync(join(ROOT, "webapp/hud/interaction.mjs"), "utf8");
  assert.match(interSrc, /静音该 Agent 完成提示/);
  assert.match(interSrc, /onToggleMuteAgentComplete/);

  const petSrc = readFileSync(join(ROOT, "webapp/pet/pet.mjs"), "utf8");
  assert.match(petSrc, /pet-chat-receipt/);
  assert.match(petSrc, /msg\.receipt/);
});
