// 服务端热路径缓存与单飞防击穿专项单测：
//   1. /api/hud-snapshot 冷启动 & 缓存失效后 20 并发只触发 1 次底层快照构建（single-flight），且 epoch 守卫防脏写回；
//   2. readHostChinaMirror 按 settings.json 文件 stat 签名自动失效，且全程不触发任何 PATH 扫描；
//   3. gateway 口径 tokenUsage 基于账簿签名缓存，文件未变返回同引用（命中 /api/tokens Buffer 缓存），追加即失效。
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { createPageService } = await import("../lib/pageservice.mjs");
const { findMagpieCli, invalidateLifecycleCache, readHostChinaMirror, readHostContext } = await import("../lib/lifecycle.mjs");
const { getNetworkSnapshot, resetNetworkState } = await import("../lib/network.mjs");
const { resetSettingsCache } = await import("../lib/settings.mjs");
const { resetTokenCache, tokenUsage } = await import("../lib/usage/tokens.mjs");
const { resetLedgerCache } = await import("../lib/usage/ledger.mjs");

function withIsolatedHome(fn) {
  return async () => {
    const home = mkdtempSync(join(tmpdir(), "mh-hotpath-"));
    const keys = [
      "MAGPIE_AGENTS_HOME",
      "MAGPIE_HUD_SETTINGS",
      "MAGPIE_HUD_CHANNEL",
      "MAGPIE_HUD_TODOS",
      "MAGPIE_USAGE_LEDGER",
      "MAGPIE_MODELS_JSON",
      "MAGPIE_PRICING_JSON",
      "MAGPIE_AGENTS_TOKEN_CACHE",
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
    delete process.env.MAGPIE_AGENTS_TOKEN_CACHE;

    invalidateLifecycleCache();
    resetNetworkState();
    resetSettingsCache();
    resetTokenCache();
    resetLedgerCache();
    try {
      await fn(home);
    } finally {
      invalidateLifecycleCache();
      resetNetworkState();
      resetSettingsCache();
      resetTokenCache();
      resetLedgerCache();
      for (const k of keys) {
        if (saved[k] == null) delete process.env[k];
        else process.env[k] = saved[k];
      }
      rmSync(home, { recursive: true, force: true });
    }
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("/api/hud-snapshot 20 concurrent requests trigger only 1 build on cold start and after cache invalidation (single-flight)", withIsolatedHome(async () => {
  let listSessionsCalls = 0;
  let listQuotasCalls = 0;
  let tokenUsageCalls = 0;
  let agentsCalls = 0;
  let gate = deferred();

  const engine = {
    listSessions: async () => {
      listSessionsCalls += 1;
      await gate.promise;
      return {
        total: 2,
        running: 1,
        byClient: { claude: { total: 2, running: 1, waiting: 0 } },
        sessions: [{ id: "s-sf-1", client: "claude", title: "single-flight", state: "running", reachable: true }],
      };
    },
    journal: () => ({ messages: [] }),
    listQuotas: async () => {
      listQuotasCalls += 1;
      return { clients: [] };
    },
    providerQuotas: () => ({ providers: [], totals: null, at: Date.now() }),
    tokenUsage: (period, opts) => {
      tokenUsageCalls += 1;
      return {
        period,
        scope: opts?.scope ?? "all",
        totals: { in: 100, out: 50, cacheRead: 0, total: 150, events: 1 },
        byClient: {},
        byModel: [],
        buckets: [],
        cost: { usd: 0.01 },
      };
    },
    agents: () => {
      agentsCalls += 1;
      return [{ id: "claude", name: "Claude Code", installed: true }];
    },
  };

  const svc = createPageService({ port: 0, engine });
  let snapRequestsArrived = 0;
  const all20Arrived = deferred();
  svc.server.prependListener("request", (req) => {
    if (String(req.url || "").startsWith("/api/hud-snapshot")) {
      snapRequestsArrived += 1;
      if (snapRequestsArrived === 20) all20Arrived.resolve();
    }
  });

  const port = await svc.start();
  try {
    const base = `http://127.0.0.1:${port}`;
    const url = `${base}/api/hud-snapshot?period=24h&scope=all`;

    // 1. 冷启动 20 并发：全部在 buildPromise 挂起期间涌入，必须严格共享同一次构建
    const batch1P = Promise.all(
      Array.from({ length: 20 }, async () => {
        const res = await fetch(url);
        return { status: res.status, etag: res.headers.get("etag"), body: await res.json() };
      }),
    );

    await Promise.race([
      all20Arrived.promise,
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout waiting for 20 concurrent requests")), 3000)),
    ]);
    assert.equal(listSessionsCalls, 1, "冷启动 20 并发只应发起 1 次 listSessions");
    assert.equal(tokenUsageCalls, 0, "屏障未释放前底层快照尚未完成");

    gate.resolve();
    const batch1 = await batch1P;

    assert.equal(batch1.length, 20);
    assert.ok(batch1.every((r) => r.status === 200));
    const etag1 = batch1[0].etag;
    const at1 = batch1[0].body.at;
    assert.ok(etag1 && etag1.startsWith("\"snap-"));
    assert.ok(batch1.every((r) => r.etag === etag1 && r.body.at === at1), "20 个并发请求应拿到完全一致的快照与 ETag");
    assert.equal(listSessionsCalls, 1, "冷启动 20 并发只应触发 1 次 listSessions");
    assert.equal(listQuotasCalls, 1, "冷启动 20 并发只应触发 1 次 listQuotas");
    assert.equal(tokenUsageCalls, 1, "冷启动 20 并发只应触发 1 次 tokenUsage 构建");
    assert.equal(agentsCalls, 1, "冷启动 20 并发只应触发 1 次 agents 汇总");

    // 2. 触发缓存失效（POST /api/todos -> broadcastEvent -> invalidateSnapshots）后，再打 20 并发
    const addTodoRes = await fetch(`${base}/api/todos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "add", text: "single-flight-check" }),
    });
    assert.equal(addTodoRes.status, 200);

    const batch2 = await Promise.all(
      Array.from({ length: 20 }, async () => {
        const res = await fetch(url);
        return { status: res.status, etag: res.headers.get("etag"), body: await res.json() };
      }),
    );
    assert.ok(batch2.every((r) => r.status === 200));
    const etag2 = batch2[0].etag;
    assert.notEqual(etag2, etag1, "缓存失效后的新快照应携带更新后的 ETag");
    assert.ok(
      batch2.every((r) => r.etag === etag2 && r.body.todos.items.some((t) => t.text === "single-flight-check")),
      "20 个并发请求都应看到最新失效后的快照",
    );
    assert.equal(tokenUsageCalls, 2, "缓存失效后 20 并发只应再触发 1 次底层快照构建（累计 2 次）");
    assert.equal(agentsCalls, 2, "缓存失效后 20 并发只应再触发 1 次 agents 汇总（累计 2 次）");

    // 3. 验证命中新 ETag 返回 304
    const notMod = await fetch(url, { headers: { "if-none-match": etag2 } });
    assert.equal(notMod.status, 304);
    assert.equal(tokenUsageCalls, 2);
  } finally {
    gate.resolve();
    await svc.stop();
  }
}));

test("/api/hud-snapshot epoch guard prevents stale in-flight build from poisoning cache after invalidation", withIsolatedHome(async () => {
  const firstGate = deferred();
  const listStarted = deferred();
  let listCalls = 0;

  const engine = {
    listSessions: async () => {
      listCalls += 1;
      if (listCalls === 1) {
        listStarted.resolve();
        await firstGate.promise;
      }
      return { total: 1, running: 0, byClient: {}, sessions: [] };
    },
    journal: () => ({ messages: [] }),
    listQuotas: async () => ({ clients: [] }),
    providerQuotas: () => ({ providers: [], totals: null, at: Date.now() }),
    tokenUsage: () => ({ totals: { in: 0, out: 0, cacheRead: 0, total: 0, events: 0 }, byClient: {}, byModel: [], buckets: [], cost: null }),
    agents: () => [],
  };

  const svc = createPageService({ port: 0, engine });
  const port = await svc.start();
  try {
    const base = `http://127.0.0.1:${port}`;
    const url = `${base}/api/hud-snapshot?period=24h&scope=all`;

    // 发起首轮慢快照并停在 listSessions 内部
    const slowP = fetch(url).then((r) => r.json());
    await listStarted.promise;

    // 在首轮快照尚未完成时写入 todo，递增 snapshotEpoch 并清空缓存
    const todoRes = await fetch(`${base}/api/todos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "add", text: "epoch-fresh-todo" }),
    });
    assert.equal(todoRes.status, 200);

    // 放行首轮慢快照：它虽然返回给原调用方，但因 buildEpoch !== snapshotEpoch 不得污染 snapshotCache
    firstGate.resolve();
    await slowP;

    // 后续请求必须重新构建并立即看到最新 todo
    const freshSnap = await (await fetch(url)).json();
    assert.ok(
      freshSnap.todos.items.some((t) => t.text === "epoch-fresh-todo"),
      "过期的 in-flight 快照不应覆盖失效后的缓存",
    );
  } finally {
    firstGate.resolve();
    await svc.stop();
  }
}));

test("readHostChinaMirror auto-invalidates on settings.json mutations without ever scanning PATH", withIsolatedHome(async (home) => {
  const cfgDir = join(home, ".config", "magpie");
  const settingsFile = join(cfgDir, "settings.json");

  let pathScanAccesses = 0;
  const trappedEnv = { MAGPIE_AGENTS_HOME: home };
  for (const key of ["PATH", "Path", "MAGPIE_CLI", "ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]) {
    Object.defineProperty(trappedEnv, key, {
      enumerable: true,
      get() {
        pathScanAccesses += 1;
        return key === "PATH" || key === "Path" ? join(home, "nonexistent-bin-a") + ";" + join(home, "nonexistent-bin-b") : "";
      },
    });
  }

  // 1. 文件缺失 -> false，零 PATH 访问
  assert.equal(readHostChinaMirror(trappedEnv), false);
  assert.equal(readHostChinaMirror(trappedEnv), false);
  assert.equal(pathScanAccesses, 0, "readHostChinaMirror 绝不能触碰 PATH 或 CLI 搜索环境变量");

  // 2. 新建 settings.json (chinaMirror=true) -> 自动失效返回 true，零 PATH 访问
  mkdirSync(cfgDir, { recursive: true });
  writeFileSync(settingsFile, JSON.stringify({ chinaMirror: true }), "utf8");
  assert.equal(readHostChinaMirror(trappedEnv), true);
  assert.equal(pathScanAccesses, 0);

  // 3. 通过 getNetworkSnapshot 走生产调用链 -> 识别为 cn-direct 且零 PATH 访问
  const netCn = getNetworkSnapshot({ settings: { network: { profile: "auto" } }, env: trappedEnv });
  assert.equal(netCn.chinaMirror, true);
  assert.equal(netCn.profile, "cn-direct");
  assert.equal(pathScanAccesses, 0, "getNetworkSnapshot 走 readHostChinaMirror 时绝不能扫描 PATH");

  // 4. 等长内容覆盖（{"chinaMirror":true } vs {"chinaMirror":false} 均为 21 字节）+ 变更 mtime -> 依赖 mtimeMs 自动失效
  const sameSizeFalse = "{\"chinaMirror\":false}";
  const sameSizeTrue = "{\"chinaMirror\":true }";
  assert.equal(sameSizeTrue.length, sameSizeFalse.length);

  writeFileSync(settingsFile, sameSizeTrue, "utf8");
  const t1 = new Date(Date.now() + 2000);
  utimesSync(settingsFile, t1, t1);
  assert.equal(readHostChinaMirror(trappedEnv), true);

  writeFileSync(settingsFile, sameSizeFalse, "utf8");
  const t2 = new Date(Date.now() + 4000);
  utimesSync(settingsFile, t2, t2);
  assert.equal(readHostChinaMirror(trappedEnv), false);

  const netGlobal = getNetworkSnapshot({ settings: { network: { profile: "auto" } }, env: trappedEnv });
  assert.equal(netGlobal.chinaMirror, false);
  assert.equal(netGlobal.profile, "global-direct");
  assert.equal(pathScanAccesses, 0);

  // 5. 删除 settings.json -> 自动失效回落 false，仍零 PATH 访问
  unlinkSync(settingsFile);
  assert.equal(readHostChinaMirror(trappedEnv), false);
  assert.equal(pathScanAccesses, 0);

  // 6. 正向对照：证明 getter 陷阱确实能捕获 PATH 扫描（调用 findMagpieCli / readHostContext 会触发访问）
  assert.equal(findMagpieCli(trappedEnv, "win32"), null);
  assert.ok(pathScanAccesses > 0, "正向对照：findMagpieCli 必须触发 PATH 读取");

  const afterFirstCli = pathScanAccesses;
  // 同一 key 命中 cliFindCache，不重复扫描目录（仅构 key 读环境变量，不穿透磁盘；调用 readHostContext 也能正常工作）
  const ctx = readHostContext(trappedEnv);
  assert.equal(ctx.cliPath, null);
  assert.ok(pathScanAccesses >= afterFirstCli);
}));

test("gateway tokenUsage caches by ledger file signature and invalidates immediately on append", withIsolatedHome(async (home) => {
  const cfgDir = join(home, ".config", "magpie");
  const cacheDir = join(home, ".cache", "magpie");
  mkdirSync(cfgDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });

  writeFileSync(join(cacheDir, "models.json"), JSON.stringify({
    openai: { models: { "gpt-5": { id: "gpt-5", cost: { input: 2, output: 8, cache_read: 0.2 } } } },
  }));

  const ledgerFile = join(cfgDir, "usage.jsonl");
  const recentIso = new Date(Date.now() - 30_000).toISOString();
  const row = JSON.stringify({
    t: recentIso,
    agent: "codex",
    provider: "openai",
    model: "gpt-5",
    served: "gpt-5",
    in: 1000,
    out: 250,
    cache_read: 100,
    ms: 300,
    ttft_ms: 90,
    status: 200,
  }) + "\n";

  writeFileSync(ledgerFile, row, "utf8");
  const first = tokenUsage("24h", { scope: "gateway" });
  const second = tokenUsage("24h", { scope: "gateway" });
  assert.equal(first.totals.events, 1);
  assert.equal(first.totals.in, 1000);
  assert.strictEqual(second, first, "账簿未变更时应命中签名缓存并返回同引用，供 /api/tokens 复用序列化 Buffer");

  // 追加 1 行新流水：size 变化触发签名失效，立即反映新数据
  appendFileSync(ledgerFile, row, "utf8");
  const third = tokenUsage("24h", { scope: "gateway" });
  assert.notStrictEqual(third, first, "账簿追加后应立即失效并重建聚合结果");
  assert.equal(third.totals.events, 2);
  assert.equal(third.totals.in, 2000);
}));
