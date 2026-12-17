// 回归（2026-12-05 用户现场）：页面点「下载并启用桌面 HUD」后只看到
// 「桌面 HUD 引擎获取失败 / Failed to fetch」。
//
// 根因：/api/desktop 的 download 动作把整个下载压在同一个 HTTP 请求里。
// 单文件 fetch 超时 45 秒，Windows 还要多下一个 WebView2Loader.dll，
// Magpie 的反代（和浏览器自身）早就先断开了 —— 页面拿到的只有一句
// "Failed to fetch"，既没有进度也没有原因。
//
// 现在服务端必须立刻回 202 + accepted，把下载丢到后台，进度由
// GET /api/desktop 的 download.state 暴露给页面轮询。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desktopAssetSpec, desktopStatus, noteLaunch } from "../lib/desktop.mjs";
import { createPageService } from "../lib/pageservice.mjs";

function fakeEngine() {
  return {
    listSessions: async () => ({ sessions: [] }),
    journal: () => ({ messages: [] }),
    listQuotas: async () => ({ clients: [] }),
  };
}

test("POST /api/desktop {action:download} answers 202 immediately instead of blocking on the download", async () => {
  const prevPort = process.env.MAGPIE_HUD_PAGE_PORT;
  const prevHome = process.env.MAGPIE_AGENTS_HOME;
  const prevOffline = process.env.MAGPIE_HUD_OFFLINE;
  const prevIntelOffline = process.env.MAGPIE_HUD_INTEL_OFFLINE;
  const realFetch = globalThis.fetch;

  const tempHome = mkdtempSync(join(tmpdir(), "mh-dl-api-"));
  delete process.env.MAGPIE_HUD_PAGE_PORT;
  delete process.env.MAGPIE_HUD_OFFLINE;
  delete process.env.MAGPIE_HUD_INTEL_OFFLINE;
  process.env.MAGPIE_AGENTS_HOME = tempHome;

  let released = false;
  let releaseGate;
  const gate = new Promise((resolve) => {
    releaseGate = resolve;
  });

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : String(input?.url ?? "");
    if (url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:")) {
      return realFetch(input, init);
    }
    if (released) {
      throw new Error("test download cancelled");
    }
    await new Promise((resolve) => {
      let settled = false;
      const onDone = () => {
        if (settled) return;
        settled = true;
        init?.signal?.removeEventListener("abort", onDone);
        resolve();
      };
      gate.then(onDone);
      if (init?.signal) {
        if (init.signal.aborted) {
          onDone();
        } else {
          init.signal.addEventListener("abort", onDone, { once: true });
        }
      }
    });
    throw new Error("test download cancelled");
  };

  const service = createPageService({ port: 0, engine: fakeEngine() });
  const port = await service.start();
  try {
    const t0 = Date.now();
    const res = await fetch(`http://127.0.0.1:${port}/api/desktop`, {
      method: "POST",
      headers: { origin: "null", "content-type": "application/json" },
      body: JSON.stringify({ action: "download" }),
      // 真下载要几十秒；这条断言就是「绝不能等到下载完成才回」
      signal: AbortSignal.timeout(5000),
    });
    const elapsed = Date.now() - t0;
    const body = await res.json();

    assert.ok(
      res.status === 202 || res.status === 200,
      `应立即受理（202/200），实际 ${res.status}`,
    );
    assert.equal(body.accepted, true, "响应必须显式说明「已受理」");
    assert.ok(elapsed < 4000, `必须秒级返回（实测 ${elapsed}ms）；等下载完成就会再次触发 Failed to fetch`);
    assert.ok(body.download !== undefined, "响应要带上当前 download 状态，页面才知道从哪继续轮询");
    assert.ok(body.status !== undefined, "响应要带上 desktopStatus 快照");

    if (desktopAssetSpec() !== null) {
      assert.equal(body.download.state, "downloading");
      const t2 = Date.now();
      const res2 = await fetch(`http://127.0.0.1:${port}/api/desktop`, {
        method: "POST",
        headers: { origin: "null", "content-type": "application/json" },
        body: JSON.stringify({ action: "download" }),
        signal: AbortSignal.timeout(5000),
      });
      const elapsed2 = Date.now() - t2;
      const body2 = await res2.json();
      assert.equal(res2.status, 202);
      assert.equal(body2.accepted, true);
      assert.equal(body2.alreadyRunning, true);
      assert.ok(elapsed2 < 1000, `重复请求应命中去重并秒级返回（实测 ${elapsed2}ms）`);
    }
  } finally {
    released = true;
    releaseGate();
    const deadline = Date.now() + 500;
    while (desktopStatus({ probeExternal: false }).download.state === "downloading" && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    noteLaunch(null);
    await service.stop();
    globalThis.fetch = realFetch;
    if (prevPort != null) process.env.MAGPIE_HUD_PAGE_PORT = prevPort;
    else delete process.env.MAGPIE_HUD_PAGE_PORT;
    if (prevHome != null) process.env.MAGPIE_AGENTS_HOME = prevHome;
    else delete process.env.MAGPIE_AGENTS_HOME;
    if (prevOffline != null) process.env.MAGPIE_HUD_OFFLINE = prevOffline;
    else delete process.env.MAGPIE_HUD_OFFLINE;
    if (prevIntelOffline != null) process.env.MAGPIE_HUD_INTEL_OFFLINE = prevIntelOffline;
    else delete process.env.MAGPIE_HUD_INTEL_OFFLINE;
    rmSync(tempHome, { recursive: true, force: true });
  }
});

test("GET /api/desktop exposes download.state so the page can poll progress", async () => {
  const prev = process.env.MAGPIE_HUD_PAGE_PORT;
  delete process.env.MAGPIE_HUD_PAGE_PORT;
  const service = createPageService({ port: 0, engine: fakeEngine() });
  const port = await service.start();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/desktop`, { headers: { origin: "null" } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok("download" in body, "GET 必须给出 download 字段供轮询");
    assert.ok(
      ["idle", "downloading", "ready", "error", "offline", "unsupported"].includes(body.download.state),
      `download.state 必须是已知状态，实际 ${body.download?.state}`,
    );
    assert.ok("binary" in body, "GET 要给出 binary，页面据此决定显示「下载」还是「重启」");
    assert.ok("alive" in body);
  } finally {
    await service.stop();
    if (prev != null) process.env.MAGPIE_HUD_PAGE_PORT = prev;
  }
});
