import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import {
  CDP_CONNECTION_STATES,
  CDP_EVENT_NAMES,
  ERROR_CODES,
  createCdpConnectionManager,
  isLoopbackCdpHost,
  normalizeCdpEndpoint,
} from "../src/index.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, { timeoutMs = 3_000, intervalMs = 10 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await sleep(intervalMs);
  }
  return false;
}

function expectCode(error, code) {
  assert.equal(error.code, code);
  return true;
}

function acceptKey(key) {
  return createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
}

function encodeFrame(opcode, payload) {
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length < 65_536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, payload]);
}

function encodeTextFrame(text) {
  return encodeFrame(0x1, Buffer.from(text, "utf8"));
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
  if (mask) {
    for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index % 4];
  }
  return { opcode, payload, consumed: offset + length };
}

function startWsServer({ onConnection, handleMessage } = {}) {
  const connections = [];
  const server = http.createServer((request, response) => {
    response.writeHead(426);
    response.end();
  });
  server.on("upgrade", (request, socket) => {
    const key = request.headers["sec-websocket-key"];
    if (!key) {
      socket.destroy();
      return;
    }
    socket.write([
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${acceptKey(key)}`,
      "",
      "",
    ].join("\r\n"));
    const connection = {
      index: connections.length,
      sockets: socket,
      messages: [],
      closed: false,
      sendMessage(payload) {
        if (!connection.closed && !socket.destroyed) socket.write(encodeTextFrame(JSON.stringify(payload)));
      },
      close() {
        if (connection.closed) return;
        connection.closed = true;
        try { socket.end(encodeFrame(0x8, Buffer.alloc(0))); } catch { /* already closed */ }
      },
    };
    connections.push(connection);
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const frame = decodeFrame(buffer);
        if (!frame) break;
        buffer = buffer.subarray(frame.consumed);
        if (frame.opcode === 0x8) {
          connection.closed = true;
          socket.end();
          return;
        }
        if (frame.opcode === 0x9) {
          socket.write(encodeFrame(0xa, frame.payload));
          continue;
        }
        if (frame.opcode !== 0x1) continue;
        let message;
        try { message = JSON.parse(frame.payload.toString("utf8")); } catch { continue; }
        connection.messages.push(message);
        if (handleMessage && handleMessage(connection, message) === false) continue;
        if (message.id !== undefined) {
          if (message.method === "Browser.getVersion") {
            connection.sendMessage({ id: message.id, result: { protocolVersion: "1.3", product: "MockCDP/1.0", revision: "test" } });
          } else {
            connection.sendMessage({ id: message.id, result: { ok: true } });
          }
        }
      }
    });
    socket.on("close", () => { connection.closed = true; });
    socket.on("error", () => {});
    onConnection?.(connection);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        port: server.address().port,
        connections,
        async close() {
          for (const connection of connections) {
            try { connection.sockets.destroy(); } catch { /* already closed */ }
          }
          await new Promise((done) => server.close(done));
        },
      });
    });
  });
}

function makeFakeWebSocket() {
  const handlers = new Map();
  return {
    sent: [],
    closed: false,
    addEventListener(name, fn) { handlers.set(name, fn); },
    send(payload) { this.sent.push(payload); },
    close() { this.closed = true; handlers.get("close")?.(); },
    emitOpen() { handlers.get("open")?.(); },
  };
}

test("CDP endpoint validation accepts loopback only and rejects credentials without echoing the URL", () => {
  for (const host of ["localhost", "127.0.0.1", "127.0.0.2", "[::1]"]) {
    assert.equal(isLoopbackCdpHost(host), true);
  }
  for (const host of ["0.0.0.0", "::", "example.com", "192.168.1.10", "10.0.0.1", "[::]", "localhost."]) {
    assert.equal(isLoopbackCdpHost(host), false);
  }
  const accepted = normalizeCdpEndpoint("ws://127.0.0.1:9222/devtools/browser/abc");
  assert.equal(accepted.host, "127.0.0.1");
  assert.equal(accepted.port, 9222);
  assert.equal(normalizeCdpEndpoint("ws://localhost:9222").port, 9222);
  assert.equal(normalizeCdpEndpoint("wss://[::1]:9222/x").secure, true);

  assert.throws(() => normalizeCdpEndpoint("ws://0.0.0.0:9222/devtools/browser/x"), (error) => expectCode(error, ERROR_CODES.CDP_ENDPOINT_NOT_LOOPBACK));
  assert.throws(() => normalizeCdpEndpoint("ws://example.com:9222/x"), (error) => expectCode(error, ERROR_CODES.CDP_ENDPOINT_NOT_LOOPBACK));
  assert.throws(() => normalizeCdpEndpoint("ws://[::]:9222/x"), (error) => expectCode(error, ERROR_CODES.CDP_ENDPOINT_NOT_LOOPBACK));
  assert.throws(() => normalizeCdpEndpoint("http://127.0.0.1:9222/x"), (error) => expectCode(error, ERROR_CODES.CDP_ENDPOINT_INVALID));
  assert.throws(() => normalizeCdpEndpoint("ws://127.0.0.1/x"), (error) => expectCode(error, ERROR_CODES.CDP_ENDPOINT_INVALID));
  assert.throws(() => normalizeCdpEndpoint("ws://127.0.0.1:9222/x#frag"), (error) => expectCode(error, ERROR_CODES.CDP_ENDPOINT_INVALID));
  assert.throws(() => normalizeCdpEndpoint("not a url"), (error) => expectCode(error, ERROR_CODES.CDP_ENDPOINT_INVALID));
  assert.throws(() => normalizeCdpEndpoint(123), (error) => expectCode(error, ERROR_CODES.CDP_ENDPOINT_INVALID));
  let credentialError;
  try { normalizeCdpEndpoint("ws://user:s3cr3t-pass@127.0.0.1:9222/x"); } catch (error) { credentialError = error; }
  assert.equal(credentialError.code, ERROR_CODES.CDP_ENDPOINT_INVALID);
  assert.equal(credentialError.message.includes("s3cr3t-pass"), false);
  assert.equal(credentialError.message.includes("127.0.0.1"), false);
  assert.deepEqual(CDP_CONNECTION_STATES, ["connecting", "open", "disconnected", "reconnecting", "released", "failed"]);
  assert.equal(CDP_EVENT_NAMES.includes("reconnected"), true);
});

test("real loopback CDP connection handshakes, sends requests, redacts secrets and releases", async () => {
  const server = await startWsServer({
    handleMessage(connection, message) {
      if (message.method === "Mock.echo") {
        connection.sendMessage({ id: message.id, result: { value: message.params.value } });
        return false;
      }
      if (message.method === "Mock.fail") {
        connection.sendMessage({ id: message.id, error: { code: -32000, message: "boom DEBUG-UUID-SECRET query-secret-999" } });
        return false;
      }
      if (message.method === "Mock.drop") return false;
      return undefined;
    },
  });
  const events = [];
  const protocolEvents = [];
  const manager = createCdpConnectionManager({ reconnect: { enabled: false } });
  const unsubscribe = manager.subscribe((event) => events.push(event));
  const unsubscribeEvents = manager.onEvent((event) => protocolEvents.push(event));
  const endpoint = `ws://127.0.0.1:${server.port}/devtools/browser/DEBUG-UUID-SECRET?token=query-secret-999`;
  try {
    const snapshot = await manager.connect(endpoint, { processId: "process-a" });
    assert.equal(snapshot.state, "open");
    assert.equal(snapshot.processId, "process-a");
    assert.equal("endpoint" in snapshot, false);
    assert.equal("url" in snapshot, false);
    const connectionId = snapshot.connectionId;
    assert.match(connectionId, /^cdp_[a-f0-9]{32}$/);

    const echoed = await manager.send(connectionId, "Mock.echo", { value: 42 });
    assert.deepEqual(echoed, { value: 42 });

    await assert.rejects(manager.send(connectionId, "Mock.fail"), (error) => {
      assert.equal(error.code, ERROR_CODES.CDP_PROTOCOL_ERROR);
      assert.equal(error.message.includes("DEBUG-UUID-SECRET"), false);
      assert.equal(error.message.includes("query-secret-999"), false);
      assert.equal(error.message.includes("[redacted]"), true);
      return true;
    });
    await assert.rejects(manager.send(connectionId, "Mock.drop", {}, { timeoutMs: 40 }), (error) => {
      assert.equal(error.code, ERROR_CODES.CDP_REQUEST_TIMEOUT);
      assert.equal(error.retryable, true);
      assert.equal(error.indeterminate, true);
      return true;
    });
    await assert.rejects(manager.send(connectionId, "bad method"), (error) => expectCode(error, ERROR_CODES.CDP_REQUEST_INVALID));
    await assert.rejects(manager.send(connectionId, "Mock.echo", [1, 2]), (error) => expectCode(error, ERROR_CODES.CDP_REQUEST_INVALID));
    const circular = {};
    circular.self = circular;
    await assert.rejects(manager.send(connectionId, "Mock.echo", { circular }), (error) => expectCode(error, ERROR_CODES.CDP_REQUEST_INVALID));
    await assert.rejects(manager.send("cdp_" + "0".repeat(32), "Mock.echo"), (error) => expectCode(error, ERROR_CODES.CDP_NOT_CONNECTED));

    server.connections[0].sendMessage({ method: "Page.loadEventFired", params: { timestamp: 1 } });
    assert.equal(await waitFor(() => protocolEvents.length === 1), true);
    assert.equal(protocolEvents[0].method, "Page.loadEventFired");
    assert.equal(manager.get(connectionId).protocolErrors, 0);

    const released = manager.release(connectionId);
    assert.equal(released.state, "released");
    await assert.rejects(manager.send(connectionId, "Mock.echo"), (error) => expectCode(error, ERROR_CODES.CDP_DISCONNECTED));
    assert.equal(manager.release(connectionId).state, "released");

    const serialized = JSON.stringify({ snapshots: manager.list(), events });
    assert.equal(serialized.includes("DEBUG-UUID-SECRET"), false);
    assert.equal(serialized.includes("query-secret-999"), false);
    assert.equal(serialized.includes(`:${server.port}`), false);
    assert.equal(events.filter((event) => event.event === "released").length, 1);
    assert.deepEqual(events.map((event) => event.event), ["connecting", "open", "released"]);
  } finally {
    unsubscribe();
    unsubscribeEvents();
    manager.shutdown();
    await server.close();
  }
});

test("disconnect during a request rejects it, reconnects once and never replays the command", async () => {
  const server = await startWsServer({
    onConnection(connection) {
      if (connection.index === 0) {
        connection.close = () => {
          connection.closed = true;
          connection.sockets.destroy();
        };
      }
    },
    handleMessage(connection, message) {
      if (message.method === "Page.enable") {
        connection.close();
        return false;
      }
      return undefined;
    },
  });
  const events = [];
  const manager = createCdpConnectionManager({ reconnect: { enabled: true, maxAttempts: 2, baseDelayMs: 10, maxDelayMs: 20 } });
  manager.subscribe((event) => events.push(event));
  try {
    const snapshot = await manager.connect(`ws://127.0.0.1:${server.port}/devtools/browser/x`);
    const connectionId = snapshot.connectionId;
    const pending = manager.send(connectionId, "Page.enable");
    await assert.rejects(pending, (error) => {
      assert.equal(error.code, ERROR_CODES.CDP_DISCONNECTED);
      assert.equal(error.indeterminate, true);
      return true;
    });
    assert.equal(await waitFor(() => manager.get(connectionId).state === "open" && manager.get(connectionId).reconnectAttempts === 1), true);
    const after = manager.get(connectionId);
    assert.equal(after.state, "open");
    assert.equal(after.reconnectAttempts, 1);
    assert.equal(after.lastError, null);
    assert.deepEqual(events.map((event) => event.event), ["connecting", "open", "disconnected", "reconnecting", "reconnected"]);
    assert.equal(events[3].attempt, 1);

    assert.equal(server.connections.length, 2);
    assert.deepEqual(server.connections[0].messages.map((message) => message.method), ["Browser.getVersion", "Page.enable"]);
    assert.deepEqual(server.connections[1].messages.map((message) => message.method), ["Browser.getVersion"]);
    const result = await manager.send(connectionId, "Runtime.evaluate", { expression: "1+1" });
    assert.equal(result.ok, true);
  } finally {
    manager.shutdown();
    await server.close();
  }
});

test("reconnect is bounded and fails closed when attempts are exhausted or disabled", async () => {
  const exhaustedServer = await startWsServer({
    onConnection(connection) {
      if (connection.index > 0) connection.close();
    },
    handleMessage(connection, message) {
      if (message.method === "Page.enable") {
        connection.close();
        return false;
      }
      return undefined;
    },
  });
  const exhaustedManager = createCdpConnectionManager({ reconnect: { enabled: true, maxAttempts: 1, baseDelayMs: 5, maxDelayMs: 10 } });
  const exhaustedEvents = [];
  exhaustedManager.subscribe((event) => exhaustedEvents.push(event));
  try {
    const snapshot = await exhaustedManager.connect(`ws://127.0.0.1:${exhaustedServer.port}/devtools/browser/a`);
    const connectionId = snapshot.connectionId;
    await assert.rejects(exhaustedManager.send(connectionId, "Page.enable"), (error) => expectCode(error, ERROR_CODES.CDP_DISCONNECTED));
    assert.equal(await waitFor(() => exhaustedManager.get(connectionId).state === "failed"), true);
    const state = exhaustedManager.get(connectionId);
    assert.equal(state.lastError.code, ERROR_CODES.CDP_CONNECT_FAILED);
    assert.equal(state.reconnectAttempts, 1);
    const names = exhaustedEvents.map((event) => event.event);
    assert.equal(names.includes("disconnected"), true);
    assert.equal(names.includes("failed"), true);
    assert.equal(exhaustedEvents.filter((event) => event.event === "reconnecting").length, 1);
    assert.equal(exhaustedEvents.filter((event) => event.event === "reconnected").length, 0);
    assert.equal(exhaustedServer.connections.length, 2);
    assert.equal(exhaustedManager.get("cdp_" + "1".repeat(32)), undefined);
  } finally {
    exhaustedManager.shutdown();
    await exhaustedServer.close();
  }

  const disabledServer = await startWsServer({
    handleMessage(connection, message) {
      if (message.method === "Page.enable") {
        connection.close();
        return false;
      }
      return undefined;
    },
  });
  const disabledManager = createCdpConnectionManager({ reconnect: { enabled: false, maxAttempts: 5 } });
  const disabledEvents = [];
  disabledManager.subscribe((event) => disabledEvents.push(event));
  try {
    const snapshot = await disabledManager.connect(`ws://127.0.0.1:${disabledServer.port}/devtools/browser/b`);
    await assert.rejects(disabledManager.send(snapshot.connectionId, "Page.enable"), (error) => expectCode(error, ERROR_CODES.CDP_DISCONNECTED));
    assert.equal(await waitFor(() => disabledManager.get(snapshot.connectionId).state === "failed"), true);
    assert.equal(disabledManager.get(snapshot.connectionId).lastError.code, ERROR_CODES.CDP_DISCONNECTED);
    assert.equal(disabledManager.get(snapshot.connectionId).reconnectAttempts, 0);
    assert.deepEqual(disabledEvents.map((event) => event.event), ["connecting", "open", "disconnected", "failed"]);
    await sleep(30);
    assert.equal(disabledServer.connections.length, 1);
  } finally {
    disabledManager.shutdown();
    await disabledServer.close();
  }
});

test("releasing one connection aborts only its pending request and never affects a concurrent session", async () => {
  const server = await startWsServer({
    handleMessage(connection, message) {
      if (message.method === "Mock.hang") return false;
      return undefined;
    },
  });
  const manager = createCdpConnectionManager({ reconnect: { enabled: false } });
  const events = [];
  manager.subscribe((event) => events.push(event));
  try {
    const a = await manager.connect(`ws://127.0.0.1:${server.port}/devtools/browser/a`);
    const b = await manager.connect(`ws://127.0.0.1:${server.port}/devtools/browser/b`);
    const pendingA = manager.send(a.connectionId, "Mock.hang");
    const pendingB = manager.send(b.connectionId, "Mock.echo", { works: true });
    const released = manager.release(a.connectionId);
    assert.equal(released.state, "released");
    await assert.rejects(pendingA, (error) => {
      assert.equal(error.code, ERROR_CODES.CDP_DISCONNECTED);
      assert.equal(error.indeterminate, true);
      return true;
    });
    assert.deepEqual(await pendingB, { ok: true });
    assert.equal(manager.get(b.connectionId).state, "open");
    assert.equal(manager.openCount(), 1);
    await assert.rejects(manager.send(b.connectionId, "Mock.hang", {}, { timeoutMs: 20 }), (error) => expectCode(error, ERROR_CODES.CDP_REQUEST_TIMEOUT));

    const shutdown = manager.shutdown();
    assert.equal(shutdown.length, 1);
    assert.equal(shutdown[0].connectionId, b.connectionId);
    assert.equal(shutdown[0].state, "released");
    assert.equal(manager.openCount(), 0);
    assert.equal(events.filter((event) => event.event === "released").length, 2);
    await sleep(30);
    assert.equal(events.filter((event) => event.event === "reconnecting").length, 0);
  } finally {
    manager.shutdown();
    await server.close();
  }
});

test("handshake failure and connect timeout fail closed without leaking the endpoint", async () => {
  const rejectingServer = await startWsServer({
    handleMessage(connection, message) {
      if (message.method === "Browser.getVersion") {
        connection.sendMessage({ id: message.id, error: { code: -32000, message: "version rejected DEBUG-UUID" } });
        return false;
      }
      return undefined;
    },
  });
  const events = [];
  const manager = createCdpConnectionManager({ reconnect: { enabled: false } });
  manager.subscribe((event) => events.push(event));
  try {
    let failure;
    try {
      await manager.connect(`ws://127.0.0.1:${rejectingServer.port}/devtools/browser/DEBUG-UUID`);
    } catch (error) {
      failure = error;
    }
    assert.equal(failure.code, ERROR_CODES.CDP_CONNECT_FAILED);
    assert.equal(failure.message.includes("DEBUG-UUID"), false);
    assert.equal(failure.message.includes(String(rejectingServer.port)), false);
    const [snapshot] = manager.list();
    assert.equal(snapshot.state, "failed");
    assert.equal(snapshot.lastError.code, ERROR_CODES.CDP_CONNECT_FAILED);
    assert.equal(snapshot.openedAt, null);
    assert.deepEqual(events.map((event) => event.event), ["connecting", "failed"]);
    assert.equal(JSON.stringify({ events, snapshots: manager.list() }).includes("DEBUG-UUID"), false);
  } finally {
    manager.shutdown();
    await rejectingServer.close();
  }

  const answeredHandshakeServer = await startWsServer({
    handleMessage(connection, message) {
      if (message.method === "Browser.getVersion") return false;
      return undefined;
    },
  });
  const timeoutManager = createCdpConnectionManager({ reconnect: { enabled: false }, connectTimeoutMs: 500, requestTimeoutMs: 40 });
  try {
    await assert.rejects(timeoutManager.connect(`ws://127.0.0.1:${answeredHandshakeServer.port}/x`), (error) => expectCode(error, ERROR_CODES.CDP_CONNECT_FAILED));
    assert.equal(timeoutManager.list()[0].state, "failed");
  } finally {
    timeoutManager.shutdown();
    await answeredHandshakeServer.close();
  }

  const fakeSockets = [];
  const stalledManager = createCdpConnectionManager({
    webSocketFactory: () => {
      const socket = makeFakeWebSocket();
      fakeSockets.push(socket);
      return socket;
    },
    connectTimeoutMs: 20,
    reconnect: { enabled: false },
  });
  try {
    await assert.rejects(stalledManager.connect("ws://127.0.0.1:9222/x"), (error) => expectCode(error, ERROR_CODES.CDP_CONNECT_TIMEOUT));
    assert.equal(stalledManager.list()[0].state, "failed");
    assert.equal(fakeSockets.length, 1);
    assert.equal(fakeSockets[0].closed, true);
  } finally {
    stalledManager.shutdown();
  }
});
