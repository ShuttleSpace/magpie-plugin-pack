import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createControlCenterServer } from "../src/server/http.js";
import { createControlCenterService } from "../src/server/service.js";
import {
  buildHistoryMessages,
  finishReasonLabel,
  formatUsage,
  parseInline,
  parseMarkdown,
  sessionTitle,
} from "../src/ui/chat-view-model.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_SECRET = "{{SECRET_ccchatui0123456789abcdef0123456789ab}}";
const ACCOUNT_REF = "acct_0123456789abcdef";

function rawRequest(port, { method = "GET", path: targetPath = "/api/chat/sessions", headers = {}, body = null, rawBody = null } = {}) {
  const merged = { "X-Magpie-Host-Secret": TEST_SECRET, Host: `127.0.0.1:${port}`, ...headers };
  const payload = rawBody !== null ? rawBody : body === null ? null : JSON.stringify(body);
  if (payload !== null) {
    merged["Content-Type"] = "application/json";
    merged["Content-Length"] = String(Buffer.byteLength(payload));
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: targetPath, headers: merged, agent: false }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

async function withServer(fn) {
  const service = createControlCenterService({ address: "127.0.0.1:9" });
  const server = createControlCenterServer({
    port: 0,
    service,
    serviceInfo: { name: "magpie-nest-manager", version: "0.0.0" },
    hostSecret: TEST_SECRET,
  });
  await server.start();
  try {
    return await fn(server);
  } finally {
    await server.stop();
  }
}

test("Stage 3.4.3 chat session routes require the Host secret", async () => {
  await withServer(async (server) => {
    for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
      const res = await rawRequest(server.port, { method, headers: { "X-Magpie-Host-Secret": "wrong-secret" }, body: method === "POST" ? {} : null });
      assert.equal(res.status, 403, `${method} without the Host secret must be rejected`);
    }
  });
});

test("Stage 3.4.3 chat session routes manage the session lifecycle", async () => {
  await withServer(async (server) => {
    const created = await rawRequest(server.port, { method: "POST", body: { mode: "auto" } });
    assert.equal(created.status, 201);
    const session = JSON.parse(created.body).session;
    assert.match(session.conversationId, /^conv_/);
    assert.equal(session.mode, "auto");
    assert.equal(session.accountRef, null);
    assert.deepEqual(session.messages, []);
    const id = session.conversationId;

    const list = await rawRequest(server.port, { method: "GET" });
    assert.equal(list.status, 200);
    const listed = JSON.parse(list.body).sessions;
    assert.equal(listed.length, 1);
    assert.equal(listed[0].conversationId, id);
    assert.equal(listed[0].messageCount, 0);
    assert.equal("messages" in listed[0], false, "session list stays summarized");

    const loaded = await rawRequest(server.port, { method: "GET", path: `/api/chat/sessions/${id}` });
    assert.equal(loaded.status, 200);
    assert.equal(JSON.parse(loaded.body).session.conversationId, id);

    const renamed = await rawRequest(server.port, { method: "PATCH", path: `/api/chat/sessions/${id}`, body: { title: "  新标题  " } });
    assert.equal(renamed.status, 200);
    assert.equal(JSON.parse(renamed.body).session.title, "新标题");

    const cleared = await rawRequest(server.port, { method: "PATCH", path: `/api/chat/sessions/${id}`, body: { title: "   " } });
    assert.equal(cleared.status, 200);
    assert.equal(JSON.parse(cleared.body).session.title, null);

    const pinned = await rawRequest(server.port, { method: "PATCH", path: `/api/chat/sessions/${id}`, body: { mode: "pinned", accountRef: ACCOUNT_REF } });
    assert.equal(pinned.status, 200);
    const pinnedSession = JSON.parse(pinned.body).session;
    assert.equal(pinnedSession.mode, "pinned");
    assert.equal(pinnedSession.accountRef, ACCOUNT_REF);

    const pinnedWithoutRef = await rawRequest(server.port, { method: "PATCH", path: `/api/chat/sessions/${id}`, body: { mode: "pinned", accountRef: null } });
    assert.equal(pinnedWithoutRef.status, 400, "pinned selection without an account ref is a client error, not a missing session");

    const unknownKey = await rawRequest(server.port, { method: "PATCH", path: `/api/chat/sessions/${id}`, body: { messages: [] } });
    assert.equal(unknownKey.status, 400);

    const missing = await rawRequest(server.port, { method: "GET", path: "/api/chat/sessions/conv_ffffffffffffffffffffffffffffffff" });
    assert.equal(missing.status, 404);

    const deleted = await rawRequest(server.port, { method: "DELETE", path: `/api/chat/sessions/${id}` });
    assert.equal(deleted.status, 200);
    assert.equal(JSON.parse(deleted.body).deleted, true);

    const gone = await rawRequest(server.port, { method: "GET", path: `/api/chat/sessions/${id}` });
    assert.equal(gone.status, 404);
    const empty = await rawRequest(server.port, { method: "GET" });
    assert.deepEqual(JSON.parse(empty.body).sessions, []);
  });
});

test("Stage 3.4.3 chat session writes reject malformed JSON and oversized bodies", async () => {
  await withServer(async (server) => {
    const malformed = await rawRequest(server.port, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": "7" },
      rawBody: "notjson",
    });
    assert.equal(malformed.status, 400);
    const big = { title: "x".repeat(9000) };
    const oversized = await rawRequest(server.port, { method: "POST", body: big });
    assert.ok(oversized.status >= 400 && oversized.status < 500, "oversized session body is a client error");
    assert.equal(oversized.status, 400);
  });
});

test("Stage 3.4.3 marks the thinking/code helpers safe for model output", () => {
  const blocks = parseMarkdown("## 标题\n\n```js\nconst a = 1;\n```\n\n- 一\n- 二\n\n> 引用\n\n普通 **粗体** 和 `代码` 与 *斜体*");
  assert.deepEqual(blocks.map((block) => block.type), ["heading", "code", "list", "quote", "paragraph"]);
  assert.equal(blocks[1].lang, "js");
  assert.equal(blocks[1].text, "const a = 1;");
  assert.deepEqual(blocks[2].items, ["一", "二"]);
  const inline = parseInline("a **b** `c` *d* <script>");
  assert.equal(inline.some((token) => token.type === "strong" && token.text === "b"), true);
  assert.equal(inline.some((token) => token.type === "code" && token.text === "c"), true);
  assert.equal(inline.some((token) => token.type === "em" && token.text === "d"), true);
  const literal = inline.filter((token) => token.type === "text").map((token) => token.text).join("");
  assert.ok(literal.includes("<script>"), "raw HTML stays literal text");
  assert.equal(inline.every((token) => ["text", "strong", "em", "code"].includes(token.type)), true);
  assert.equal(blocks[0].text, "标题");
});

test("Stage 3.4.3 history and usage helpers stay honest", () => {
  const history = buildHistoryMessages([
    { role: "user", content: "你好" },
    { role: "assistant", content: "在" },
    { role: "tool", content: "ignored" },
    { role: "assistant", content: "" },
  ], "继续");
  assert.deepEqual(history, [
    { role: "user", content: "你好" },
    { role: "assistant", content: "在" },
    { role: "user", content: "继续" },
  ]);
  assert.equal(formatUsage({ promptTokens: 3, completionTokens: 5, totalTokens: 8 }), "输入 3 · 输出 5 · 合计 8");
  assert.equal(formatUsage(null, true), "用量不可用");
  assert.equal(finishReasonLabel("stop"), "已停止生成");
  assert.equal(finishReasonLabel("length"), "已达到长度上限");
  assert.equal(finishReasonLabel(null), "");
  assert.equal(sessionTitle({ title: null }, "新对话"), "新对话");
  assert.equal(sessionTitle({ title: "  " }, "新对话"), "新对话");
  assert.equal(sessionTitle({ title: "会话 A" }, "新对话"), "会话 A");
});

test("Stage 3.4.3 UI assets expose the chat workspace without inline handlers or remote URLs", async () => {
  const [html, app, css] = await Promise.all([
    readFile(path.join(root, "web/index.html"), "utf8"),
    readFile(path.join(root, "web/app.js"), "utf8"),
    readFile(path.join(root, "web/styles.css"), "utf8"),
  ]);
  for (const marker of ["chat-view-model.js", "chat-contract.js", "function Chat(", "ChatMessage", "createChatSession", "sendChatMessage", "retry", "parseMarkdown", "refreshChatSession", "chat-nav", "chat-spinner", "chat-reasoning-hint", "data-q-anchor"]) {
    assert.ok(app.includes(marker), `app.js should contain ${marker}`);
  }
  for (const content of [html, app, css]) {
    assert.equal(/https?:\/\//i.test(content), false, "UI assets must not reference external URLs");
  }
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, "CSP forbids inline event handlers");
  assert.equal(/["']style["']\s*:/.test(app), false, "app must not create inline style attributes");
  assert.ok(css.includes(".chat-messages"), "chat message styles exist");
  assert.ok(css.includes(".chat-nav") && css.includes(".chat-spinner") && css.includes(".chat-reasoning-body"), "chat scroll navigation, spinner and reasoning styles exist");
  await withServer(async (server) => {
    const headers = { Host: `127.0.0.1:${server.port}` };
    for (const asset of ["/app.js", "/lib/ui/chat-view-model.js", "/lib/magpie/chat-contract.js", "/lib/magpie-page/chat-service.js"]) {
      const res = await rawRequest(server.port, { path: asset, headers });
      assert.equal(res.status, 200, `${asset} must be served`);
    }
    const blocked = await rawRequest(server.port, { path: "/lib/server/http.js", headers });
    assert.equal(blocked.status, 404);
  });
});
