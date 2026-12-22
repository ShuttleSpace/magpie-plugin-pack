import test from "node:test";
import assert from "node:assert/strict";
import {
  ERROR_CODES,
  createDomSiteProfile,
  createWebAiUniversalAdapter,
} from "../src/index.js";

const CAPABILITIES = {
  chat: { status: "supported", evidence: "web AI universal fixture", evidenceKind: "manual" },
  streaming: { status: "supported", evidence: "web AI universal fixture", evidenceKind: "manual" },
};

const SITE = createDomSiteProfile({
  id: "generic-site",
  url: "https://generic.test/ai",
  models: ["generic/model"],
  selectors: {
    promptSelector: "#prompt",
    sendSelector: "#send",
    responseSelector: ".answer",
    stopSelector: "#stop",
  },
  scripts: {
    loginCheck: () => "LOGIN",
    submit: (prompt) => `SUBMIT:${prompt}`,
    read: () => "READ",
    stop: () => "STOP",
  },
});

function makeSession() {
  const snapshots = [
    { text: "a", reasoning: "", done: false },
    { text: "ab", reasoning: "", done: true },
  ];
  let index = 0;
  const expressions = [];
  return {
    expressions,
    async navigate({ url }) {
      return { url };
    },
    async evaluate({ expression }) {
      expressions.push(expression);
      if (expression === "LOGIN") return { type: "boolean", value: true };
      if (expression.startsWith("SUBMIT:")) return { type: "boolean", value: true };
      if (expression === "READ") {
        const value = snapshots[Math.min(index, snapshots.length - 1)];
        index += 1;
        return { type: "object", value };
      }
      if (expression === "STOP") return { type: "boolean", value: true };
      throw new Error(`unexpected expression: ${expression}`);
    },
  };
}

test("web AI universal adapter requires an explicit site profile and runs on a Stage 5 session", async () => {
  assert.throws(
    () => createWebAiUniversalAdapter({ browserSession: makeSession(), capabilities: CAPABILITIES }),
    (error) => error.code === ERROR_CODES.INVALID_CONTRACT,
  );
  const session = makeSession();
  const adapter = createWebAiUniversalAdapter({
    browserSession: session,
    site: SITE,
    capabilities: CAPABILITIES,
    sleep: async () => {},
  });
  assert.equal(adapter.engineId, "web-ai-universal");
  assert.equal(adapter.isolation, "process");
  assert.deepEqual([...await adapter.listModels()], ["generic/model"]);
  const events = [];
  for await (const event of adapter.chat({ engineId: "web-ai-universal", model: "generic/model", messages: [{ role: "user", content: "q" }] })) {
    events.push(event);
  }
  assert.deepEqual(events.map((event) => event.type), ["text.delta", "text.delta", "done"]);
  assert.equal(events[0].text, "a");
  assert.equal(events[1].text, "b");
  assert.equal(session.expressions.includes("SUBMIT:q"), true);
});

test("web AI universal adapter rejects another engine and cancels cleanly", async () => {
  const adapter = createWebAiUniversalAdapter({
    browserSession: makeSession(),
    site: SITE,
    capabilities: CAPABILITIES,
  });
  await assert.rejects(
    () => adapter.chat({ engineId: "web-ai-browser", model: "generic/model", messages: [{ role: "user", content: "q" }] }).next(),
    (error) => error.code === ERROR_CODES.INVALID_CONTRACT,
  );
  const controller = new AbortController();
  controller.abort();
  const events = [];
  for await (const event of adapter.chat(
    { engineId: "web-ai-universal", model: "generic/model", messages: [{ role: "user", content: "q" }] },
    { signal: controller.signal },
  )) {
    events.push(event);
  }
  assert.deepEqual(events.map((event) => event.type), ["cancelled"]);
});
