import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import {
  ContractError,
  ERROR_CODES,
  FALLBACK_CAPABILITIES,
  assertFallbackAdapter,
  createFallbackProcessClient,
  createOmniChatAdapter,
  createProcessAdapter,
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

function spawnFrom(child, seen) {
  return (command, args, options) => {
    if (seen) seen.push({ command, args, options });
    return child;
  };
}

const CHAT_CAPABILITIES = {
  chat: { status: "supported", evidence: "adapter mock", evidenceKind: "manual" },
  streaming: { status: "supported", evidence: "adapter mock", evidenceKind: "manual" },
};

test("OmniChat adapter speaks the JSON-line protocol over a spawned process", async () => {
  const child = makeFakeChild((frame, reply) => {
    if (frame.method === "listModels") {
      reply({ type: "result", id: frame.id, result: ["omni/alpha", "omni/beta"] });
    } else if (frame.method === "chat") {
      reply({ type: "event", id: frame.id, event: { type: "text.delta", text: "hi" } });
      reply({ type: "event", id: frame.id, event: { type: "reasoning.delta", text: "why" } });
      reply({ type: "end", id: frame.id });
    }
  });
  const seen = [];
  const adapter = createOmniChatAdapter({
    command: "/fake/omnichat",
    args: ["--stdio"],
    env: { LANG: "C" },
    capabilities: CHAT_CAPABILITIES,
    spawnImpl: spawnFrom(child, seen),
  });
  assertFallbackAdapter(adapter);
  assert.equal(adapter.engineId, "omnichat");
  assert.equal(adapter.isolation, "process");
  assert.deepEqual(adapter.describeCapabilities(), normalizeFallbackCapabilities(CHAT_CAPABILITIES));
  adapter.start();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].command, "/fake/omnichat");
  assert.deepEqual(seen[0].args, ["--stdio"]);
  assert.equal(seen[0].options.shell, false);
  assert.deepEqual({ ...seen[0].options.env }, { LANG: "C" });

  const models = await adapter.listModels();
  assert.deepEqual([...models], ["omni/alpha", "omni/beta"]);
  assert.equal(Object.isFrozen(models), true);

  const events = [];
  for await (const event of adapter.chat({
    model: "omni/alpha",
    messages: [{ role: "user", content: "hello" }],
  })) {
    events.push(event);
  }
  assert.deepEqual(events.map((event) => event.type), ["text.delta", "reasoning.delta"]);
  assert.equal(events[0].text, "hi");
  assert.equal(events[1].text, "why");
  const chatFrame = child.frames.find((frame) => frame.method === "chat");
  assert.equal(chatFrame.params.model, "omni/alpha");
  assert.equal(chatFrame.params.stream, true);

  adapter.close();
  assert.equal(adapter.running, false);
  assert.equal(child.killed, "SIGTERM");
});

test("abort cancels only the targeted stream and yields cancelled", async () => {
  const child = makeFakeChild((frame, reply) => {
    if (frame.method === "chat") {
      reply({ type: "event", id: frame.id, event: { type: "text.delta", text: "part" } });
      // no end: waits for cancel
    }
  });
  const adapter = createOmniChatAdapter({ command: "omni", spawnImpl: spawnFrom(child), timeoutMs: 5000 });
  const controller = new AbortController();
  const events = [];
  for await (const event of adapter.chat({
    model: "m",
    messages: [{ role: "user", content: "x" }],
  }, { signal: controller.signal })) {
    events.push(event);
    if (event.type === "text.delta") controller.abort();
  }
  assert.deepEqual(events.map((event) => event.type), ["text.delta", "cancelled"]);
  const cancelFrame = child.frames.find((frame) => frame.type === "cancel");
  assert.ok(cancelFrame);
  assert.equal(cancelFrame.id, child.frames.find((frame) => frame.method === "chat").id);
  adapter.close();
});

test("adapter validation rejects secrets, shells and bad capabilities", () => {
  assert.throws(() => createOmniChatAdapter({ command: "x", env: { API_TOKEN: "s" } }), (error) => error instanceof ContractError && error.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createOmniChatAdapter({ command: "x", env: { OPENAI_API_KEY: "s" } }), ContractError);
  assert.throws(() => createOmniChatAdapter({ command: "x\nrm" }), ContractError);
  assert.throws(() => createOmniChatAdapter({ command: "" }), ContractError);
  assert.throws(() => createOmniChatAdapter({ command: "x", args: ["a\0b"] }), ContractError);
  assert.throws(() => createOmniChatAdapter({ command: "x", args: Array.from({ length: 65 }, () => "a") }), ContractError);
  assert.throws(() => createOmniChatAdapter({ command: "x", capabilities: { chat: { status: "supported" } } }), ContractError);
  assert.throws(() => createOmniChatAdapter({ command: "x", capabilities: { teleport: { status: "unknown" } } }), ContractError);
  assert.throws(() => createProcessAdapter({ engineId: "nope", command: "x" }), ContractError);
  const adapter = createOmniChatAdapter({ command: "x", spawnImpl: spawnFrom(makeFakeChild()) });
  for (const cap of FALLBACK_CAPABILITIES) assert.equal(adapter.describeCapabilities()[cap].status, "unknown");
  assert.throws(() => assertFallbackAdapter({ ...adapter, isolation: "in-process" }), ContractError);
});

test("protocol violations fail closed and cannot wedge pending requests", async () => {
  let child;
  const spawn = () => {
    child = makeFakeChild((frame, reply) => {
      if (frame.method === "listModels") child.stdout.write("not-json\n");
    });
    return child;
  };
  const adapter = createOmniChatAdapter({ command: "x", spawnImpl: spawn, timeoutMs: 5000 });
  await assert.rejects(() => adapter.listModels(), (error) => error instanceof ContractError && error.code === ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR);
  assert.equal(adapter.running, false);
  assert.equal(child.killed, "SIGTERM");

  let badChild;
  const spawnBadEvent = () => {
    badChild = makeFakeChild((frame, reply) => {
      reply({ type: "event", id: frame.id, event: { type: "raw-sse", data: "x" } });
    });
    return badChild;
  };
  const adapter2 = createOmniChatAdapter({ command: "x", spawnImpl: spawnBadEvent, timeoutMs: 5000 });
  const iterator = adapter2.chat({ model: "m", messages: [{ role: "user", content: "x" }] });
  await assert.rejects(async () => {
    for await (const _event of iterator) { /* consume */ }
  }, (error) => error instanceof ContractError && error.code === ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR);

  let exitChild;
  const spawnExit = () => {
    exitChild = makeFakeChild(() => {
      exitChild.emit("exit", 1, null);
    });
    return exitChild;
  };
  const adapter3 = createOmniChatAdapter({ command: "x", spawnImpl: spawnExit, timeoutMs: 5000 });
  await assert.rejects(() => adapter3.listModels(), (error) => error instanceof ContractError && error.code === ERROR_CODES.FALLBACK_ADAPTER_EXITED);
});

test("engine error frames map to safe ContractError and timeout cancels the request", async () => {
  const child = makeFakeChild((frame, reply) => {
    if (frame.method === "listModels") {
      reply({ type: "error", id: frame.id, error: { code: "PROVIDER_ERROR", message: "vendor refused", retryable: true } });
    }
    // chat never answers
  });
  const adapter = createOmniChatAdapter({ command: "x", spawnImpl: spawnFrom(child), timeoutMs: 40 });
  await assert.rejects(() => adapter.listModels(), (error) => error instanceof ContractError && error.code === "PROVIDER_ERROR" && error.retryable === true && error.indeterminate === false);
  const iterator = adapter.chat({ model: "m", messages: [{ role: "user", content: "x" }] });
  await assert.rejects(async () => {
    for await (const _event of iterator) { /* consume */ }
  }, (error) => error instanceof ContractError && error.code === ERROR_CODES.FALLBACK_ADAPTER_TIMEOUT);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const cancels = child.frames.filter((frame) => frame.type === "cancel");
  assert.equal(cancels.length >= 1, true);
  adapter.close();
});

test("process client works over a real Node child and rejects wrong-engine requests", async () => {
  const script = `
    let buf = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\\n")) !== -1) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const frame = JSON.parse(line);
        if (frame.method === "listModels") {
          process.stdout.write(JSON.stringify({ type: "result", id: frame.id, result: ["node/one"] }) + "\\n");
        } else if (frame.method === "chat") {
          process.stdout.write(JSON.stringify({ type: "event", id: frame.id, event: { type: "text.delta", text: "ok" } }) + "\\n");
          process.stdout.write(JSON.stringify({ type: "end", id: frame.id }) + "\\n");
        }
      }
    });
    process.stdin.on("end", () => process.exit(0));
  `;
  const adapter = createOmniChatAdapter({
    command: process.execPath,
    args: ["-e", script],
    capabilities: CHAT_CAPABILITIES,
    timeoutMs: 5000,
  });
  const models = await adapter.listModels();
  assert.deepEqual([...models], ["node/one"]);
  const events = [];
  for await (const event of adapter.chat({ model: "node/one", messages: [{ role: "user", content: "hi" }] })) {
    events.push(event.type);
  }
  assert.deepEqual(events, ["text.delta"]);
  await assert.rejects(() => adapter.chat({ engineId: "universal-web-api", model: "m", messages: [{ role: "user", content: "x" }] }).next(), ContractError);
  adapter.close();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(adapter.running, false);
});
