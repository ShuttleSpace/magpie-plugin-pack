import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import {
  ContractError,
  ERROR_CODES,
  assertBrowserSession,
  createBrowserSessionManager,
  createCdpConnectionManager,
  normalizeSessionStatus,
} from "../src/index.js";

function contractError(code, message) {
  return new ContractError(code, message);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function createFakes({ launchImpl = null, sendImpl = null, connectImpl = null } = {}) {
  const processListeners = new Set();
  const cdpListeners = new Set();
  const processes = new Map();
  const connections = new Map();
  const launched = [];
  const stopped = [];
  const released = [];
  const sendCalls = [];
  const pendingSends = new Map();
  let processSeq = 0;
  let connectionSeq = 0;

  const processManager = {
    async launch(input) {
      if (launchImpl) return launchImpl(input, defaultLaunch);
      return defaultLaunch(input);
    },
    async stop(processId) {
      if (!processes.has(processId)) throw contractError(ERROR_CODES.PROCESS_NOT_FOUND, "process not found");
      processes.delete(processId);
      stopped.push(processId);
      return { processId, state: "exited" };
    },
    subscribe(listener) {
      processListeners.add(listener);
      return () => processListeners.delete(listener);
    },
  };
  function defaultLaunch({ engineId, profileId }) {
    const process = {
      processId: `bproc_${++processSeq}`,
      engineId,
      engineVersion: "1.0.0",
      profileId,
      profileDirectory: `/tmp/nest-profiles/${profileId}`,
      pid: 4000 + processSeq,
      state: "running",
    };
    processes.set(process.processId, process);
    launched.push({ engineId, profileId });
    return process;
  }

  const cdpManager = {
    async connect(endpoint, { processId } = {}) {
      if (connectImpl) return connectImpl(endpoint, { processId }, defaultConnect);
      return defaultConnect(endpoint, { processId });
    },
    send(connectionId, method, params, options) {
      sendCalls.push({ connectionId, method, params });
      if (!connections.has(connectionId) || connections.get(connectionId).released) {
        return Promise.reject(contractError(ERROR_CODES.CDP_DISCONNECTED, "connection released"));
      }
      if (sendImpl) return sendImpl(connectionId, method, params, options, defaultSend, { holdSend, resolvePending });
      return defaultSend(connectionId, method, params);
    },
    release(connectionId) {
      const connection = connections.get(connectionId);
      if (!connection) throw contractError(ERROR_CODES.CDP_CONNECTION_NOT_FOUND, "connection not found");
      connection.released = true;
      released.push(connectionId);
      for (const [key, pending] of pendingSends) {
        if (pending.connectionId !== connectionId) continue;
        pendingSends.delete(key);
        pending.reject(contractError(ERROR_CODES.CDP_DISCONNECTED, "connection released"));
      }
      for (const listener of [...cdpListeners]) listener({ event: "released", connectionId, state: "released", at: new Date().toISOString() });
      return { connectionId, state: "released" };
    },
    subscribe(listener) {
      cdpListeners.add(listener);
      return () => cdpListeners.delete(listener);
    },
  };
  function defaultConnect(endpoint, { processId } = {}) {
    const connection = { connectionId: `bcdp_${++connectionSeq}`, endpoint, processId, released: false };
    connections.set(connection.connectionId, connection);
    return { connectionId: connection.connectionId, state: "open" };
  }
  function defaultSend(connectionId, method, params = {}) {
    if (method === "Page.enable") return Promise.resolve({});
    if (method === "Page.navigate") return Promise.resolve({ frameId: "frame-1", loaderId: "loader-1" });
    if (method === "Runtime.evaluate") return Promise.resolve({ result: { type: "number", value: 2 } });
    if (method === "Page.captureScreenshot") return Promise.resolve({ data: "aW1hZ2U=" });
    if (method === "Browser.close") return Promise.resolve({});
    return Promise.resolve({});
  }
  function holdSend(connectionId, key, method, params) {
    const d = deferred();
    pendingSends.set(key, { connectionId, ...d });
    return d.promise;
  }
  function resolvePending(connectionId, result) {
    for (const [key, pending] of pendingSends) {
      if (pending.connectionId !== connectionId) continue;
      pendingSends.delete(key);
      pending.resolve(result);
      return true;
    }
    return false;
  }
  function pendingCount(connectionId) {
    let count = 0;
    for (const pending of pendingSends.values()) if (pending.connectionId === connectionId) count += 1;
    return count;
  }

  return {
    processManager,
    cdpManager,
    launched,
    stopped,
    released,
    sendCalls,
    connections,
    holdSend,
    resolvePending,
    pendingCount,
    emitProcess(processId, event) {
      for (const listener of [...processListeners]) {
        listener({ type: "process", event, process: { processId, state: event === "exited" ? "exited" : event === "crashed" ? "crashed" : "failed" } });
      }
    },
    emitCdp(event, connectionId, extra = {}) {
      for (const listener of [...cdpListeners]) {
        listener({ event, connectionId, state: event, ...extra, at: new Date().toISOString() });
      }
    },
    processListenerCount: () => processListeners.size,
    cdpListenerCount: () => cdpListeners.size,
  };
}

const ENDPOINT = async ({ processId }) => `ws://127.0.0.1:1/devtools/browser/${processId}`;

function makeManager(fakes, overrides = {}) {
  return createBrowserSessionManager({
    processManager: fakes.processManager,
    cdpManager: fakes.cdpManager,
    resolveCdpEndpoint: ENDPOINT,
    ...overrides,
  });
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("session lifecycle starts isolated processes and connections and emits ordered events", async () => {
  const fakes = createFakes();
  const manager = makeManager(fakes);
  const events = [];
  manager.subscribe((event) => events.push(event));

  const a = manager.createSession({ engineId: "chrome-for-testing" });
  const b = manager.createSession({ engineId: "chrome-for-testing" });
  assertBrowserSession(a);
  assertBrowserSession(b);
  assert.notEqual(a.browserSessionId, b.browserSessionId);
  assert.match(a.browserSessionId, /^bsess_/);
  assert.deepEqual(manager.get(a.browserSessionId), {
    browserSessionId: a.browserSessionId,
    browserProfileId: manager.get(a.browserSessionId).browserProfileId,
    engineId: "chrome-for-testing",
    status: "queued",
    ready: false,
    code: null,
  });
  normalizeSessionStatus(manager.get(a.browserSessionId));
  assert.equal(manager.get("bsess_missing"), undefined);
  assert.equal(fakes.launched.length, 0);

  const snapshotA = await a.start();
  const snapshotB = await b.start();
  assert.equal(snapshotA.status, "ready");
  assert.equal(snapshotA.ready, true);
  assert.equal(snapshotB.status, "ready");
  assert.notEqual(snapshotA.browserProfileId, snapshotB.browserProfileId);
  assert.equal(fakes.launched.length, 2);
  assert.notEqual(fakes.launched[0].profileId, fakes.launched[1].profileId);
  assert.equal(fakes.connections.size, 2);

  const again = await a.start();
  assert.equal(again.status, "ready");
  assert.equal(fakes.launched.length, 2);

  assert.deepEqual(
    events.filter((event) => event.detail.browserSessionId === a.browserSessionId).map((event) => event.name),
    ["session.queued", "session.started", "session.ready"],
  );
  for (const event of events) {
    assert.equal(event.detail.browserProfileId.length > 0, true);
    assert.equal("token" in event.detail, false);
    assert.equal("processId" in event.detail, false);
    assert.equal("connectionId" in event.detail, false);
  }
  assert.equal(fakes.processListenerCount(), 2);
  assert.equal(fakes.cdpListenerCount(), 2);

  await manager.shutdown();
  assert.equal(manager.list().every((snapshot) => snapshot.status === "closed"), true);
  assert.equal(fakes.processListenerCount(), 0);
  assert.equal(fakes.cdpListenerCount(), 0);
});

test("operations map to CDP calls, stay serialized per session, and reject invalid input", async () => {
  const longDeferred = deferred();
  const sendImpl = (connectionId, method, params, _options, defaultSend) => {
    if (method === "Runtime.evaluate" && params.expression === "throw") {
      return Promise.resolve({ exceptionDetails: { text: "boom" } });
    }
    if (method === "Runtime.evaluate" && params.expression === "long") {
      return longDeferred.promise;
    }
    if (method === "Page.navigate" && params.url.includes("error")) {
      return Promise.resolve({ frameId: "f", errorText: "net::ERR_NAME_NOT_RESOLVED" });
    }
    return defaultSend(connectionId, method, params);
  };
  const fakes = createFakes({ sendImpl });
  const manager = makeManager(fakes);
  const session = manager.createSession({ engineId: "chrome-for-testing" });

  await assert.rejects(session.navigate({ url: "https://example.com" }), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);
  await assert.rejects(session.evaluate({ expression: "1 + 1" }), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);
  await assert.rejects(session.screenshot(), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);
  await session.start();

  await assert.rejects(session.navigate({ url: "javascript:alert(1)" }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  await assert.rejects(session.navigate({ url: "/relative" }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  await assert.rejects(session.navigate({}), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  assert.equal(manager.get(session.browserSessionId).status, "ready");

  const navigation = await session.navigate({ url: "https://example.com/page" });
  assert.deepEqual(navigation, { url: "https://example.com/page", frameId: "frame-1", loaderId: "loader-1" });
  const navigationMethods = fakes.sendCalls.filter((call) => call.method === "Page.navigate" || call.method === "Page.enable").map((call) => call.method);
  assert.deepEqual(navigationMethods, ["Page.enable", "Page.navigate"]);

  const value = await session.evaluate({ expression: "1 + 1" });
  assert.deepEqual(value, { type: "number", value: 2 });
  const image = await session.screenshot();
  assert.deepEqual(image, { format: "png", data: "aW1hZ2U=" });
  assert.equal(JSON.stringify(manager.list()).includes("aW1hZ2U="), false);

  await assert.rejects(session.evaluate({ expression: "   " }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  await assert.rejects(session.evaluate({}), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  await assert.rejects(session.screenshot({ format: "gif" }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  await assert.rejects(session.evaluate({ expression: "throw" }), (error) => error.code === ERROR_CODES.SESSION_OPERATION_FAILED);
  assert.equal(manager.get(session.browserSessionId).status, "ready");
  await assert.rejects(session.navigate({ url: "https://error.example" }), (error) => error.code === ERROR_CODES.SESSION_OPERATION_FAILED);
  assert.equal(manager.get(session.browserSessionId).status, "ready");

  const pending = session.evaluate({ expression: "long" });
  assert.equal(manager.get(session.browserSessionId).status, "busy");
  assert.equal(manager.get(session.browserSessionId).ready, false);
  await assert.rejects(session.evaluate({ expression: "other" }), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);
  await assert.rejects(session.navigate({ url: "https://example.com" }), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);
  longDeferred.resolve({ result: { type: "string", value: "done" } });
  const pendingResult = await pending;
  assert.deepEqual(pendingResult, { type: "string", value: "done" });
  assert.equal(manager.get(session.browserSessionId).status, "ready");
});

test("close and terminate release CDP, stop processes, and are idempotent", async () => {
  const fakes = createFakes();
  const manager = makeManager(fakes);
  const events = [];
  manager.subscribe((event) => events.push(event));

  const neverStarted = manager.createSession({ engineId: "lightpanda" });
  const queuedClosed = await neverStarted.close();
  assert.equal(queuedClosed.status, "closed");
  assert.equal(fakes.launched.length, 0);
  await assert.rejects(neverStarted.start(), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);

  const session = manager.createSession({ engineId: "chrome-for-testing" });
  await session.start();
  const [connectionId] = fakes.connections.keys();
  const processId = fakes.connections.get(connectionId).processId;
  const closed = await session.close();
  assert.equal(closed.status, "closed");
  assert.equal(closed.ready, false);
  assert.equal(fakes.sendCalls.some((call) => call.connectionId === connectionId && call.method === "Browser.close"), true);
  assert.equal(fakes.released.includes(connectionId), true);
  assert.equal(fakes.stopped.length, 1);
  assert.equal(fakes.processListenerCount(), 0);
  assert.equal(fakes.cdpListenerCount(), 0);
  assert.equal(events.filter((event) => event.name === "session.closed" && event.detail.browserSessionId === session.browserSessionId).length, 1);

  const closedAgain = await session.close();
  assert.equal(closedAgain.status, "closed");
  assert.equal(fakes.stopped.length, 1);
  const failedBefore = events.filter((event) => event.name === "session.failed").length;
  fakes.emitProcess(processId, "crashed");
  await tick();
  assert.equal(manager.get(session.browserSessionId).status, "closed");
  assert.equal(events.filter((event) => event.name === "session.failed").length, failedBefore);
  await assert.rejects(session.navigate({ url: "https://example.com" }), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);
  await assert.rejects(session.evaluate({ expression: "1" }), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);
  await assert.rejects(session.screenshot(), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);

  const terminated = manager.createSession({ engineId: "chrome-for-testing" });
  await terminated.start();
  fakes.sendCalls.length = 0;
  const terminatedSnapshot = await terminated.terminate();
  assert.equal(terminatedSnapshot.status, "closed");
  assert.equal(fakes.sendCalls.some((call) => call.method === "Browser.close"), false);
  assert.equal(fakes.stopped.length, 2);
  const closedEvent = events.filter((event) => event.name === "session.closed" && event.detail.browserSessionId === terminated.browserSessionId).pop();
  assert.equal(closedEvent.detail.code, "SESSION_TERMINATED");
});

test("close during starting waits for start to settle and still cleans up", async () => {
  const launchGate = deferred();
  const fakes = createFakes({
    launchImpl: async (input, defaultLaunch) => {
      const process = defaultLaunch(input);
      await launchGate.promise;
      return process;
    },
  });
  const manager = makeManager(fakes);
  const session = manager.createSession({ engineId: "obscura" });
  const startPromise = session.start();
  assert.equal(manager.get(session.browserSessionId).status, "starting");
  const closePromise = session.close();
  launchGate.resolve();
  const [startSnapshot, closeSnapshot] = await Promise.all([startPromise, closePromise]);
  assert.equal(startSnapshot.status, "closed");
  assert.equal(closeSnapshot.status, "closed");
  assert.equal(fakes.stopped.length, 1);
  assert.equal(fakes.released.length, 1);
  assert.equal(fakes.processListenerCount(), 0);
  assert.equal(fakes.cdpListenerCount(), 0);
});

test("start failures and resource losses stop processes, release connections and fail honestly", async () => {
  const fakes = createFakes();
  const badEndpoint = makeManager(fakes, {
    resolveCdpEndpoint: async () => { throw contractError(ERROR_CODES.CDP_ENDPOINT_INVALID, "endpoint invalid"); },
  });
  const failedStart = badEndpoint.createSession({ engineId: "chrome-for-testing" });
  await assert.rejects(failedStart.start(), (error) => error.code === ERROR_CODES.CDP_ENDPOINT_INVALID);
  assert.equal(badEndpoint.get(failedStart.browserSessionId).status, "failed");
  assert.equal(badEndpoint.get(failedStart.browserSessionId).code, ERROR_CODES.CDP_ENDPOINT_INVALID);
  assert.equal(fakes.stopped.length, 1);
  assert.equal(fakes.released.length, 0);
  await assert.rejects(failedStart.evaluate({ expression: "1" }), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);
  const failedClose = await failedStart.close();
  assert.equal(failedClose.status, "closed");

  const handshakeFakes = createFakes({
    connectImpl: async () => { throw contractError(ERROR_CODES.CDP_CONNECT_FAILED, "handshake failed"); },
  });
  const handshakeManager = makeManager(handshakeFakes);
  const handshakeFailure = handshakeManager.createSession({ engineId: "chrome-for-testing" });
  await assert.rejects(handshakeFailure.start(), (error) => error.code === ERROR_CODES.CDP_CONNECT_FAILED);
  assert.equal(handshakeManager.get(handshakeFailure.browserSessionId).status, "failed");
  assert.equal(handshakeFakes.stopped.length, 1);
  assert.equal(handshakeFakes.processListenerCount(), 0);
  assert.equal(handshakeFakes.cdpListenerCount(), 0);

  const crashFakes = createFakes();
  const crashManager = makeManager(crashFakes);
  const crashEvents = [];
  crashManager.subscribe((event) => crashEvents.push(event));
  const crashing = crashManager.createSession({ engineId: "chrome-for-testing" });
  await crashing.start();
  const [processId] = [...crashFakes.connections.keys()].map((id) => crashFakes.connections.get(id).processId);
  const [connectionId] = crashFakes.connections.keys();
  crashFakes.emitProcess(processId, "crashed");
  await tick();
  const crashed = crashManager.get(crashing.browserSessionId);
  assert.equal(crashed.status, "failed");
  assert.equal(crashed.code, "PROCESS_CRASHED");
  assert.equal(crashFakes.released.includes(connectionId), true);
  assert.equal(crashEvents.filter((event) => event.name === "session.failed").length, 1);
  await assert.rejects(crashing.evaluate({ expression: "1" }), (error) => error.code === ERROR_CODES.SESSION_INVALID_STATE);

  const cdpFakes = createFakes();
  const cdpLossManager = makeManager(cdpFakes);
  const cdpLoss = cdpLossManager.createSession({ engineId: "chrome-for-testing" });
  await cdpLoss.start();
  const [cdpConnectionId] = cdpFakes.connections.keys();
  cdpFakes.emitCdp("failed", cdpConnectionId, { code: "CDP_RECONNECT_EXHAUSTED" });
  await tick();
  const cdpFailed = cdpLossManager.get(cdpLoss.browserSessionId);
  assert.equal(cdpFailed.status, "failed");
  assert.equal(cdpFailed.code, "CDP_RECONNECT_EXHAUSTED");
  assert.equal(cdpFakes.stopped.length, 1);
  assert.equal(cdpLossManager.list().filter((snapshot) => snapshot.status === "failed").length, 1);
});

test("concurrent sessions stay isolated when one cancels its in-flight stream", async () => {
  const sendImpl = (connectionId, method, params, _options, _defaultSend, helpers) => {
    if (method !== "Runtime.evaluate") return Promise.resolve({});
    return helpers.holdSend(connectionId, `eval-${connectionId}`, method, params);
  };
  const fakes = createFakes({ sendImpl });
  const manager = makeManager(fakes);
  const sessionA = manager.createSession({ engineId: "chrome-for-testing" });
  const sessionB = manager.createSession({ engineId: "chrome-for-testing" });
  await sessionA.start();
  await sessionB.start();
  const [[idA, connA], [idB, connB]] = [...fakes.connections.entries()];
  assert.notEqual(connA.processId, connB.processId);

  const pendingA = sessionA.evaluate({ expression: "stream-a" });
  const pendingB = sessionB.evaluate({ expression: "stream-b" });
  assert.equal(manager.get(sessionA.browserSessionId).status, "busy");
  assert.equal(manager.get(sessionB.browserSessionId).status, "busy");
  assert.equal(fakes.pendingCount(idA), 1);
  assert.equal(fakes.pendingCount(idB), 1);

  const closePromise = sessionA.terminate();
  await assert.rejects(pendingA, (error) => error.code === ERROR_CODES.CDP_DISCONNECTED);
  const closedA = await closePromise;
  assert.equal(closedA.status, "closed");
  assert.equal(fakes.released.includes(idA), true);
  assert.equal(fakes.released.includes(idB), false);
  assert.equal(manager.get(sessionB.browserSessionId).status, "busy");

  assert.equal(fakes.resolvePending(idB, { result: { type: "string", value: "stream-b-result" } }), true);
  const resultB = await pendingB;
  assert.deepEqual(resultB, { type: "string", value: "stream-b-result" });
  assert.equal(manager.get(sessionB.browserSessionId).status, "ready");
  assert.equal(fakes.stopped.length, 1);
});

test("session manager validates dependencies and engine ids", () => {
  const fakes = createFakes();
  assert.throws(
    () => createBrowserSessionManager({ cdpManager: fakes.cdpManager, resolveCdpEndpoint: ENDPOINT }),
    (error) => error.code === ERROR_CODES.INVALID_CONTRACT,
  );
  assert.throws(
    () => createBrowserSessionManager({ processManager: fakes.processManager, resolveCdpEndpoint: ENDPOINT }),
    (error) => error.code === ERROR_CODES.INVALID_CONTRACT,
  );
  assert.throws(
    () => createBrowserSessionManager({ processManager: fakes.processManager, cdpManager: fakes.cdpManager }),
    (error) => error.code === ERROR_CODES.INVALID_CONTRACT,
  );
  const manager = makeManager(fakes);
  assert.throws(() => manager.createSession(), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  assert.throws(() => manager.createSession({ engineId: "unknown-engine" }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  assert.throws(() => manager.createSession({ engineId: "chrome-for-testing", profileId: "bad" }), (error) => error.code === ERROR_CODES.INVALID_SESSION_ID);
  assert.throws(() => manager.subscribe("nope"), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  const session = manager.createSession({ engineId: "chrome-for-testing" });
  assert.match(session.browserSessionId, /^bsess_/);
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
  const methods = [];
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
        methods.push(message.method);
        let result = {};
        if (message.method === "Browser.getVersion") result = { protocolVersion: "1.3", product: "MockCDP/1.0" };
        else if (message.method === "Page.navigate") result = { frameId: "live-frame", loaderId: "live-loader" };
        else if (message.method === "Runtime.evaluate") result = { result: { type: "number", value: 2 } };
        else if (message.method === "Page.captureScreenshot") result = { data: "bGl2ZQ==" };
        socket.write(encodeTextFrame(JSON.stringify({ id: message.id, result })));
      }
    });
    socket.on("close", () => {});
    socket.on("error", () => {});
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({
      port: server.address().port,
      methods,
      close: () => new Promise((done) => server.close(done)),
    }));
  });
}

test("session manager works end-to-end over a real loopback CDP connection", async () => {
  const server = await startCdpServer();
  const fakes = createFakes();
  const cdpManager = createCdpConnectionManager({ reconnect: { enabled: false } });
  const manager = createBrowserSessionManager({
    processManager: fakes.processManager,
    cdpManager,
    resolveCdpEndpoint: async ({ processId }) => `ws://127.0.0.1:${server.port}/devtools/browser/${processId}`,
  });
  try {
    const session = manager.createSession({ engineId: "chrome-for-testing" });
    const ready = await session.start();
    assert.equal(ready.status, "ready");
    assert.equal(cdpManager.openCount(), 1);

    const nav = await session.navigate({ url: "https://example.com" });
    assert.equal(nav.frameId, "live-frame");
    assert.equal(nav.loaderId, "live-loader");
    assert.deepEqual(await session.evaluate({ expression: "1 + 1" }), { type: "number", value: 2 });
    assert.deepEqual(await session.screenshot({ format: "png" }), { format: "png", data: "bGl2ZQ==" });

    const closed = await session.close();
    assert.equal(closed.status, "closed");
    assert.equal(cdpManager.openCount(), 0);
    assert.equal(server.methods.includes("Browser.close"), true);
    assert.deepEqual(
      server.methods.filter((method) => ["Page.enable", "Page.navigate", "Runtime.evaluate", "Page.captureScreenshot", "Browser.close"].includes(method)),
      ["Page.enable", "Page.navigate", "Runtime.evaluate", "Page.captureScreenshot", "Browser.close"],
    );
    assert.equal(fakes.stopped.length, 1);
  } finally {
    cdpManager.shutdown();
    await server.close();
  }
});
