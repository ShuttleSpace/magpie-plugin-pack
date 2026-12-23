#!/usr/bin/env node
/**
 * Stage 3.4.4 real-browser Fetch layer: drives headless Google Chrome over
 * CDP (no extra dependencies) against the local mock stack, to verify the two
 * 3.4.2 leftovers that Node's fetch cannot answer: real browser Fetch's
 * Content-Length / chunked body behavior and real AbortController behavior.
 *
 * Run: node test/stage3.4.4-browser-e2e.mjs
 * Env: CHROME_BIN overrides the browser binary path.
 * Exit: 0 all pass, 1 a check failed, 2 Chrome unavailable.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import http from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  HOST_SECRET,
  WEB_CAPABILITY,
  startManagerStack,
  startMockGateway,
  startWebProxy,
} from "./fixtures/stage3.4.4-harness.mjs";

const CHROME_BIN = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, ms = 2000, label = "condition") {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(10);
  }
  throw new Error(`timed out waiting for ${label}`);
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      const entry = message.id && this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message || "CDP error"));
      else entry.resolve(message.result);
    });
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", () => reject(new Error("CDP websocket failed")), { once: true });
    });
    return new Cdp(ws);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try { this.ws.close(); } catch { /* already closed */ }
  }
}

async function launchChrome(debugPortFile) {
  if (!existsSync(CHROME_BIN)) return null;
  const profile = await mkdtemp(path.join(os.tmpdir(), "nest-browser-e2e-"));
  const proc = spawn(CHROME_BIN, [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-extensions",
    "--mute-audio",
    "about:blank",
  ], { stdio: "ignore" });
  const portFile = debugPortFile ?? path.join(profile, "DevToolsActivePort");
  let port = null;
  await waitFor(async () => {
    try {
      const content = await readFile(portFile, "utf8");
      port = Number(content.split("\n")[0]);
      return Number.isInteger(port) && port > 0;
    } catch {
      return false;
    }
  }, 15000, "Chrome DevToolsActivePort");
  return {
    proc,
    profile,
    port,
    async openPage() {
      const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((res) => res.json());
      const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
      await cdp.send("Page.enable");
      await cdp.send("Runtime.enable");
      return {
        cdp,
        async evaluate(body) {
          const result = await cdp.send("Runtime.evaluate", {
            expression: `(async () => { ${body} })()`,
            awaitPromise: true,
            returnByValue: true,
          });
          if (result.exceptionDetails) {
            const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "page script failed";
            throw new Error(detail);
          }
          return result.result?.value;
        },
        async navigate(url, origin) {
          await cdp.send("Page.navigate", { url });
          await waitFor(async () => {
            try {
              const value = await this.evaluate(`return { origin: location.origin, ready: document.readyState };`);
              return value?.origin === origin && value.ready === "complete";
            } catch {
              return false;
            }
          }, 10000, `page at ${origin}`);
        },
        close() {
          cdp.close();
        },
      };
    },
    async stop() {
      try { proc.kill("SIGKILL"); } catch { /* already dead */ }
      await sleep(100);
      await rm(profile, { recursive: true, force: true }).catch(() => {});
    },
  };
}

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✔" : "✖"} real-browser: ${name}${detail ? ` — ${detail}` : ""}`);
}

async function main() {
  const gateway = await startMockGateway();
  const manager = await startManagerStack({ gatewayPort: gateway.port });
  const proxy = await startWebProxy({ managerPort: manager.port });
  let chrome = null;
  let page = null;
  try {
    chrome = await launchChrome();
    if (!chrome) {
      console.log(`⚠ real-browser E2E NOT RUN: Chrome not found at ${CHROME_BIN} (set CHROME_BIN to enable)`);
      process.exitCode = 2;
      return;
    }
    page = await chrome.openPage();

    // 1. Desktop-path real browser Fetch: manager origin + host-secret header.
    await page.navigate(manager.url ?? `http://127.0.0.1:${manager.port}/`, `http://127.0.0.1:${manager.port}`);
    const desktop = await page.evaluate(`
      const headers = { "Content-Type": "application/json", "X-Magpie-Host-Secret": ${JSON.stringify(HOST_SECRET)} };
      const created = await fetch("/api/chat/sessions", { method: "POST", headers, body: JSON.stringify({ mode: "auto" }) });
      const createdBody = await created.json();
      const conversationId = createdBody.session?.conversationId;
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { ...headers, Accept: "text/event-stream" },
        body: JSON.stringify({ conversationId, model: "nest/mock-chat", messages: [{ role: "user", content: "浏览器" }] }),
      });
      const text = await res.text();
      return {
        href: location.href,
        createStatus: created.status,
        conversationId,
        status: res.status,
        contentType: res.headers.get("content-type"),
        text,
      };
    `);
    const chatOk = desktop.createStatus === 201
      && desktop.status === 200
      && String(desktop.contentType).startsWith("text/event-stream")
      && desktop.text.includes('"type":"done"')
      && desktop.text.includes('"type":"reasoning.delta"')
      && desktop.text.includes("你好，")
      && desktop.text.includes("世界🙂")
      && desktop.text.includes("！");
    record("desktop page fetch: real browser POST /api/chat streams SSE (Content-Length accepted, not chunked)", chatOk,
      `create=${desktop.createStatus} status=${desktop.status} ctype=${desktop.contentType} bytes=${desktop.text.length}`);
    const countAfterChat = gateway.countFor("nest/mock-chat");

    // 2. Oversized body: 413 proves Chrome Fetch declared Content-Length > limit (a chunked request would be 400).
    const oversize = await page.evaluate(`
      const body = JSON.stringify({ conversationId: ${JSON.stringify(desktop.conversationId)}, model: "nest/mock-chat", messages: [{ role: "user", content: "x".repeat(70000) }] });
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Magpie-Host-Secret": ${JSON.stringify(HOST_SECRET)} },
        body,
      });
      return { status: res.status, bytes: body.length, json: await res.json().catch(() => null) };
    `);
    record("desktop page fetch: oversized JSON body rejected with 413 (Chrome sent Content-Length)",
      oversize.status === 413 && oversize.bytes > 65536 && gateway.countFor("nest/mock-chat") === countAfterChat,
      `status=${oversize.status} bytes=${oversize.bytes}`);

    // 3. The real page HTML + CSP, served the way the Host serves a Desktop plugin
    // page (Host secret on the static fetch), blocks cross-origin fetch in a browser.
    const pageServer = http.createServer(async (req, res) => {
      if (req.method !== "GET" || req.url !== "/") { res.writeHead(404); res.end(); return; }
      const upstream = await fetch(`${manager.url ?? `http://127.0.0.1:${manager.port}`}/index.html`, {
        headers: { "X-Magpie-Host-Secret": HOST_SECRET },
      });
      const headers = { "Content-Type": "text/html; charset=utf-8" };
      const csp = upstream.headers.get("content-security-policy");
      if (csp) headers["Content-Security-Policy"] = csp;
      res.writeHead(upstream.status, headers);
      res.end(await upstream.text());
    });
    await new Promise((resolve) => pageServer.listen(0, "127.0.0.1", resolve));
    const pageOrigin = `http://127.0.0.1:${pageServer.address().port}`;
    try {
      await page.navigate(`${pageOrigin}/`, pageOrigin);
      let proxyListening = false;
      try { proxyListening = (await fetch(`${proxy.origin}/`)).status === 404; } catch { proxyListening = false; }
      const csp = await page.evaluate(`
        let blocked = "connected";
        try { await fetch(${JSON.stringify(proxy.origin)} + "/", { mode: "no-cors" }); }
        catch (error) { blocked = "blocked:" + String(error?.name ?? error); }
        return { blocked, title: document.title, mounted: Boolean(document.getElementById("root")) };
      `);
      record("Host-served page HTML + CSP blocks cross-origin fetch while the other local origin is reachable",
        proxyListening && csp.blocked === "blocked:TypeError" && csp.mounted,
        `proxy=${proxyListening} csp=${csp.blocked} title=${JSON.stringify(csp.title)} mounted=${csp.mounted}`);
    } finally {
      await new Promise((resolve) => pageServer.close(resolve));
    }

    // 4. Real browser AbortController mid-stream: first chunk arrives, abort stops the stream and upstream.
    await page.navigate(`http://127.0.0.1:${manager.port}/`, `http://127.0.0.1:${manager.port}`);
    const abortRun = await page.evaluate(`
      const controller = new AbortController();
      const created = await fetch("/api/chat/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Magpie-Host-Secret": ${JSON.stringify(HOST_SECRET)} },
        body: JSON.stringify({ mode: "auto" }),
      });
      const conversationId = (await created.json()).session.conversationId;
      const res = await fetch("/api/chat", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", Accept: "text/event-stream", "X-Magpie-Host-Secret": ${JSON.stringify(HOST_SECRET)} },
        body: JSON.stringify({ conversationId, model: "nest/mock-slow", messages: [{ role: "user", content: "浏览器取消" }] }),
      });
      const reader = res.body.getReader();
      const first = await reader.read();
      const firstText = new TextDecoder().decode(first.value);
      controller.abort();
      let abortName = null;
      let sawDone = false;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) { sawDone = true; break; }
          if (value) { /* drain until error */ }
        }
      } catch (error) {
        abortName = error?.name ?? String(error);
      }
      const stored = await fetch("/api/chat/sessions/" + encodeURIComponent(conversationId), {
        headers: { "X-Magpie-Host-Secret": ${JSON.stringify(HOST_SECRET)} },
      }).then((r) => r.json());
      return { status: res.status, firstText, abortName, sawDone, conversationId, messages: stored.session?.messages ?? [] };
    `);
    await waitFor(() => gateway.requestsFor("nest/mock-slow").length === 1 && gateway.requestsFor("nest/mock-slow")[0].closed, 2000, "aborted upstream closed");
    const abortOk = abortRun.status === 200
      && abortRun.firstText.length > 0
      && abortRun.abortName === "AbortError"
      && abortRun.messages.length === 1
      && abortRun.messages[0].role === "user";
    record("desktop page fetch: real browser AbortController stops a live SSE stream and upstream, nothing stored",
      abortOk,
      `status=${abortRun.status} abort=${abortRun.abortName} stored=${abortRun.messages.length}`);

    // 5. Web-path real browser Fetch at the proxy origin: capability + single-use nonce + SSE.
    await page.navigate(`${proxy.origin}/`, proxy.origin);
    const web = await page.evaluate(`
      const SVC = ${JSON.stringify(proxy.servicePath)};
      const NONCE = ${JSON.stringify(`${proxy.servicePath}/_magpie/nonce`)};
      const CAP = ${JSON.stringify(WEB_CAPABILITY)};
      const nonce = async (method, target) => {
        const res = await fetch(NONCE + "?method=" + encodeURIComponent(method) + "&path=" + encodeURIComponent(target), {
          headers: { "X-Magpie-Page-Capability": CAP },
        });
        return { status: res.status, value: (await res.json().catch(() => ({}))).nonce };
      };
      const n1 = await nonce("POST", "/api/chat/sessions");
      const created = await fetch(SVC + "/api/chat/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Magpie-Page-Capability": CAP, "X-Magpie-Request-Nonce": n1.value },
        body: JSON.stringify({ mode: "auto" }),
      });
      const conversationId = (await created.json()).session?.conversationId;
      const n2 = await nonce("POST", "/api/chat");
      const chat = await fetch(SVC + "/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "X-Magpie-Page-Capability": CAP,
          "X-Magpie-Request-Nonce": n2.value,
        },
        body: JSON.stringify({ conversationId, model: "nest/mock-chat", messages: [{ role: "user", content: "网页" }] }),
      });
      const text = await chat.text();
      const replay = await fetch(SVC + "/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Magpie-Page-Capability": CAP,
          "X-Magpie-Request-Nonce": n2.value,
        },
        body: JSON.stringify({ conversationId, model: "nest/mock-chat", messages: [{ role: "user", content: "重放" }] }),
      });
      const badCap = await fetch(NONCE + "?method=POST&path=/api/chat", {
        headers: { "X-Magpie-Page-Capability": "0".repeat(64) },
      });
      const missingNonce = await fetch(SVC + "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Magpie-Page-Capability": CAP },
        body: JSON.stringify({ conversationId, model: "nest/mock-chat", messages: [{ role: "user", content: "无 nonce" }] }),
      });
      return {
        origin: location.origin,
        nonce: n1.status,
        createStatus: created.status,
        conversationId,
        status: chat.status,
        contentType: chat.headers.get("content-type"),
        text,
        replay: replay.status,
        badCap: badCap.status,
        missingNonce: missingNonce.status,
      };
    `);
    const webOk = web.nonce === 200
      && web.createStatus === 201
      && web.status === 200
      && String(web.contentType).startsWith("text/event-stream")
      && web.text.includes('"type":"done"')
      && web.replay === 403
      && web.badCap === 403
      && web.missingNonce === 403
      && gateway.requestsFor("nest/mock-chat").length >= 2;
    record("web proxy origin fetch: capability + single-use nonce pass, replay/bad capability/missing nonce rejected",
      webOk,
      `nonce=${web.nonce} create=${web.createStatus} chat=${web.status} replay=${web.replay} badCap=${web.badCap} noNonce=${web.missingNonce}`);

    const failed = results.filter((entry) => !entry.ok);
    console.log(`\n${results.length - failed.length}/${results.length} real-browser checks passed`);
    process.exitCode = failed.length === 0 ? 0 : 1;
  } finally {
    page?.close();
    if (chrome) await chrome.stop();
    await proxy.stop().catch(() => {});
    await manager.stop().catch(() => {});
    await gateway.stop().catch(() => {});
  }
}

main().catch((error) => {
  console.error(error?.stack ?? String(error));
  process.exitCode = 1;
});
