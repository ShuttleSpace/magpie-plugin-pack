import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import {
  ContractError,
  ERROR_CODES,
  FALLBACK_CAPABILITIES,
  assertFallbackAdapter,
  createUniversalWebApiAdapter,
  normalizeFallbackCapabilities,
} from "../src/index.js";

function makeFakeChild(onFrame) {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killed = null;
  child.kill = (signal = "SIGTERM") => {
    if (child.killed) return;
    child.killed = signal;
    child.stdin.end();
    child.emit("exit", 0, signal);
  };
  let buffer = "";
  child.stdin.setEncoding("utf8");
  child.stdin.on("data", (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (!line.trim()) continue;
      const frame = JSON.parse(line);
      child.frames ??= [];
      child.frames.push(frame);
      onFrame?.(frame, (out) => child.stdout.write(`${JSON.stringify(out)}\n`));
    }
  });
  return child;
}

const CAPS = {
  chat: { status: "supported", evidence: "adapter mock", evidenceKind: "manual" },
  "tool-calling": { status: "unsupported", evidence: "adapter mock: read-only", evidenceKind: "manual" },
};

test("Universal Web API adapter is a separate process and streams typed events", async () => {
  const child = makeFakeChild((frame, reply) => {
    if (frame.method === "listModels") {
      reply({ type: "result", id: frame.id, result: ["uwa/one"] });
    } else if (frame.method === "chat") {
      reply({ type: "event", id: frame.id, event: { type: "text.delta", text: "a" } });
      reply({ type: "event", id: frame.id, event: { type: "usage", usage: { promptTokens: 3, completionTokens: 1 } } });
      reply({ type: "event", id: frame.id, event: { type: "done", finishReason: "stop" } });
      reply({ type: "end", id: frame.id });
    }
  });
  let seen = null;
  const adapter = createUniversalWebApiAdapter({
    command: "/fake/uwa",
    args: ["serve"],
    env: { LANG: "C" },
    capabilities: CAPS,
    spawnImpl: (command, args, options) => {
      seen = { command, args, options };
      return child;
    },
  });
  assertFallbackAdapter(adapter);
  assert.equal(adapter.engineId, "universal-web-api");
  assert.equal(adapter.isolation, "process");
  assert.deepEqual(adapter.describeCapabilities(), normalizeFallbackCapabilities(CAPS));
  adapter.start();
  assert.equal(seen.options.shell, false);
  assert.deepEqual({ ...seen.options.env }, { LANG: "C" });
  assert.deepEqual([...await adapter.listModels()], ["uwa/one"]);
  const events = [];
  for await (const event of adapter.chat({ model: "uwa/one", messages: [{ role: "user", content: "hi" }] })) {
    events.push(event);
  }
  assert.deepEqual(events.map((event) => event.type), ["text.delta", "usage", "done"]);
  assert.equal(events[1].usage.promptTokens, 3);
  assert.equal(events[1].usage.completionTokens, 1);
  assert.equal(child.frames.find((frame) => frame.method === "chat").params.stream, true);
  adapter.close();
  assert.equal(child.killed, "SIGTERM");
});

test("Universal Web API adapter cancellation is scoped and defaults fail closed", async () => {
  const child = makeFakeChild((frame, reply) => {
    if (frame.method === "chat") reply({ type: "event", id: frame.id, event: { type: "reasoning.delta", text: "r" } });
  });
  const adapter = createUniversalWebApiAdapter({ command: "uwa", spawnImpl: () => child, timeoutMs: 5000 });
  for (const cap of FALLBACK_CAPABILITIES) assert.equal(adapter.describeCapabilities()[cap].status, "unknown");
  const controller = new AbortController();
  const events = [];
  for await (const event of adapter.chat({ model: "m", messages: [{ role: "user", content: "x" }] }, { signal: controller.signal })) {
    events.push(event.type);
    controller.abort();
  }
  assert.deepEqual(events, ["reasoning.delta", "cancelled"]);
  assert.equal(child.frames.some((frame) => frame.type === "cancel"), true);
  adapter.close();
});

test("Universal Web API adapter rejects unsafe specs and wrong-engine requests", async () => {
  assert.throws(() => createUniversalWebApiAdapter({ command: "uwa", env: { AUTH_TOKEN: "x" } }), (error) => error instanceof ContractError && error.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createUniversalWebApiAdapter({ command: "" }), ContractError);
  assert.throws(() => createUniversalWebApiAdapter({ command: "uwa", capabilities: { chat: { status: "supported" } } }), ContractError);
  const adapter = createUniversalWebApiAdapter({ command: "uwa", spawnImpl: () => makeFakeChild() });
  assert.throws(() => assertFallbackAdapter({ ...adapter, isolation: "in-process" }), ContractError);
  await assert.rejects(() => adapter.chat({ engineId: "omnichat", model: "m", messages: [{ role: "user", content: "x" }] }).next(), ContractError);
});

test("Universal Web API adapter fails closed on protocol errors and timeouts", async () => {
  let child;
  const spawnBad = () => {
    child = makeFakeChild((frame, reply) => {
      if (frame.method === "listModels") child.stdout.write("not-json\n");
    });
    return child;
  };
  const adapter = createUniversalWebApiAdapter({ command: "uwa", spawnImpl: spawnBad, timeoutMs: 5000 });
  await assert.rejects(() => adapter.listModels(), (error) => error instanceof ContractError && error.code === ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR);
  assert.equal(adapter.running, false);

  let silent;
  const spawnSilent = () => {
    silent = makeFakeChild(() => {});
    return silent;
  };
  const adapter2 = createUniversalWebApiAdapter({ command: "uwa", spawnImpl: spawnSilent, timeoutMs: 40 });
  await assert.rejects(() => adapter2.listModels(), (error) => error instanceof ContractError && error.code === ERROR_CODES.FALLBACK_ADAPTER_TIMEOUT);
  adapter2.close();
});
