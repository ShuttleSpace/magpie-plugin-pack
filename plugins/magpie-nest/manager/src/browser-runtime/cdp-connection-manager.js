import { ContractError, ERROR_CODES, boundedText, redactSecrets } from "./contracts/runtime-errors.js";

/**
 * Stage 5.2 — CDP Connection Manager.
 *
 * Owns CDP WebSocket connections to loopback browser processes: endpoint
 * validation, connect + `Browser.getVersion` handshake, disconnect detection,
 * bounded reconnect (connection-level only — in-flight commands are never
 * replayed) and explicit release.
 *
 * Security: only ws/wss endpoints on loopback hosts are accepted; URL
 * credentials are rejected; endpoints, debug paths and query tokens never
 * appear in snapshots, events or error messages.
 */
export const CDP_CONNECTION_STATES = Object.freeze(["connecting", "open", "disconnected", "reconnecting", "released", "failed"]);

export const CDP_EVENT_NAMES = Object.freeze([
  "connecting",
  "open",
  "disconnected",
  "reconnecting",
  "reconnected",
  "released",
  "failed",
]);

export const DEFAULT_CDP_RECONNECT_POLICY = Object.freeze({
  enabled: true,
  maxAttempts: 2,
  baseDelayMs: 150,
  maxDelayMs: 1_000,
});

export const DEFAULT_CDP_CONNECT_TIMEOUT_MS = 10_000;
export const DEFAULT_CDP_REQUEST_TIMEOUT_MS = 10_000;
const MAX_ENDPOINT_LENGTH = 2_048;
const METHOD_RE = /^[A-Za-z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*$/;
const CONNECTION_ID_RE = /^cdp_[a-f0-9]{32}$/;

function invalidEndpoint(message) {
  return new ContractError(ERROR_CODES.CDP_ENDPOINT_INVALID, message);
}

/** True only for loopback hosts: localhost, 127.0.0.0/8 and ::1. */
export function isLoopbackCdpHost(hostname) {
  if (typeof hostname !== "string") return false;
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "[::1]" || host === "::1") return true;
  const match = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  return match !== null && match.slice(1).every((part) => Number(part) <= 255);
}

/**
 * Parse and validate a CDP WebSocket endpoint. Error messages never echo the
 * endpoint value because the path/query may carry debug credentials.
 */
export function normalizeCdpEndpoint(endpoint) {
  if (typeof endpoint !== "string" || !endpoint.trim() || endpoint.length > MAX_ENDPOINT_LENGTH) {
    throw invalidEndpoint("CDP endpoint must be a non-empty string");
  }
  let url;
  try {
    url = new URL(endpoint.trim());
  } catch {
    throw invalidEndpoint("CDP endpoint is not a valid URL");
  }
  if (url.protocol !== "ws:" && url.protocol !== "wss:") {
    throw invalidEndpoint("CDP endpoint must use ws: or wss:");
  }
  if (url.username || url.password) {
    throw invalidEndpoint("CDP endpoint credentials are not allowed in the URL");
  }
  if (url.hash) {
    throw invalidEndpoint("CDP endpoint must not carry a fragment");
  }
  if (!isLoopbackCdpHost(url.hostname)) {
    throw new ContractError(ERROR_CODES.CDP_ENDPOINT_NOT_LOOPBACK, "CDP endpoint host must be a loopback address");
  }
  if (!url.port) {
    throw invalidEndpoint("CDP endpoint must name an explicit port");
  }
  const port = Number(url.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw invalidEndpoint("CDP endpoint port is out of range");
  }
  return Object.freeze({ url: url.toString(), host: url.hostname, port, secure: url.protocol === "wss:" });
}

function endpointSecrets(endpoint) {
  const secrets = new Set([endpoint.url]);
  for (const segment of endpoint.url.split(/[/?#&=]/)) {
    if (typeof segment === "string" && segment.length >= 4 && !/^(ws|wss|http|https|localhost)$/i.test(segment)) {
      secrets.add(segment);
    }
  }
  return [...secrets];
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeReconnectPolicy(policy) {
  const merged = { ...DEFAULT_CDP_RECONNECT_POLICY, ...(policy ?? {}) };
  if (typeof merged.enabled !== "boolean") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "CDP reconnect.enabled must be a boolean");
  }
  for (const key of ["maxAttempts", "baseDelayMs", "maxDelayMs"]) {
    if (!Number.isInteger(merged[key]) || merged[key] < 0) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `CDP reconnect.${key} must be a non-negative integer`);
    }
  }
  return Object.freeze({
    enabled: merged.enabled,
    maxAttempts: merged.maxAttempts,
    baseDelayMs: merged.baseDelayMs,
    maxDelayMs: Math.max(merged.maxDelayMs, merged.baseDelayMs),
  });
}

function attachWebSocket(ws, handlers) {
  if (typeof ws.addEventListener === "function") {
    ws.addEventListener("open", () => handlers.onOpen());
    ws.addEventListener("message", (event) => handlers.onMessage(event?.data));
    ws.addEventListener("close", () => handlers.onClose());
    ws.addEventListener("error", () => handlers.onError());
    return;
  }
  ws.onopen = () => handlers.onOpen();
  ws.onmessage = (event) => handlers.onMessage(event?.data);
  ws.onclose = () => handlers.onClose();
  ws.onerror = () => handlers.onError();
}

/**
 * @param {{
 *   webSocketFactory?: (url: string) => any,
 *   reconnect?: Partial<typeof DEFAULT_CDP_RECONNECT_POLICY>,
 *   connectTimeoutMs?: number,
 *   requestTimeoutMs?: number,
 *   now?: () => Date,
 *   cryptoImpl?: Crypto,
 * }} [options]
 */
export function createCdpConnectionManager({
  webSocketFactory = (url) => new WebSocket(url),
  reconnect,
  connectTimeoutMs = DEFAULT_CDP_CONNECT_TIMEOUT_MS,
  requestTimeoutMs = DEFAULT_CDP_REQUEST_TIMEOUT_MS,
  now = () => new Date(),
  cryptoImpl = globalThis.crypto,
} = {}) {
  if (typeof webSocketFactory !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "CDP connection manager requires a webSocketFactory function");
  }
  if (!Number.isInteger(connectTimeoutMs) || connectTimeoutMs < 1 || !Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 1) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "CDP timeouts must be positive integers");
  }
  const reconnectPolicy = normalizeReconnectPolicy(reconnect);

  /** @type {Map<string, any>} */
  const connections = new Map();
  /** @type {Set<(event: any) => void>} */
  const listeners = new Set();
  /** @type {Set<(event: any) => void>} */
  const eventListeners = new Set();
  let nextRequestId = 1;

  function emit(connection, event, extra = {}) {
    const payload = Object.freeze({
      event,
      connectionId: connection.connectionId,
      processId: connection.processId,
      state: connection.state,
      ...extra,
      at: now().toISOString(),
    });
    for (const listener of listeners) {
      try { listener(payload); } catch { /* listener errors never break the manager */ }
    }
  }

  function rejectPending(connection, code, message, { indeterminate = false } = {}) {
    for (const pending of connection.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new ContractError(code, message, { indeterminate }));
    }
    connection.pending.clear();
  }

  function safeError(error, connection, fallbackCode) {
    const code = error instanceof ContractError ? error.code : fallbackCode;
    const message = error instanceof ContractError ? error.message : "CDP connection failed";
    return new ContractError(code, redactSecrets(message, connection.secrets, "[redacted]"), {
      retryable: error instanceof ContractError ? error.retryable : false,
      indeterminate: error instanceof ContractError ? error.indeterminate : false,
    });
  }

  function handleMessage(connection, ws, raw) {
    if (connection.ws !== ws) return;
    if (typeof raw !== "string") {
      connection.protocolErrors += 1;
      return;
    }
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      connection.protocolErrors += 1;
      return;
    }
    if (!isRecord(message)) {
      connection.protocolErrors += 1;
      return;
    }
    if (message.id !== undefined) {
      const pending = connection.pending.get(message.id);
      if (!pending) return;
      connection.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (isRecord(message.error)) {
        const detail = boundedText(typeof message.error.message === "string" ? message.error.message : "CDP error", 200);
        pending.reject(new ContractError(
          ERROR_CODES.CDP_PROTOCOL_ERROR,
          `CDP request failed: ${redactSecrets(detail, connection.secrets, "[redacted]")}`,
        ));
      } else {
        pending.resolve(isRecord(message.result) ? message.result : {});
      }
      return;
    }
    if (typeof message.method === "string") {
      const payload = Object.freeze({
        connectionId: connection.connectionId,
        method: message.method,
        params: isRecord(message.params) ? message.params : {},
      });
      for (const listener of eventListeners) {
        try { listener(payload); } catch { /* listener errors never break the manager */ }
      }
      return;
    }
    connection.protocolErrors += 1;
  }

  function sendInternal(connection, ws, method, params, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = nextRequestId++;
      const timer = setTimeout(() => {
        connection.pending.delete(id);
        reject(new ContractError(ERROR_CODES.CDP_REQUEST_TIMEOUT, "CDP request timed out", { retryable: true, indeterminate: true }));
      }, timeoutMs);
      timer.unref?.();
      connection.pending.set(id, { resolve, reject, timer, method });
      try {
        ws.send(JSON.stringify({ id, method, params }));
      } catch {
        clearTimeout(timer);
        connection.pending.delete(id);
        reject(new ContractError(ERROR_CODES.CDP_DISCONNECTED, "CDP connection is not available", { indeterminate: true }));
      }
    });
  }

  function handleDisconnect(connection) {
    if (connection.released) return;
    connection.socketState = "closed";
    connection.state = "disconnected";
    connection.lastError = { code: ERROR_CODES.CDP_DISCONNECTED };
    rejectPending(connection, ERROR_CODES.CDP_DISCONNECTED, "CDP connection was lost", { indeterminate: true });
    emit(connection, "disconnected", { code: ERROR_CODES.CDP_DISCONNECTED });
    scheduleReconnect(connection, ERROR_CODES.CDP_DISCONNECTED);
  }

  function scheduleReconnect(connection, reasonCode) {
    if (connection.released) return;
    const policy = connection.reconnect;
    if (!policy.enabled || connection.cycleAttempts >= policy.maxAttempts) {
      connection.state = "failed";
      connection.lastError = { code: reasonCode };
      emit(connection, "failed", { code: reasonCode });
      return;
    }
    connection.state = "reconnecting";
    connection.cycleAttempts += 1;
    connection.reconnectAttempts += 1;
    const attempt = connection.cycleAttempts;
    const delay = Math.min(policy.baseDelayMs * 2 ** (attempt - 1), policy.maxDelayMs);
    emit(connection, "reconnecting", { attempt, code: reasonCode });
    connection.reconnectTimer = setTimeout(async () => {
      connection.reconnectTimer = null;
      if (connection.released) return;
      try {
        await openSocket(connection);
        if (connection.released) return;
        connection.state = "open";
        connection.openedAt = now();
        connection.cycleAttempts = 0;
        connection.lastError = null;
        emit(connection, "reconnected", { attempt });
      } catch (error) {
        if (connection.released) return;
        const code = error instanceof ContractError ? error.code : ERROR_CODES.CDP_CONNECT_FAILED;
        connection.lastError = { code };
        scheduleReconnect(connection, code);
      }
    }, delay);
    connection.reconnectTimer.unref?.();
  }

  function openSocket(connection) {
    return new Promise((resolve, reject) => {
      let ws;
      try {
        ws = webSocketFactory(connection.endpoint.url);
      } catch {
        reject(new ContractError(ERROR_CODES.CDP_CONNECT_FAILED, "CDP connection could not be started"));
        return;
      }
      let settled = false;
      let timer = null;
      connection.ws = ws;
      connection.socketState = "connecting";

      const settle = (ok, value) => {
        if (settled) return;
        settled = true;
        if (connection.abortConnect === abortConnect) connection.abortConnect = null;
        if (timer) clearTimeout(timer);
        if (ok) resolve(value);
        else reject(value);
      };
      const fail = (code, message, extra = {}) => {
        if (settled) return;
        if (connection.ws === ws) connection.ws = null;
        connection.socketState = "closed";
        rejectPending(connection, code, message, extra);
        try { ws.close?.(); } catch { /* socket already gone */ }
        settle(false, new ContractError(code, message, extra));
      };
      const abortConnect = () => fail(ERROR_CODES.CDP_DISCONNECTED, "CDP connection was released");
      connection.abortConnect = abortConnect;

      timer = setTimeout(() => fail(ERROR_CODES.CDP_CONNECT_TIMEOUT, "CDP connection did not open within the connect timeout", { retryable: true }), connection.connectTimeoutMs);
      timer.unref?.();
      attachWebSocket(ws, {
        onOpen: () => {
          if (settled || connection.released) return;
          if (timer) { clearTimeout(timer); timer = null; }
          if (connection.handshake === false) {
            connection.socketState = "open";
            settle(true, ws);
            return;
          }
          sendInternal(connection, ws, "Browser.getVersion", {}, connection.requestTimeoutMs).then(
            (result) => {
              if (settled) return;
              if (!isRecord(result)) {
                fail(ERROR_CODES.CDP_PROTOCOL_ERROR, "CDP handshake returned an invalid response");
                return;
              }
              connection.socketState = "open";
              settle(true, ws);
            },
            () => fail(ERROR_CODES.CDP_CONNECT_FAILED, "CDP handshake failed", { retryable: true }),
          );
        },
        onMessage: (data) => handleMessage(connection, ws, data),
        onClose: () => {
          if (connection.ws !== ws) return;
          connection.ws = null;
          connection.socketState = "closed";
          if (!settled) {
            rejectPending(connection, ERROR_CODES.CDP_CONNECT_FAILED, "CDP connection closed before it was ready");
            settle(false, new ContractError(ERROR_CODES.CDP_CONNECT_FAILED, "CDP connection closed before it was ready", { retryable: true }));
            return;
          }
          handleDisconnect(connection);
        },
        onError: () => {
          if (!settled) {
            fail(ERROR_CODES.CDP_CONNECT_FAILED, "CDP connection failed to open", { retryable: true });
            return;
          }
          if (connection.ws === ws && connection.socketState === "open") {
            connection.ws = null;
            connection.socketState = "closed";
            try { ws.close?.(); } catch { /* socket already gone */ }
            handleDisconnect(connection);
          }
        },
      });
    });
  }

  function createConnectionId() {
    if (!cryptoImpl?.randomUUID) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "crypto.randomUUID is unavailable");
    return `cdp_${cryptoImpl.randomUUID().replaceAll("-", "")}`;
  }

  function snapshotOf(connection) {
    if (!connection) return undefined;
    return Object.freeze({
      connectionId: connection.connectionId,
      processId: connection.processId,
      state: connection.state,
      reconnectAttempts: connection.reconnectAttempts,
      protocolErrors: connection.protocolErrors,
      lastError: connection.lastError ? Object.freeze({ code: connection.lastError.code }) : null,
      createdAt: connection.createdAt,
      openedAt: connection.openedAt,
      closedAt: connection.closedAt,
    });
  }

  function requireConnection(connectionId) {
    if (typeof connectionId !== "string" || !CONNECTION_ID_RE.test(connectionId)) {
      throw new ContractError(ERROR_CODES.CDP_NOT_CONNECTED, "CDP connection not found");
    }
    const connection = connections.get(connectionId);
    if (!connection) throw new ContractError(ERROR_CODES.CDP_NOT_CONNECTED, "CDP connection not found");
    return connection;
  }

  async function connect(endpoint, { processId = null, handshake = true, reconnect: reconnectOverride } = {}) {
    const normalized = normalizeCdpEndpoint(endpoint);
    if (processId !== null && (typeof processId !== "string" || !processId)) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, "processId must be a non-empty string or null");
    }
    if (typeof handshake !== "boolean") {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, "handshake must be a boolean");
    }
    const policy = reconnectOverride === undefined ? reconnectPolicy : normalizeReconnectPolicy({ ...reconnectPolicy, ...reconnectOverride });
    const connection = {
      connectionId: createConnectionId(),
      processId,
      endpoint: normalized,
      secrets: endpointSecrets(normalized),
      handshake,
      reconnect: policy,
      connectTimeoutMs,
      requestTimeoutMs,
      state: "connecting",
      socketState: "closed",
      ws: null,
      pending: new Map(),
      reconnectTimer: null,
      reconnectAttempts: 0,
      cycleAttempts: 0,
      protocolErrors: 0,
      lastError: null,
      released: false,
      createdAt: now().toISOString(),
      openedAt: null,
      closedAt: null,
    };
    connections.set(connection.connectionId, connection);
    emit(connection, "connecting");
    try {
      await openSocket(connection);
    } catch (error) {
      const safe = safeError(error, connection, ERROR_CODES.CDP_CONNECT_FAILED);
      if (!connection.released) {
        connection.socketState = "closed";
        connection.state = "failed";
        connection.lastError = { code: safe.code };
        connection.closedAt = now().toISOString();
        emit(connection, "failed", { code: safe.code });
      }
      throw safe;
    }
    if (connection.released) {
      throw new ContractError(ERROR_CODES.CDP_DISCONNECTED, "CDP connection was released before it opened");
    }
    connection.state = "open";
    connection.openedAt = now().toISOString();
    connection.cycleAttempts = 0;
    connection.lastError = null;
    emit(connection, "open");
    return snapshotOf(connection);
  }

  async function send(connectionId, method, params = {}, { timeoutMs } = {}) {
    const connection = requireConnection(connectionId);
    if (connection.state !== "open" || connection.socketState !== "open" || !connection.ws) {
      throw new ContractError(ERROR_CODES.CDP_DISCONNECTED, "CDP connection is not open");
    }
    if (typeof method !== "string" || !METHOD_RE.test(method) || method.length > 128) {
      throw new ContractError(ERROR_CODES.CDP_REQUEST_INVALID, "CDP method must look like Domain.command");
    }
    if (!isRecord(params)) {
      throw new ContractError(ERROR_CODES.CDP_REQUEST_INVALID, "CDP params must be an object");
    }
    const effectiveTimeout = timeoutMs ?? requestTimeoutMs;
    if (!Number.isInteger(effectiveTimeout) || effectiveTimeout < 1) {
      throw new ContractError(ERROR_CODES.CDP_REQUEST_INVALID, "CDP request timeout must be a positive integer");
    }
    try {
      JSON.stringify({ method, params });
    } catch {
      throw new ContractError(ERROR_CODES.CDP_REQUEST_INVALID, "CDP params must be JSON-serializable");
    }
    return sendInternal(connection, connection.ws, method, params, effectiveTimeout);
  }

  function release(connectionId) {
    const connection = requireConnection(connectionId);
    if (connection.released) return snapshotOf(connection);
    connection.released = true;
    connection.state = "released";
    connection.closedAt = now().toISOString();
    if (connection.reconnectTimer) {
      clearTimeout(connection.reconnectTimer);
      connection.reconnectTimer = null;
    }
    const ws = connection.ws;
    connection.ws = null;
    connection.socketState = "closed";
    connection.abortConnect?.();
    rejectPending(connection, ERROR_CODES.CDP_DISCONNECTED, "CDP connection was released", { indeterminate: true });
    try { ws?.close?.(); } catch { /* socket already gone */ }
    emit(connection, "released");
    return snapshotOf(connection);
  }

  function get(connectionId) {
    return snapshotOf(connections.get(connectionId));
  }

  function list() {
    return [...connections.values()].map(snapshotOf);
  }

  function subscribe(listener) {
    if (typeof listener !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "listener must be a function");
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function onEvent(listener) {
    if (typeof listener !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "listener must be a function");
    }
    eventListeners.add(listener);
    return () => eventListeners.delete(listener);
  }

  function shutdown() {
    const released = [];
    for (const connection of connections.values()) {
      if (!connection.released) released.push(release(connection.connectionId));
    }
    return released;
  }

  return {
    connect,
    send,
    release,
    get,
    list,
    subscribe,
    onEvent,
    shutdown,
    openCount: () => [...connections.values()].filter((connection) => connection.state === "open").length,
  };
}
