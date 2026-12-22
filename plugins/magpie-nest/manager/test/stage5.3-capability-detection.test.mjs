import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import {
  CAPABILITY_KEYS,
  CAPABILITY_PROBES,
  CAPABILITY_STATUSES,
  ERROR_CODES,
  createCdpConnectionManager,
  createUnknownCapabilityProfile,
  detectCapabilities,
  normalizeCapabilityProfile,
} from "../src/index.js";

const FIXED_NOW = "2026-12-22T12:00:00.000Z";
const TOKENS = ["nest-probe-dom-ok", "nest-probe-css-ok", "nest-probe-localstorage-ok", "nest-probe-sessionstorage-ok", "nest-probe-indexeddb-ok"];

function contractError(code, message, extra) {
  const error = new Error(message);
  error.name = "ContractError";
  error.code = code;
  if (extra) Object.assign(error, extra);
  return error;
}

function makeRichSend({
  includeUserDataDir = true,
  missingMethods = new Set(),
  failingMethods = new Map(),
  domMismatch = false,
} = {}) {
  const calls = [];
  async function send(method, params = {}) {
    calls.push({ method, params });
    if (missingMethods.has(method)) {
      throw contractError(ERROR_CODES.CDP_PROTOCOL_ERROR, `CDP error: '${method}' wasn't found`);
    }
    if (failingMethods.has(method)) throw failingMethods.get(method);
    if (method === "Runtime.evaluate") {
      const expression = String(params.expression ?? "");
      if (expression.includes("1 + 1")) return { result: { type: "number", value: 2 } };
      if (expression.includes("nest-probe-dom-ok")) {
        return { result: { type: "string", value: domMismatch ? "no" : "nest-probe-dom-ok" } };
      }
      for (const token of TOKENS) {
        if (expression.includes(token)) return { result: { type: "string", value: token } };
      }
      return { result: { type: "string", value: "unexpected" } };
    }
    if (method === "Page.captureScreenshot" || method === "Page.printToPDF") return { data: "aGVsbG8=" };
    if (method === "Page.getNavigationHistory") return { currentIndex: 0, entries: [] };
    if (method === "Storage.getCookies") return { cookies: [] };
    if (method === "Target.createBrowserContext") return { browserContextId: "ctx-probe-1" };
    if (method === "Browser.getBrowserCommandLine") {
      return { arguments: includeUserDataDir ? ["--headless", "--user-data-dir=/tmp/nest-probe"] : ["--headless"] };
    }
    return {};
  }
  return { send, calls };
}

function assertEvidenceBacked(profile) {
  for (const key of CAPABILITY_KEYS) {
    const entry = profile[key];
    assert.equal(CAPABILITY_STATUSES.includes(entry.status), true);
    if (entry.status === "supported" || entry.status === "unsupported") {
      assert.equal(typeof entry.evidence, "string", `${key} evidence`);
      assert.equal(entry.evidence.length > 0, true, `${key} evidence non-empty`);
      assert.equal(entry.evidenceKind, "probe", `${key} evidenceKind`);
      assert.equal(entry.probedAt, FIXED_NOW, `${key} probedAt`);
    }
    if (entry.status === "not-tested") assert.equal(entry.probedAt, null);
  }
  normalizeCapabilityProfile(profile);
}

test("probe catalog covers every capability key and nothing is supported by default", () => {
  assert.deepEqual(Object.keys(CAPABILITY_PROBES).sort(), [...CAPABILITY_KEYS].sort());
  assert.equal(CAPABILITY_KEYS.length, 24);
  let notTested = 0;
  for (const key of CAPABILITY_KEYS) {
    const descriptor = CAPABILITY_PROBES[key];
    assert.equal(Object.isFrozen(descriptor), true);
    if (descriptor.kind === "not-tested") {
      notTested += 1;
      assert.equal(typeof descriptor.reason, "string");
      assert.equal(descriptor.reason.length > 0, true);
      assert.equal("run" in descriptor, false);
    } else {
      assert.equal(descriptor.kind, "probe");
      assert.equal(typeof descriptor.run, "function");
    }
  }
  assert.equal(notTested, 7);
  const unknownProfile = createUnknownCapabilityProfile();
  for (const key of CAPABILITY_KEYS) {
    assert.equal(unknownProfile[key].status, "not-tested");
  }
});

test("rich CDP target yields only evidence-backed supported capabilities and honest not-tested entries", async () => {
  const { send, calls } = makeRichSend();
  const result = await detectCapabilities({ send, now: () => new Date(FIXED_NOW) });
  assert.equal(result.probedAt, FIXED_NOW);
  assert.deepEqual(result.summary, { supported: 17, unsupported: 0, unknown: 0, "not-tested": 7 });
  assertEvidenceBacked(result.profile);
  assert.equal(typeof result.profile["javascript-execution"].evidence, "string");
  for (const key of CAPABILITY_KEYS) {
    if (CAPABILITY_PROBES[key].kind === "not-tested") {
      assert.equal(result.profile[key].status, "not-tested");
      assert.equal(result.profile[key].evidence.length > 0, true);
    } else {
      assert.equal(result.profile[key].status, "supported", key);
    }
  }
  const cleanup = (method) => calls.some((entry) => entry.method === method);
  assert.equal(cleanup("Target.disposeBrowserContext"), true);
  assert.equal(cleanup("Network.disable"), true);
  assert.equal(cleanup("Fetch.disable"), true);
  assert.equal(cleanup("ServiceWorker.disable"), true);
  assert.equal(cleanup("Runtime.terminateExecution"), true);
  const discover = calls.filter((entry) => entry.method === "Target.setDiscoverTargets");
  assert.deepEqual(discover.map((entry) => entry.params.discover), [true, false]);
  const dispose = calls.find((entry) => entry.method === "Target.disposeBrowserContext");
  assert.equal(dispose.params.browserContextId, "ctx-probe-1");
  assert.equal(calls.filter((entry) => entry.method === "Runtime.evaluate").length, 6);
});

test("degraded target maps refusal to unsupported, transport faults to unknown, and never invents support", async () => {
  const { send, calls } = makeRichSend({
    includeUserDataDir: false,
    domMismatch: true,
    missingMethods: new Set(["Fetch.enable", "Storage.getCookies", "ServiceWorker.enable", "Runtime.terminateExecution"]),
    failingMethods: new Map([
      ["Page.printToPDF", contractError(ERROR_CODES.CDP_REQUEST_TIMEOUT, "CDP request timed out", { retryable: true, indeterminate: true })],
      ["Network.enable", contractError(ERROR_CODES.CDP_PROTOCOL_ERROR, "CDP error: internal error")],
    ]),
  });
  const result = await detectCapabilities({ send, now: () => new Date(FIXED_NOW) });
  assert.deepEqual(result.summary, { supported: 9, unsupported: 5, unknown: 3, "not-tested": 7 });
  assertEvidenceBacked(result.profile);
  for (const key of ["request-interception-routing", "cookies", "service-workers", "cancellation", "dom-query-mutation"]) {
    assert.equal(result.profile[key].status, "unsupported", key);
    assert.equal(result.profile[key].evidence.includes("probe") || result.profile[key].evidence.includes("CDP rejected probe"), true, key);
  }
  assert.match(result.profile.cookies.evidence, /Storage\.getCookies/);
  assert.equal(result.profile.pdf.status, "unknown");
  assert.equal(result.profile["network-observation"].status, "unknown");
  assert.equal(result.profile["persistent-profile"].status, "unknown");
  assert.equal(result.profile["persistent-profile"].evidence.includes("--user-data-dir"), true);
  assert.equal(result.profile["javascript-execution"].status, "supported");
  assert.equal(result.profile["context-isolation"].status, "supported");
  assert.equal(calls.some((entry) => entry.method === "Fetch.disable"), false);
  assert.equal(calls.some((entry) => entry.method === "Network.disable"), false);
});

test("disconnected transport fails closed and invalid inputs are rejected", async () => {
  const disconnected = async () => {
    throw contractError(ERROR_CODES.CDP_DISCONNECTED, "CDP connection closed");
  };
  const result = await detectCapabilities({ send: disconnected, now: () => new Date(FIXED_NOW) });
  assert.deepEqual(result.summary, { supported: 0, unsupported: 0, unknown: 17, "not-tested": 7 });
  assertEvidenceBacked(result.profile);
  for (const key of CAPABILITY_KEYS) {
    if (CAPABILITY_PROBES[key].kind === "probe") {
      assert.equal(result.profile[key].status, "unknown", key);
      assert.equal(result.profile[key].evidence.includes("CDP_DISCONNECTED"), true, key);
    }
  }

  const malformed = await detectCapabilities({
    send: async () => null,
    now: () => new Date(FIXED_NOW),
  });
  assert.equal(malformed.summary.supported, 0);
  assert.equal(malformed.summary["not-tested"], 7);
  assert.equal(malformed.summary.unknown + malformed.summary.unsupported, 17);

  await assert.rejects(detectCapabilities(), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  await assert.rejects(detectCapabilities({ send: "nope" }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  await assert.rejects(detectCapabilities({ send: async () => ({}), timeoutMs: 0 }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  await assert.rejects(detectCapabilities({ send: async () => ({}), now: () => "not-a-date" }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
});

function acceptKey(key) {
  return createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
}

function encodeTextFrame(text) {
  const payload = Buffer.from(text, "utf8");
  const length = payload.length;
  let header;
  if (length < 126) header = Buffer.from([0x81, length]);
  else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeFrame(buffer) {
  if (buffer.length < 2) return null;
  const opcode = buffer[0] & 0x0f;
  const masked = (buffer[1] & 0x80) !== 0;
  let length = buffer[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return null;
    length = Number(buffer.readBigUInt64BE(2));
    offset = 10;
  }
  let mask = null;
  if (masked) {
    if (buffer.length < offset + 4) return null;
    mask = buffer.subarray(offset, offset + 4);
    offset += 4;
  }
  if (buffer.length < offset + length) return null;
  const payload = Buffer.from(buffer.subarray(offset, offset + length));
  if (mask) for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index % 4];
  return { opcode, payload, consumed: offset + length };
}

function startCdpServer() {
  const server = http.createServer((request, response) => {
    response.writeHead(426);
    response.end();
  });
  server.on("upgrade", (request, socket) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(request.headers["sec-websocket-key"])}\r\n\r\n`);
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const frame = decodeFrame(buffer);
        if (!frame) break;
        buffer = buffer.subarray(frame.consumed);
        if (frame.opcode === 0x8) {
          socket.end();
          return;
        }
        if (frame.opcode !== 0x1) continue;
        let message;
        try { message = JSON.parse(frame.payload.toString("utf8")); } catch { continue; }
        if (message.id === undefined) continue;
        socket.write(encodeTextFrame(JSON.stringify({ id: message.id, result: replyFor(message) })));
      }
    });
    socket.on("close", () => {});
    socket.on("error", () => {});
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({
      port: server.address().port,
      close: () => new Promise((done) => server.close(done)),
    }));
  });
}

function replyFor(message) {
  const { method, params = {} } = message;
  if (method === "Browser.getVersion") return { protocolVersion: "1.3", product: "MockCDP/1.0" };
  if (method === "Runtime.evaluate") {
    const expression = String(params.expression ?? "");
    if (expression.includes("1 + 1")) return { result: { type: "number", value: 2 } };
    for (const token of TOKENS) {
      if (expression.includes(token)) return { result: { type: "string", value: token } };
    }
    return { result: { type: "string", value: "unexpected" } };
  }
  if (method === "Page.captureScreenshot" || method === "Page.printToPDF") return { data: "aGVsbG8=" };
  if (method === "Page.getNavigationHistory") return { currentIndex: 0, entries: [] };
  if (method === "Storage.getCookies") return { cookies: [] };
  if (method === "Target.createBrowserContext") return { browserContextId: "ctx-live" };
  if (method === "Browser.getBrowserCommandLine") return { arguments: ["--user-data-dir=/tmp/nest-live"] };
  return {};
}

test("detectCapabilities runs over a real loopback CDP connection without overclaiming", async () => {
  const server = await startCdpServer();
  const manager = createCdpConnectionManager({ reconnect: { enabled: false } });
  try {
    const connection = await manager.connect(`ws://127.0.0.1:${server.port}/devtools/browser/probe`);
    const result = await detectCapabilities({
      send: (method, params) => manager.send(connection.connectionId, method, params, { timeoutMs: 2_000 }),
      now: () => new Date(FIXED_NOW),
    });
    assert.deepEqual(result.summary, { supported: 17, unsupported: 0, unknown: 0, "not-tested": 7 });
    assertEvidenceBacked(result.profile);
    assert.equal(manager.get(connection.connectionId).state, "open");
    assert.equal(manager.get(connection.connectionId).protocolErrors, 0);
    const released = manager.release(connection.connectionId);
    assert.equal(released.state, "released");
  } finally {
    manager.shutdown();
    await server.close();
  }
});
