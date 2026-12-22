import test from "node:test";
import assert from "node:assert/strict";
import {
  ChatSessionStore, buildSessionChatRequest, routeChatTurn, ChatGateway,
} from "../src/index.js";

const ACCOUNT_REF = "acct_0123456789abcdef0123456789abcdef";
const OTHER_REF = "acct_fedcba9876543210fedcba9876543210";

function fixedClock(start = 1_700_000_000_000) {
  let t = start;
  return () => (t += 1000);
}

function makeStore(options = {}) {
  let n = 0;
  return new ChatSessionStore({
    now: fixedClock(),
    createId: () => `conv_${String(++n).padStart(16, "0")}`,
    ...options,
  });
}

function fakeGateway({ status = 200, throws = null, body = { ok: true } } = {}) {
  const calls = [];
  const gateway = new ChatGateway({
    resolver: {
      async resolve({ accountRef, model }) {
        if (accountRef === OTHER_REF) return { ok: false, code: "ACCOUNT_DISABLED", message: "disabled", zeroOutbound: true };
        if (model !== "claude-sonnet-4") return { ok: false, code: "MODEL_MISMATCH", message: "no model", zeroOutbound: true };
        return { ok: true, accountRef, canonicalPin: "vendor:account:1" };
      },
    },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (throws) throw throws;
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    },
  });
  return { gateway, calls };
}

test("Stage 3.2 session store creates, lists and deletes conversations", () => {
  const store = makeStore();
  const session = store.create({ title: "第一次对话", mode: "auto" });
  assert.match(session.conversationId, /^conv_[0-9a-f]{16}$/);
  assert.equal(session.mode, "auto");
  assert.equal(session.accountRef, null);
  assert.equal(session.title, "第一次对话");
  assert.equal(store.size, 1);
  assert.equal(store.get(session.conversationId).conversationId, session.conversationId);
  assert.equal(store.list().length, 1);
  store.delete(session.conversationId);
  assert.equal(store.size, 0);
  assert.throws(() => store.require(session.conversationId), (e) => e.code === "INVALID_SESSION_ID");
});

test("Stage 3.2 session store enforces pin rules and rejects bad ids", () => {
  const store = makeStore();
  assert.throws(() => store.create({ mode: "pinned" }), /pinned mode requires an accountRef/);
  assert.throws(() => store.create({ mode: "auto", accountRef: ACCOUNT_REF }), /auto mode must not carry/);
  assert.throws(() => store.get("not-a-conversation"), (e) => e.code === "INVALID_SESSION_ID");
  assert.throws(() => store.create({ mode: "pinned", accountRef: "nope" }), (e) => e.code === "INVALID_SESSION_ID" || e.code === "ACCOUNT_UNKNOWN");
});

test("Stage 3.2 session store caps the log and evicts the oldest session", () => {
  const store = makeStore({ maxMessagesPerSession: 3 });
  const session = store.create();
  store.appendMessages(session.conversationId, [
    { role: "user", content: "1" },
    { role: "assistant", content: "2" },
    { role: "user", content: "3" },
    { role: "assistant", content: "4" },
  ]);
  const kept = store.get(session.conversationId).messages;
  assert.deepEqual(kept.map((m) => m.content), ["2", "3", "4"]);

  const small = makeStore({ maxSessions: 2 });
  const a = small.create({ title: "a" });
  small.create({ title: "b" });
  small.create({ title: "c" });
  assert.equal(small.size, 2);
  assert.equal(small.get(a.conversationId), null);
});

test("Stage 3.2 switching a session selection keeps its log", () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  store.appendMessages(session.conversationId, [{ role: "user", content: "hi" }]);
  const pinned = store.setSelection(session.conversationId, { mode: "pinned", accountRef: ACCOUNT_REF });
  assert.equal(pinned.mode, "pinned");
  assert.equal(pinned.accountRef, ACCOUNT_REF);
  assert.equal(pinned.messages.length, 1);
  const back = store.setSelection(session.conversationId, { mode: "auto" });
  assert.equal(back.accountRef, null);
});

test("Stage 3.2 buildSessionChatRequest takes the selection from the session", () => {
  const store = makeStore();
  const session = store.create({ mode: "pinned", accountRef: ACCOUNT_REF });
  const built = buildSessionChatRequest(session, { model: "claude-sonnet-4", messages: [{ role: "user", content: "hi" }] });
  assert.equal(built.conversationId, session.conversationId);
  assert.equal(built.request.mode, "pinned");
  assert.equal(built.request.accountRef, ACCOUNT_REF);

  const auto = store.create({ mode: "auto" });
  const autoBuilt = buildSessionChatRequest(auto, { model: "claude-sonnet-4", messages: [{ role: "user", content: "hi" }] });
  assert.equal(autoBuilt.request.mode, "auto");
  assert.equal(autoBuilt.request.accountRef, null);
  assert.throws(
    () => buildSessionChatRequest({ conversationId: "bogus" }, { model: "m", messages: [{ role: "user", content: "x" }] }),
    (e) => e.code === "INVALID_SESSION_ID",
  );
});

test("Stage 3.2 auto routing sends no account header and reuses the gateway", async () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  const { gateway, calls } = fakeGateway();
  const request = buildSessionChatRequest(session, { model: "claude-sonnet-4", messages: [{ role: "user", content: "hi" }] });
  const result = await routeChatTurn({ gateway, session, request, url: "http://127.0.0.1:3490/v1/chat/completions" });
  assert.equal(result.mode, "auto");
  assert.equal(result.pinned, false);
  assert.equal(result.conversationId, session.conversationId);
  assert.equal(calls.length, 1);
  assert.equal(Object.keys(calls[0].init.headers).some((k) => k.toLowerCase() === "x-magpie-account"), false);
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.model, "claude-sonnet-4");
  assert.equal(body.stream, true);
  assert.equal(body.messages.length, 1);
});

test("Stage 3.2 pinned routing attaches the resolved canonical pin only", async () => {
  const store = makeStore();
  const session = store.create({ mode: "pinned", accountRef: ACCOUNT_REF });
  const { gateway, calls } = fakeGateway();
  const request = buildSessionChatRequest(session, { model: "claude-sonnet-4", messages: [{ role: "user", content: "hi" }] });
  const result = await routeChatTurn({ gateway, session, request, url: "http://127.0.0.1:3490/v1/chat/completions" });
  assert.equal(result.mode, "pinned");
  assert.equal(result.accountRef, ACCOUNT_REF);
  assert.equal(calls[0].init.headers["X-Magpie-Account"], "vendor:account:1");
  // The pin exists only on the outbound request, never in the session log.
  assert.equal(JSON.stringify(store.get(session.conversationId)).includes("vendor:account:1"), false);
});

test("Stage 3.2 pinned routing fails with zero outbound when the account is ineligible", async () => {
  const store = makeStore();
  const disabled = store.create({ mode: "pinned", accountRef: OTHER_REF });
  const { gateway, calls } = fakeGateway();
  const request = buildSessionChatRequest(disabled, { model: "claude-sonnet-4", messages: [{ role: "user", content: "hi" }] });
  await assert.rejects(
    () => routeChatTurn({ gateway, session: disabled, request, url: "http://x/v1/chat/completions" }),
    (e) => e.code === "ACCOUNT_DISABLED" && e.retryable === false,
  );
  assert.equal(calls.length, 0);

  const wrongModel = store.create({ mode: "pinned", accountRef: ACCOUNT_REF });
  const second = buildSessionChatRequest(wrongModel, { model: "gpt-5", messages: [{ role: "user", content: "hi" }] });
  await assert.rejects(
    () => routeChatTurn({ gateway, session: wrongModel, request: second, url: "http://x/v1/chat/completions" }),
    (e) => e.code === "MODEL_MISMATCH",
  );
  assert.equal(calls.length, 0);
});

test("Stage 3.2 pinned failure never falls back to another account", async () => {
  const store = makeStore();
  const session = store.create({ mode: "pinned", accountRef: ACCOUNT_REF });
  const { gateway, calls } = fakeGateway({ status: 429 });
  const request = buildSessionChatRequest(session, { model: "claude-sonnet-4", messages: [{ role: "user", content: "hi" }] });
  await assert.rejects(
    () => routeChatTurn({ gateway, session, request, url: "http://x/v1/chat/completions" }),
    (e) => e.code === "PINNED_REQUEST_FAILED" && e.status === 429 && e.retryable === false,
  );
  assert.equal(calls.length, 1, "exactly one attempt, no silent retry on another account");
  assert.equal(calls[0].init.headers["X-Magpie-Account"], "vendor:account:1");
});

test("Stage 3.2 routeChatTurn refuses a request from another session", async () => {
  const store = makeStore();
  const a = store.create();
  const b = store.create();
  const { gateway } = fakeGateway();
  const request = buildSessionChatRequest(a, { model: "claude-sonnet-4", messages: [{ role: "user", content: "hi" }] });
  await assert.rejects(
    () => routeChatTurn({ gateway, session: b, request, url: "http://x/v1/chat/completions" }),
    (e) => e.code === "INVALID_SESSION_ID",
  );
});
